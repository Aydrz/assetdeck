use crate::db::{now_ms, Database};
use crate::models::{AssetKind, ScanSummary, ScannedFile};
use crate::path_util::{
    canonicalize_normalized, is_excluded_dir_name, is_temp_file_name, normalize_windows_path,
};
use crate::CoreResult;
use std::collections::HashSet;
use std::path::Path;
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

/// Non-destructive Phase 1 scanner: reads only OS metadata without copying, moving, or modifying files.
pub fn scan_watched_folder(db: &Database, folder_id: i64) -> CoreResult<ScanSummary> {
    let folder = db.get_watched_folder(folder_id)?;
    let root = Path::new(&folder.path);

    if !root.is_dir() {
        let marked = db.mark_folder_offline(folder_id)?;
        return Ok(ScanSummary {
            folder_id,
            marked_missing: marked,
            offline: true,
            ..Default::default()
        });
    }

    let canonical_root = canonicalize_normalized(root).unwrap_or_else(|_| folder.path.clone());
    let root_path = Path::new(&canonical_root);

    let mut scanned = Vec::new();
    let mut seen_paths = HashSet::new();

    let walker = WalkDir::new(root_path).follow_links(false).into_iter();
    for entry in walker.filter_entry(|e| {
        if e.depth() > 0 && e.file_type().is_dir() {
            if let Some(name) = e.file_name().to_str() {
                return !is_excluded_dir_name(name);
            }
        }
        true
    }) {
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_file() {
            continue;
        }

        let Some(filename) = entry.file_name().to_str() else {
            continue;
        };
        if is_temp_file_name(filename) {
            continue;
        }

        let Some(ext) = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
        else {
            continue;
        };
        let Some(kind) = AssetKind::from_extension(&ext) else {
            continue;
        };

        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let size_bytes = meta.len() as i64;
        let mtime_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);

        let abs_path = normalize_windows_path(entry.path());
        let rel_path = entry
            .path()
            .strip_prefix(root_path)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| filename.to_string());

        seen_paths.insert(abs_path.clone());
        scanned.push(ScannedFile {
            path: abs_path,
            rel_path,
            filename: filename.to_string(),
            ext,
            kind,
            size_bytes,
            mtime_ms,
        });
    }

    let (inserted, updated, unchanged, restored) =
        db.batch_upsert_scanned_files(folder_id, &scanned)?;
    let marked_missing = db.mark_unseen_as_missing(folder_id, &seen_paths)?;
    db.set_folder_last_scan_at(folder_id, now_ms())?;

    Ok(ScanSummary {
        folder_id,
        scanned_total: scanned.len(),
        inserted,
        updated,
        unchanged,
        marked_missing,
        restored,
        offline: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AssetMetaPatch, MissingFilter, SearchQuery, TagMutation};
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn non_destructive_scan_skips_exclusions_and_preserves_source_bytes() {
        let dir = TempDir::new().unwrap();
        let src_root = dir.path().join("Aset Studio");
        fs::create_dir_all(src_root.join(".git")).unwrap();
        fs::create_dir_all(src_root.join("node_modules")).unwrap();
        fs::create_dir_all(src_root.join("SFX")).unwrap();

        let kept_file = src_root.join("SFX").join("whoosh.wav");
        let original_bytes = b"RIFF-immutable-source-bytes";
        fs::write(&kept_file, original_bytes).unwrap();
        fs::write(src_root.join(".git").join("ignored.png"), b"git").unwrap();
        fs::write(src_root.join("node_modules").join("ignored.svg"), b"nm").unwrap();
        fs::write(src_root.join("temp.tmp"), b"tmp").unwrap();

        let hash_before = blake3::hash(&fs::read(&kept_file).unwrap());
        let mtime_before = fs::metadata(&kept_file).unwrap().modified().unwrap();

        let db = Database::open(dir.path().join("library.db")).unwrap();
        let folder = db
            .add_watched_folder(src_root.to_str().unwrap(), Some("Studio".to_string()))
            .unwrap();

        let summary = scan_watched_folder(&db, folder.id).unwrap();
        assert!(!summary.offline);
        assert_eq!(summary.scanned_total, 1);
        assert_eq!(summary.inserted, 1);

        let hash_after = blake3::hash(&fs::read(&kept_file).unwrap());
        let mtime_after = fs::metadata(&kept_file).unwrap().modified().unwrap();
        assert_eq!(hash_before, hash_after);
        assert_eq!(mtime_before, mtime_after);

        let summary2 = scan_watched_folder(&db, folder.id).unwrap();
        assert_eq!(summary2.unchanged, 1);
        assert_eq!(summary2.inserted, 0);
        assert_eq!(summary2.updated, 0);
    }

    #[test]
    fn offline_missing_preserves_tags_and_restores_when_back_online() {
        let dir = TempDir::new().unwrap();
        let drive = dir.path().join("ExternalDrive");
        fs::create_dir_all(&drive).unwrap();
        let f1 = drive.join("lut_cinema.cube");
        fs::write(&f1, b"LUT_3D_SIZE 2\n").unwrap();

        let db = Database::open(dir.path().join("library.db")).unwrap();
        let folder = db
            .add_watched_folder(drive.to_str().unwrap(), Some("SSD Luar".to_string()))
            .unwrap();
        scan_watched_folder(&db, folder.id).unwrap();

        let tag_id = db
            .mutate_tags(TagMutation::Create {
                name: "favorit-lut".to_string(),
                color_hex: None,
            })
            .unwrap()[0]
            .id;
        db.mutate_tags(TagMutation::Attach {
            asset_ids: vec![1],
            tag_ids: vec![tag_id],
        })
        .unwrap();
        db.update_asset_meta(
            &[1],
            &AssetMetaPatch {
                rating: Some(5),
                is_favorite: Some(true),
                notes: Some("jangan hilang".to_string()),
            },
        )
        .unwrap();

        let backup = dir.path().join("ExternalDrive_Unplugged");
        fs::rename(&drive, &backup).unwrap();
        let offline_scan = scan_watched_folder(&db, folder.id).unwrap();
        assert!(offline_scan.offline);
        assert_eq!(offline_scan.marked_missing, 1);

        let missing_page = db
            .search_assets(&SearchQuery {
                missing_filter: MissingFilter::MissingOnly,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(missing_page.total, 1);
        assert!(missing_page.items[0].is_missing);

        fs::rename(&backup, &drive).unwrap();
        let online_scan = scan_watched_folder(&db, folder.id).unwrap();
        assert!(!online_scan.offline);
        assert_eq!(online_scan.restored, 1);

        let detail = db.get_asset_detail(1).unwrap();
        assert!(!detail.asset.is_missing);
        assert_eq!(detail.asset.rating, 5);
        assert!(detail.asset.is_favorite);
        assert_eq!(detail.asset.notes, "jangan hilang");
        assert_eq!(detail.tags.len(), 1);
    }
}
