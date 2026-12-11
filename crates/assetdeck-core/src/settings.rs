use crate::cache::write_bytes_atomic;
use crate::CoreResult;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub ffmpeg_path: Option<String>,
    #[serde(default)]
    pub lut_sample_path: Option<String>,
    #[serde(default = "default_lut_sample_preset")]
    pub lut_sample_preset: String,
    #[serde(default)]
    pub lut_sample_rec709_path: Option<String>,
    #[serde(default)]
    pub lut_sample_log_path: Option<String>,
    #[serde(default = "default_hover_audio")]
    pub hover_audio: bool,
    #[serde(default = "default_cache_limit_mb")]
    pub cache_limit_mb: u64,
    #[serde(default)]
    pub onboarding_dismissed: bool,
}

fn default_theme() -> String {
    "dark".to_string()
}

fn default_language() -> String {
    "id".to_string()
}

fn default_lut_sample_preset() -> String {
    "daylight".to_string()
}

fn default_hover_audio() -> bool {
    true
}

fn default_cache_limit_mb() -> u64 {
    2048
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            language: default_language(),
            ffmpeg_path: None,
            lut_sample_path: None,
            lut_sample_preset: default_lut_sample_preset(),
            lut_sample_rec709_path: None,
            lut_sample_log_path: None,
            hover_audio: default_hover_audio(),
            cache_limit_mb: default_cache_limit_mb(),
            onboarding_dismissed: false,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct FfmpegStatus {
    pub available: bool,
    pub ffmpeg_path: Option<String>,
    pub ffprobe_path: Option<String>,
    pub version: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettingsResponse {
    pub settings: AppSettings,
    pub ffmpeg_status: FfmpegStatus,
}

fn clean_opt_path(p: &Option<String>) -> Option<String> {
    p.as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn normalize_preset(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "dusk" => "dusk".to_string(),
        "custom" => "custom".to_string(),
        _ => "daylight".to_string(),
    }
}

pub fn load_settings(path: &Path) -> AppSettings {
    let Ok(bytes) = fs::read(path) else {
        return AppSettings::default();
    };
    let mut parsed = serde_json::from_slice::<AppSettings>(&bytes).unwrap_or_default();
    parsed.theme = if parsed.theme == "light" {
        "light".to_string()
    } else {
        "dark".to_string()
    };
    parsed.language = if parsed.language.eq_ignore_ascii_case("en") {
        "en".to_string()
    } else {
        "id".to_string()
    };
    parsed.lut_sample_preset = normalize_preset(&parsed.lut_sample_preset);
    parsed.lut_sample_rec709_path = clean_opt_path(&parsed.lut_sample_rec709_path)
        .or_else(|| clean_opt_path(&parsed.lut_sample_path));
    parsed.lut_sample_path = parsed.lut_sample_rec709_path.clone();
    parsed.lut_sample_log_path = clean_opt_path(&parsed.lut_sample_log_path);
    parsed.ffmpeg_path = clean_opt_path(&parsed.ffmpeg_path);
    parsed
}

pub fn save_settings_atomic(path: &Path, settings: &AppSettings) -> CoreResult<()> {
    let rec709 = clean_opt_path(&settings.lut_sample_rec709_path)
        .or_else(|| clean_opt_path(&settings.lut_sample_path));
    let log = clean_opt_path(&settings.lut_sample_log_path);
    let normalized = AppSettings {
        theme: if settings.theme == "light" {
            "light".to_string()
        } else {
            "dark".to_string()
        },
        language: if settings.language.eq_ignore_ascii_case("en") {
            "en".to_string()
        } else {
            "id".to_string()
        },
        ffmpeg_path: clean_opt_path(&settings.ffmpeg_path),
        lut_sample_path: rec709.clone(),
        lut_sample_preset: normalize_preset(&settings.lut_sample_preset),
        lut_sample_rec709_path: rec709,
        lut_sample_log_path: log,
        hover_audio: settings.hover_audio,
        cache_limit_mb: settings.cache_limit_mb.clamp(128, 65536),
        onboarding_dismissed: settings.onboarding_dismissed,
    };
    let bytes = serde_json::to_vec_pretty(&normalized)?;
    write_bytes_atomic(path, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn settings_atomic_save_and_reload_roundtrips_and_loads_legacy_json() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("settings.json");
        assert_eq!(load_settings(&file), AppSettings::default());

        // Legacy settings file without v0.1 extended keys loads cleanly.
        let legacy = r#"{"theme":"light","lut_sample_path":"D:\\Photos\\rec.jpg","hover_audio":false,"cache_limit_mb":1024}"#;
        fs::write(&file, legacy).unwrap();
        let from_legacy = load_settings(&file);
        assert_eq!(from_legacy.theme, "light");
        assert_eq!(from_legacy.language, "id");
        assert_eq!(from_legacy.lut_sample_preset, "daylight");
        assert_eq!(
            from_legacy.lut_sample_rec709_path.as_deref(),
            Some(r"D:\Photos\rec.jpg")
        );
        assert!(!from_legacy.onboarding_dismissed);

        let custom = AppSettings {
            theme: "light".to_string(),
            language: "en".to_string(),
            ffmpeg_path: Some(r"C:\tools\ffmpeg.exe".to_string()),
            lut_sample_path: Some(r"D:\Photos\sample.jpg".to_string()),
            lut_sample_preset: "custom".to_string(),
            lut_sample_rec709_path: Some(r"D:\Photos\sample.jpg".to_string()),
            lut_sample_log_path: Some(r"D:\Photos\slog3.jpg".to_string()),
            hover_audio: false,
            cache_limit_mb: 4096,
            onboarding_dismissed: true,
        };
        save_settings_atomic(&file, &custom).unwrap();
        let loaded = load_settings(&file);
        assert_eq!(loaded, custom);
    }
}
