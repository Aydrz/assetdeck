use std::path::{Path, PathBuf};

pub const DEFAULT_EXCLUDED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "$recycle.bin",
    "system volume information",
];

/// Strips Windows extended-length prefixes (`\\?\` and `\\?\UNC\`) so OLE `CF_HDROP`
/// targets (CapCut, DaVinci Resolve, Photoshop, Figma, Explorer) accept the path.
pub fn normalize_windows_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let stripped = if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(local) = raw.strip_prefix(r"\\?\") {
        local.to_string()
    } else {
        raw.into_owned()
    };

    #[cfg(windows)]
    {
        stripped.replace('/', r"\")
    }
    #[cfg(not(windows))]
    {
        stripped
    }
}

pub fn canonicalize_normalized(path: &Path) -> std::io::Result<String> {
    let canonical = std::fs::canonicalize(path)?;
    Ok(normalize_windows_path(&canonical))
}

pub fn normalize_path_str(raw: &str) -> String {
    normalize_windows_path(&PathBuf::from(raw))
}

pub fn is_excluded_dir_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    DEFAULT_EXCLUDED_DIRS.iter().any(|&ex| ex == lower)
}

pub fn is_temp_file_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".tmp")
        || lower.ends_with(".assetdeck.tmp")
        || lower.ends_with(".part")
        || lower.starts_with("~$")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_extended_windows_local_and_unc_prefixes() {
        assert_eq!(
            normalize_path_str(r"\\?\D:\Aset Kreatif\SFX\Whoosh 01.wav"),
            r"D:\Aset Kreatif\SFX\Whoosh 01.wav"
        );
        assert_eq!(
            normalize_path_str(r"\\?\UNC\nas-studio\share\B-Roll\clip.mp4"),
            r"\\nas-studio\share\B-Roll\clip.mp4"
        );
        assert_eq!(
            normalize_path_str(r"D:\Aset\normal.png"),
            r"D:\Aset\normal.png"
        );
    }

    #[test]
    fn recognizes_default_exclusions_and_temp_files() {
        assert!(is_excluded_dir_name(".git"));
        assert!(is_excluded_dir_name("NODE_MODULES"));
        assert!(is_excluded_dir_name("$RECYCLE.BIN"));
        assert!(is_excluded_dir_name("System Volume Information"));
        assert!(!is_excluded_dir_name("SFX Transisi"));

        assert!(is_temp_file_name("render.tmp"));
        assert!(is_temp_file_name("thumb.assetdeck.tmp"));
        assert!(is_temp_file_name("~$doc.psd"));
        assert!(!is_temp_file_name("clip.mp4"));
    }
}
