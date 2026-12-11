use crate::audio::analyze_audio_file;
use crate::cache::write_bytes_atomic;
use crate::db::now_ms;
use crate::lut::{classify_lut_space, parse_cube_file};
use crate::models::{
    AssetKind, LutSpace, OrganizeExecuteRequest, OrganizeExecutionResult, OrganizeMode,
    OrganizePlan, OrganizePlanItem, OrganizePlanRequest, UndoBatchSummary, UndoExecutionResult,
};
use crate::path_util::{
    is_excluded_dir_name, is_temp_file_name, normalize_path_str, normalize_windows_path,
};
use crate::scanner::infer_subfolder_metadata;
use crate::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

pub const STRUCTURED_SUBFOLDERS: &[&str] = &[
    "01. Audio/SFX",
    "01. Audio/BGM",
    "01. Audio/Ambience",
    "02. Video/B-Roll",
    "02. Video/Overlay & Transisi",
    "02. Video/Motion Graphics",
    "03. LUT & Preset/LUT Log",
    "03. LUT & Preset/LUT Rec709",
    "03. LUT & Preset/Preset Lightroom",
    "04. Font/Display",
    "04. Font/Sans & Serif",
    "04. Font/Mono & Script",
    "05. Gambar & Desain/Foto & PNG",
    "05. Gambar & Desain/SVG & Ikon",
    "05. Gambar & Desain/RAW & PSD",
    "05. Gambar & Desain/Tekstur & Mockup",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
struct UndoEntry {
    source_path: String,
    target_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct UndoBatchFile {
    batch_id: String,
    created_at: i64,
    mode: OrganizeMode,
    source_dir: String,
    target_root: String,
    reverted: bool,
    entries: Vec<UndoEntry>,
}

/// Creates the standard numbered AssetDeck library directory tree idempotently.
pub fn scaffold_structured_library_dirs(
    base_path: &str,
    folder_name: Option<&str>,
) -> CoreResult<(String, Vec<String>)> {
    let clean_base = normalize_path_str(base_path);
    if clean_base.trim().is_empty() {
        return Err(CoreError::InvalidInput(
            "folder tujuan tidak boleh kosong".to_string(),
        ));
    }

    let root = match folder_name.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => PathBuf::from(&clean_base).join(sanitize_path_token(name)),
        None => PathBuf::from(&clean_base),
    };
    fs::create_dir_all(&root)?;

    let mut created_dirs = Vec::with_capacity(STRUCTURED_SUBFOLDERS.len());
    for rel in STRUCTURED_SUBFOLDERS {
        let mut dir = root.clone();
        for part in rel.split('/') {
            dir.push(part);
        }
        fs::create_dir_all(&dir)?;
        created_dirs.push(rel.to_string());
    }

    Ok((normalize_windows_path(&root), created_dirs))
}

/// Pure dry-run planner: inspects `source_dir` without modifying any file on disk.
pub fn plan_library_organization(req: &OrganizePlanRequest) -> CoreResult<OrganizePlan> {
    let source_clean = normalize_path_str(&req.source_dir);
    let target_clean = normalize_path_str(&req.target_root);
    let source_root = PathBuf::from(&source_clean);
    let target_root = PathBuf::from(&target_clean);

    if !source_root.is_dir() {
        return Err(CoreError::NotFound(format!(
            "folder sumber tidak ditemukan: {source_clean}"
        )));
    }
    if target_clean.trim().is_empty() {
        return Err(CoreError::InvalidInput(
            "folder tujuan tidak boleh kosong".to_string(),
        ));
    }

    let mut items = Vec::new();
    let mut total_bytes = 0u64;
    let mut skipped_unsupported = 0usize;
    let mut reserved_targets: HashSet<String> = HashSet::new();

    let walker = WalkDir::new(&source_root).follow_links(false).into_iter();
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
            skipped_unsupported += 1;
            continue;
        };
        if is_temp_file_name(filename) {
            skipped_unsupported += 1;
            continue;
        }
        let Some(ext) = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
        else {
            skipped_unsupported += 1;
            continue;
        };
        let Some(kind) = AssetKind::from_extension(&ext) else {
            skipped_unsupported += 1;
            continue;
        };

        let size_bytes = entry.metadata().map(|m| m.len() as i64).unwrap_or(0);
        let source_path = normalize_windows_path(entry.path());
        let rel_path = entry
            .path()
            .strip_prefix(&source_root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| filename.to_string());

        let (pack_name, _) = infer_subfolder_metadata(&rel_path, kind);
        let (target_subfolder, classification, prefix) =
            classify_for_organizer(entry.path(), &rel_path, kind);

        let base_filename = if req.standardize_names {
            build_standardized_filename(
                entry.path(),
                prefix,
                pack_name.as_deref(),
                &ext,
            )
        } else {
            filename.to_string()
        };

        let mut dest_dir = target_root.clone();
        for part in target_subfolder.split('/') {
            dest_dir.push(part);
        }

        let (final_filename, target_path, collision_renamed) =
            resolve_unique_target(&dest_dir, &base_filename, &source_path, &mut reserved_targets);

        total_bytes = total_bytes.saturating_add(size_bytes.max(0) as u64);
        items.push(OrganizePlanItem {
            source_path,
            target_path,
            target_subfolder: target_subfolder.to_string(),
            new_filename: final_filename,
            kind,
            classification: classification.to_string(),
            size_bytes,
            pack_name,
            collision_renamed,
        });
    }

    let total_files = items.len();
    Ok(OrganizePlan {
        source_dir: source_clean,
        target_root: target_clean,
        mode: req.mode,
        standardize_names: req.standardize_names,
        items,
        total_files,
        total_bytes,
        skipped_unsupported,
    })
}

/// Executes an approved dry-run organization plan and persists an atomic undo journal.
pub fn execute_library_organization(
    data_dir: &Path,
    req: &OrganizeExecuteRequest,
) -> CoreResult<OrganizeExecutionResult> {
    let created_at = now_ms();
    let batch_id = format!("batch_{created_at}");
    let mut succeeded = 0usize;
    let mut failed = 0usize;
    let mut errors = Vec::new();
    let mut entries = Vec::new();

    for item in &req.items {
        let src = PathBuf::from(normalize_path_str(&item.source_path));
        let dst = PathBuf::from(normalize_path_str(&item.target_path));

        if !src.is_file() {
            failed += 1;
            errors.push(format!("sumber tidak ditemukan: {}", item.source_path));
            continue;
        }
        if src.to_string_lossy().eq_ignore_ascii_case(&dst.to_string_lossy()) {
            succeeded += 1;
            continue;
        }
        if let Some(parent) = dst.parent() {
            if let Err(e) = fs::create_dir_all(parent) {
                failed += 1;
                errors.push(format!("gagal membuat folder tujuan {}: {e}", parent.display()));
                continue;
            }
        }

        let op_res = match req.mode {
            OrganizeMode::Copy => fs::copy(&src, &dst).map(|_| ()),
            OrganizeMode::Move => move_file_safe(&src, &dst),
        };

        match op_res {
            Ok(()) => {
                succeeded += 1;
                entries.push(UndoEntry {
                    source_path: normalize_windows_path(&src),
                    target_path: normalize_windows_path(&dst),
                });
            }
            Err(e) => {
                failed += 1;
                errors.push(format!("gagal memproses {}: {e}", item.new_filename));
            }
        }
    }

    if !entries.is_empty() {
        let journal = UndoBatchFile {
            batch_id: batch_id.clone(),
            created_at,
            mode: req.mode,
            source_dir: normalize_path_str(&req.source_dir),
            target_root: normalize_path_str(&req.target_root),
            reverted: false,
            entries,
        };
        let undo_path = undo_dir(data_dir).join(format!("{batch_id}.json"));
        let bytes = serde_json::to_vec_pretty(&journal)?;
        write_bytes_atomic(&undo_path, &bytes)?;
    }

    Ok(OrganizeExecutionResult {
        batch_id,
        mode: req.mode,
        succeeded,
        failed,
        errors,
        target_folder_id: None,
    })
}

pub fn list_undo_batches(data_dir: &Path) -> CoreResult<Vec<UndoBatchSummary>> {
    let dir = undo_dir(data_dir);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut batches = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else { continue };
        let Ok(parsed) = serde_json::from_slice::<UndoBatchFile>(&bytes) else {
            continue;
        };
        batches.push(UndoBatchSummary {
            batch_id: parsed.batch_id,
            created_at: parsed.created_at,
            mode: parsed.mode,
            source_dir: parsed.source_dir,
            target_root: parsed.target_root,
            item_count: parsed.entries.len(),
            reverted: parsed.reverted,
        });
    }
    batches.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(batches)
}

/// Safely reverts a recorded Move or Copy organization batch.
pub fn undo_organization_batch(
    data_dir: &Path,
    batch_id: &str,
) -> CoreResult<UndoExecutionResult> {
    if !batch_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(CoreError::InvalidInput("batch_id tidak valid".to_string()));
    }
    let path = undo_dir(data_dir).join(format!("{batch_id}.json"));
    if !path.is_file() {
        return Err(CoreError::NotFound(format!("batch undo {batch_id}")));
    }
    let bytes = fs::read(&path)?;
    let mut batch: UndoBatchFile = serde_json::from_slice(&bytes)?;
    if batch.reverted {
        return Err(CoreError::InvalidInput(
            "batch ini sudah pernah dibatalkan".to_string(),
        ));
    }

    let mut reverted_count = 0usize;
    let mut failed_count = 0usize;
    let mut errors = Vec::new();

    for entry in batch.entries.iter().rev() {
        let src = PathBuf::from(&entry.source_path);
        let dst = PathBuf::from(&entry.target_path);

        match batch.mode {
            OrganizeMode::Move => {
                if !dst.is_file() {
                    failed_count += 1;
                    errors.push(format!("berkas tujuan tidak ada: {}", entry.target_path));
                    continue;
                }
                if src.exists() {
                    failed_count += 1;
                    errors.push(format!("berkas asal sudah terisi: {}", entry.source_path));
                    continue;
                }
                if let Some(parent) = src.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                match move_file_safe(&dst, &src) {
                    Ok(()) => reverted_count += 1,
                    Err(e) => {
                        failed_count += 1;
                        errors.push(format!("gagal mengembalikan {}: {e}", entry.target_path));
                    }
                }
            }
            OrganizeMode::Copy => {
                if !dst.is_file() {
                    reverted_count += 1;
                    continue;
                }
                // Guard: never remove the copied file if the original no longer exists.
                if !src.is_file() {
                    failed_count += 1;
                    errors.push(format!(
                        "lewati hapus salinan karena berkas asal tidak ditemukan: {}",
                        entry.source_path
                    ));
                    continue;
                }
                match fs::remove_file(&dst) {
                    Ok(()) => reverted_count += 1,
                    Err(e) => {
                        failed_count += 1;
                        errors.push(format!("gagal menghapus salinan {}: {e}", entry.target_path));
                    }
                }
            }
        }
    }

    if failed_count == 0 {
        batch.reverted = true;
        let updated = serde_json::to_vec_pretty(&batch)?;
        write_bytes_atomic(&path, &updated)?;
    }

    Ok(UndoExecutionResult {
        batch_id: batch.batch_id,
        reverted_count,
        failed_count,
        errors,
    })
}

fn undo_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("undo")
}

fn move_file_safe(src: &Path, dst: &Path) -> std::io::Result<()> {
    match fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(_) => {
            let src_len = fs::metadata(src)?.len();
            let copied = fs::copy(src, dst)?;
            if copied != src_len {
                let _ = fs::remove_file(dst);
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    "ukuran salinan lintas drive tidak cocok",
                ));
            }
            fs::remove_file(src)
        }
    }
}

fn classify_for_organizer(
    path: &Path,
    rel_path: &str,
    kind: AssetKind,
) -> (&'static str, &'static str, &'static str) {
    let lower = rel_path.to_ascii_lowercase();
    match kind {
        AssetKind::Lut => {
            let space = parse_cube_file(path)
                .map(|lut| classify_lut_space(path, rel_path, lut.title.as_deref(), &lut))
                .unwrap_or_else(|_| {
                    if lower.contains("log") || lower.contains("slog") || lower.contains("clog") {
                        LutSpace::Log
                    } else {
                        LutSpace::Rec709
                    }
                });
            match space {
                LutSpace::Log => ("03. LUT & Preset/LUT Log", "LUT Log", "LUT-LOG"),
                LutSpace::Rec709 => ("03. LUT & Preset/LUT Rec709", "LUT Rec709", "LUT-709"),
            }
        }
        AssetKind::Preset => ("03. LUT & Preset/Preset Lightroom", "Preset Lightroom", "XMP"),
        AssetKind::Audio => {
            if lower.contains("ambience")
                || lower.contains("ambient")
                || lower.contains("atmos")
                || lower.contains("roomtone")
                || lower.contains("rain")
            {
                return ("01. Audio/Ambience", "Ambience", "AMB");
            }
            if let Ok(info) = analyze_audio_file(path) {
                if info.duration_ms >= 15_000 {
                    return ("01. Audio/BGM", "BGM", "BGM");
                }
                return ("01. Audio/SFX", "SFX", "SFX");
            }
            if lower.contains("bgm") || lower.contains("music") || lower.contains("song") {
                ("01. Audio/BGM", "BGM", "BGM")
            } else {
                ("01. Audio/SFX", "SFX", "SFX")
            }
        }
        AssetKind::Video => {
            if lower.contains("overlay")
                || lower.contains("transisi")
                || lower.contains("transition")
                || lower.contains("flare")
                || lower.contains("lightleak")
                || lower.contains("glitch")
            {
                ("02. Video/Overlay & Transisi", "Overlay & Transisi", "OVL")
            } else if lower.contains("motion")
                || lower.contains("lower")
                || lower.contains("title")
                || lower.contains("intro")
                || lower.contains("hud")
                || lower.contains("animated")
            {
                ("02. Video/Motion Graphics", "Motion Graphics", "MGFX")
            } else {
                ("02. Video/B-Roll", "B-Roll", "BROLL")
            }
        }
        AssetKind::Font => {
            if lower.contains("mono")
                || lower.contains("code")
                || lower.contains("script")
                || lower.contains("hand")
                || lower.contains("brush")
            {
                ("04. Font/Mono & Script", "Mono & Script", "FONT")
            } else if lower.contains("display")
                || lower.contains("poster")
                || lower.contains("headline")
                || lower.contains("black")
            {
                ("04. Font/Display", "Display", "FONT")
            } else {
                ("04. Font/Sans & Serif", "Sans & Serif", "FONT")
            }
        }
        AssetKind::Vector => ("05. Gambar & Desain/SVG & Ikon", "SVG & Ikon", "SVG"),
        AssetKind::Raw | AssetKind::Psd => ("05. Gambar & Desain/RAW & PSD", "RAW & PSD", "RAW"),
        AssetKind::Image => {
            if lower.contains("texture")
                || lower.contains("tekstur")
                || lower.contains("grain")
                || lower.contains("paper")
                || lower.contains("mockup")
                || lower.contains("grunge")
            {
                ("05. Gambar & Desain/Tekstur & Mockup", "Tekstur & Mockup", "TEX")
            } else {
                ("05. Gambar & Desain/Foto & PNG", "Foto & PNG", "IMG")
            }
        }
    }
}

fn build_standardized_filename(
    path: &Path,
    prefix: &str,
    pack_name: Option<&str>,
    ext_lower: &str,
) -> String {
    let raw_stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("asset");
    let clean_stem = clean_filename_stem(raw_stem, prefix);
    let clean_pack = pack_name
        .map(|p| sanitize_token_compact(p))
        .filter(|p| !p.is_empty() && !clean_stem.to_ascii_lowercase().starts_with(&p.to_ascii_lowercase()));

    let mut parts: Vec<String> = vec![prefix.to_string()];
    if let Some(pack) = clean_pack {
        parts.push(pack);
    }
    if !clean_stem.is_empty() {
        parts.push(clean_stem);
    } else {
        parts.push("Asset".to_string());
    }

    format!("{}.{ext_lower}", parts.join("_"))
}

fn clean_filename_stem(raw: &str, prefix: &str) -> String {
    let mut s = raw.to_string();
    // Strip common copy/final suffixes like "(1)", "(2)", "[free]", "Copy of ".
    for junk in ["(1)", "(2)", "(3)", "(copy)", "[free]", "[FREE]", "Copy of ", "copy of "] {
        s = s.replace(junk, " ");
    }

    let tokens: Vec<String> = s
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .filter(|t| {
            let l = t.to_ascii_lowercase();
            l != "final" && l != "copy" && l != "new" && l != "fixed"
        })
        .map(|t| {
            let mut chars = t.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect();

    let joined = tokens.join("-");
    let prefix_lower = prefix.to_ascii_lowercase();
    if joined.to_ascii_lowercase().starts_with(&format!("{prefix_lower}-")) {
        joined[prefix.len() + 1..].to_string()
    } else if joined.to_ascii_lowercase() == prefix_lower {
        String::new()
    } else {
        joined
    }
}

fn sanitize_token_compact(raw: &str) -> String {
    raw.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .take(3)
        .map(|t| {
            let mut chars = t.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join("-")
}

fn sanitize_path_token(raw: &str) -> String {
    raw.chars()
        .filter(|&c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect::<String>()
        .trim()
        .to_string()
}

fn resolve_unique_target(
    dest_dir: &Path,
    filename: &str,
    source_path: &str,
    reserved: &mut HashSet<String>,
) -> (String, String, bool) {
    let candidate_path = normalize_windows_path(&dest_dir.join(filename));
    let key = candidate_path.to_ascii_lowercase();

    let already_exists_other = Path::new(&candidate_path).exists()
        && !candidate_path.eq_ignore_ascii_case(source_path);
    if !reserved.contains(&key) && !already_exists_other {
        reserved.insert(key);
        return (filename.to_string(), candidate_path, false);
    }

    let p = Path::new(filename);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("asset");
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");

    for n in 2..=9999 {
        let renamed = if ext.is_empty() {
            format!("{stem}_{n:02}")
        } else {
            format!("{stem}_{n:02}.{ext}")
        };
        let next_path = normalize_windows_path(&dest_dir.join(&renamed));
        let next_key = next_path.to_ascii_lowercase();
        if !reserved.contains(&next_key) && !Path::new(&next_path).exists() {
            reserved.insert(next_key);
            return (renamed, next_path, true);
        }
    }

    reserved.insert(key);
    (filename.to_string(), candidate_path, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn scaffolds_16_structured_subfolders_idempotently() {
        let dir = TempDir::new().unwrap();
        let (root, created) =
            scaffold_structured_library_dirs(dir.path().to_str().unwrap(), Some("Pustaka Aset"))
                .unwrap();
        assert_eq!(created.len(), STRUCTURED_SUBFOLDERS.len());
        assert!(Path::new(&root).join("03. LUT & Preset").join("LUT Log").is_dir());
        assert!(Path::new(&root)
            .join("03. LUT & Preset")
            .join("Preset Lightroom")
            .is_dir());
    }

    #[test]
    fn dry_run_execute_copy_move_and_undo_work_safely() {
        let dir = TempDir::new().unwrap();
        let src = dir.path().join("MessyDownloads");
        let pack = src.join("Sony Pack");
        fs::create_dir_all(&pack).unwrap();

        let lut_log = pack.join("Sony_SLog3 FINAL (1).cube");
        let lut_dup = src.join("Sony_SLog3 FINAL (2).cube");
        let xmp_file = pack.join("Warm Film (1).xmp");
        fs::write(&lut_log, "LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n").unwrap();
        fs::write(&lut_dup, "LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n").unwrap();
        fs::write(&xmp_file, "<x:xmpmeta><rdf:RDF crs:Exposure2012=\"+0.2\"/></x:xmpmeta>").unwrap();

        let target = dir.path().join("Library");
        let data_dir = dir.path().join("AppData");

        // Dry-run must NOT touch disk.
        let plan = plan_library_organization(&OrganizePlanRequest {
            source_dir: src.to_string_lossy().to_string(),
            target_root: target.to_string_lossy().to_string(),
            mode: OrganizeMode::Move,
            standardize_names: true,
        })
        .unwrap();
        assert_eq!(plan.total_files, 3);
        assert!(!target.exists());
        assert!(plan.items.iter().any(|i| i.target_subfolder == "03. LUT & Preset/LUT Log"));
        assert!(plan.items.iter().any(|i| i.target_subfolder == "03. LUT & Preset/Preset Lightroom"));
        assert!(plan.items.iter().any(|i| i.new_filename.starts_with("LUT-LOG_")));
        assert!(plan.items.iter().any(|i| i.new_filename.starts_with("XMP_")));

        // Execute Move.
        let exec = execute_library_organization(
            &data_dir,
            &OrganizeExecuteRequest {
                source_dir: plan.source_dir.clone(),
                target_root: plan.target_root.clone(),
                mode: OrganizeMode::Move,
                standardize_names: true,
                items: plan.items.clone(),
            },
        )
        .unwrap();
        assert_eq!(exec.succeeded, 3);
        assert_eq!(exec.failed, 0);
        assert!(!lut_log.exists());
        assert!(Path::new(&plan.items[0].target_path).is_file());

        let batches = list_undo_batches(&data_dir).unwrap();
        assert_eq!(batches.len(), 1);
        assert!(!batches[0].reverted);

        // Undo Move must restore all original files to source paths.
        let undone = undo_organization_batch(&data_dir, &exec.batch_id).unwrap();
        assert_eq!(undone.reverted_count, 3);
        assert_eq!(undone.failed_count, 0);
        assert!(lut_log.is_file());
        assert!(xmp_file.is_file());

        let batches_after = list_undo_batches(&data_dir).unwrap();
        assert!(batches_after[0].reverted);
    }
}
