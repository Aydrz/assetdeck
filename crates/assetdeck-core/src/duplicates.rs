use crate::db::Database;
use crate::models::{Asset, DuplicateGroup, DuplicateReport, TrashDuplicatesResult};
use crate::path_util::normalize_path_str;
use crate::CoreResult;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::Path;

const HASH_BUF_BYTES: usize = 64 * 1024;

pub fn hash_file_blake3(path: &Path) -> CoreResult<String> {
    let mut file = File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = [0u8; HASH_BUF_BYTES];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().to_hex().to_string())
}

/// Groups non-missing assets by exact `size_bytes`, computes streaming `BLAKE3` only on collisions,
/// caches `content_hash` in SQLite, and returns verified duplicate groups ranked by reclaimable size.
pub fn find_duplicates(db: &Database) -> CoreResult<DuplicateReport> {
    let candidates = db.list_size_collision_candidates()?;
    let mut hash_updates: Vec<(i64, String)> = Vec::new();
    let mut grouped: HashMap<String, Vec<Asset>> = HashMap::new();

    for mut asset in candidates {
        let hash = match asset.content_hash.as_deref().filter(|h| !h.is_empty()) {
            Some(existing) => existing.to_string(),
            None => {
                let clean = normalize_path_str(&asset.path);
                let Ok(computed) = hash_file_blake3(Path::new(&clean)) else {
                    continue;
                };
                hash_updates.push((asset.id, computed.clone()));
                asset.content_hash = Some(computed.clone());
                computed
            }
        };
        grouped.entry(hash).or_default().push(asset);
    }

    let hashed_files = hash_updates.len();
    if !hash_updates.is_empty() {
        db.update_content_hashes(&hash_updates)?;
    }

    let mut groups: Vec<DuplicateGroup> = Vec::new();
    let mut total_duplicate_files = 0usize;
    let mut total_reclaimable_bytes = 0u64;

    for (content_hash, mut assets) in grouped {
        if assets.len() < 2 {
            continue;
        }
        // Keep the highest-rated / favorited / oldest indexed file first as suggested keeper.
        assets.sort_by(|a, b| {
            b.rating
                .cmp(&a.rating)
                .then_with(|| b.is_favorite.cmp(&a.is_favorite))
                .then_with(|| a.created_at.cmp(&b.created_at))
                .then_with(|| a.id.cmp(&b.id))
        });
        let size_bytes = assets[0].size_bytes.max(0);
        let dup_count = assets.len() - 1;
        let reclaimable = (size_bytes as u64).saturating_mul(dup_count as u64);
        total_duplicate_files += dup_count;
        total_reclaimable_bytes = total_reclaimable_bytes.saturating_add(reclaimable);

        groups.push(DuplicateGroup {
            content_hash,
            size_bytes,
            reclaimable_bytes: reclaimable,
            assets,
        });
    }

    groups.sort_by(|a, b| {
        b.reclaimable_bytes
            .cmp(&a.reclaimable_bytes)
            .then_with(|| a.content_hash.cmp(&b.content_hash))
    });

    let total_groups = groups.len();
    Ok(DuplicateReport {
        groups,
        total_groups,
        total_duplicate_files,
        total_reclaimable_bytes,
        hashed_files,
    })
}

/// Sends ONLY verified duplicate files to the Windows Recycle Bin (`SHFileOperationW` `FOF_ALLOWUNDO`)
/// and removes their DB rows. Refuses to trash any asset that is the last surviving copy of its hash.
pub fn trash_duplicate_assets(
    db: &Database,
    asset_ids: &[i64],
) -> CoreResult<TrashDuplicatesResult> {
    if asset_ids.is_empty() {
        return Ok(TrashDuplicatesResult::default());
    }

    let report = find_duplicates(db)?;
    let requested: HashSet<i64> = asset_ids.iter().copied().collect();

    let mut approved: Vec<(i64, String, u64)> = Vec::new();
    let mut skipped_ids: Vec<i64> = Vec::new();
    let mut matched_in_groups: HashSet<i64> = HashSet::new();

    for group in report.groups {
        let mut group_requested: Vec<&Asset> = Vec::new();
        let mut surviving_count = 0usize;
        for asset in &group.assets {
            if requested.contains(&asset.id) {
                matched_in_groups.insert(asset.id);
                group_requested.push(asset);
            } else {
                surviving_count += 1;
            }
        }
        // Hard safety guard: at least 1 copy of every hash group must survive.
        if surviving_count == 0 && !group_requested.is_empty() {
            // Keep the first (best-ranked) asset safe and skip trashing it.
            let keeper = group_requested.remove(0);
            skipped_ids.push(keeper.id);
        }
        for dup in group_requested {
            approved.push((
                dup.id,
                normalize_path_str(&dup.path),
                dup.size_bytes.max(0) as u64,
            ));
        }
    }

    for &id in asset_ids {
        if !matched_in_groups.contains(&id) && !skipped_ids.contains(&id) {
            skipped_ids.push(id);
        }
    }

    let mut trashed_ids = Vec::new();
    let mut freed_bytes = 0u64;
    let mut errors = Vec::new();

    for (id, path, size) in approved {
        if !Path::new(&path).is_file() {
            trashed_ids.push(id);
            continue;
        }
        match move_to_recycle_bin(&path) {
            Ok(()) => {
                trashed_ids.push(id);
                freed_bytes = freed_bytes.saturating_add(size);
            }
            Err(e) => {
                skipped_ids.push(id);
                errors.push(format!("gagal mengirim ke Recycle Bin ({path}): {e}"));
            }
        }
    }

    if !trashed_ids.is_empty() {
        db.delete_assets_by_ids(&trashed_ids)?;
    }

    Ok(TrashDuplicatesResult {
        trashed_count: trashed_ids.len(),
        freed_bytes,
        skipped_ids,
        errors,
    })
}

#[cfg(windows)]
fn move_to_recycle_bin(path: &str) -> Result<(), String> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    const FO_DELETE: u32 = 3;
    const FOF_SILENT: u16 = 0x0004;
    const FOF_NOCONFIRMATION: u16 = 0x0010;
    const FOF_ALLOWUNDO: u16 = 0x0040;
    const FOF_NOERRORUI: u16 = 0x0400;

    #[repr(C)]
    struct ShFileOpStructW {
        hwnd: *mut c_void,
        w_func: u32,
        p_from: *const u16,
        p_to: *const u16,
        f_flags: u16,
        f_any_operations_aborted: i32,
        h_name_mappings: *mut c_void,
        lpsz_progress_title: *const u16,
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHFileOperationW(lp_file_op: *mut ShFileOpStructW) -> i32;
    }

    // SHFileOperationW requires a double-null-terminated UTF-16 path string.
    let mut wide: Vec<u16> = std::ffi::OsStr::new(path).encode_wide().collect();
    wide.push(0);
    wide.push(0);

    let mut op = ShFileOpStructW {
        hwnd: ptr::null_mut(),
        w_func: FO_DELETE,
        p_from: wide.as_ptr(),
        p_to: ptr::null(),
        f_flags: FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI,
        f_any_operations_aborted: 0,
        h_name_mappings: ptr::null_mut(),
        lpsz_progress_title: ptr::null(),
    };

    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 || op.f_any_operations_aborted != 0 {
        Err(format!("SHFileOperationW error code {code}"))
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn move_to_recycle_bin(path: &str) -> Result<(), String> {
    std::fs::remove_file(path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scanner::scan_watched_folder;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn detects_exact_blake3_duplicates_and_ignores_same_size_distinct_bytes() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("Assets");
        fs::create_dir_all(&root).unwrap();

        fs::write(root.join("copy_a.wav"), b"EXACT_SAME_BYTES_123456").unwrap();
        fs::write(root.join("copy_b.wav"), b"EXACT_SAME_BYTES_123456").unwrap();
        fs::write(root.join("diff_c.wav"), b"DIFFERENT_BYTES__123456").unwrap();
        fs::write(root.join("unique.wav"), b"SHORT").unwrap();

        let db = Database::open(dir.path().join("dup.db")).unwrap();
        let folder = db.add_watched_folder(root.to_str().unwrap(), None).unwrap();
        scan_watched_folder(&db, folder.id).unwrap();

        let report = find_duplicates(&db).unwrap();
        assert_eq!(report.total_groups, 1);
        assert_eq!(report.total_duplicate_files, 1);
        assert_eq!(report.groups[0].assets.len(), 2);
        assert_eq!(report.groups[0].reclaimable_bytes, 23);
        assert_eq!(report.hashed_files, 3); // only the 3 size-colliding files were hashed

        // Second run reuses cached content_hash without re-hashing.
        let report2 = find_duplicates(&db).unwrap();
        assert_eq!(report2.hashed_files, 0);
        assert_eq!(report2.total_groups, 1);
    }

    #[test]
    fn refuses_to_trash_last_surviving_copy_or_non_duplicate() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("Assets");
        fs::create_dir_all(&root).unwrap();

        let unique_path = root.join("only_one.wav");
        fs::write(&unique_path, b"UNIQUE_ASSET_PAYLOAD").unwrap();

        let db = Database::open(dir.path().join("safe.db")).unwrap();
        let folder = db.add_watched_folder(root.to_str().unwrap(), None).unwrap();
        scan_watched_folder(&db, folder.id).unwrap();

        let res = trash_duplicate_assets(&db, &[1]).unwrap();
        assert_eq!(res.trashed_count, 0);
        assert_eq!(res.skipped_ids, vec![1]);
        assert!(unique_path.is_file());
    }
}
