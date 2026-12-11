use crate::cache::write_bytes_atomic;
use crate::CoreResult;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default)]
    pub ffmpeg_path: Option<String>,
    #[serde(default)]
    pub lut_sample_path: Option<String>,
    #[serde(default = "default_hover_audio")]
    pub hover_audio: bool,
    #[serde(default = "default_cache_limit_mb")]
    pub cache_limit_mb: u64,
}

fn default_theme() -> String {
    "dark".to_string()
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
            ffmpeg_path: None,
            lut_sample_path: None,
            hover_audio: default_hover_audio(),
            cache_limit_mb: default_cache_limit_mb(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct FfmpegStatus {
    pub available: bool,
    pub ffmpeg_path: Option<String>,
    pub ffprobe_path: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettingsResponse {
    pub settings: AppSettings,
    pub ffmpeg_status: FfmpegStatus,
}

pub fn load_settings(path: &Path) -> AppSettings {
    let Ok(bytes) = fs::read(path) else {
        return AppSettings::default();
    };
    serde_json::from_slice::<AppSettings>(&bytes).unwrap_or_default()
}

pub fn save_settings_atomic(path: &Path, settings: &AppSettings) -> CoreResult<()> {
    let normalized = AppSettings {
        theme: if settings.theme == "light" {
            "light".to_string()
        } else {
            "dark".to_string()
        },
        ffmpeg_path: settings
            .ffmpeg_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        lut_sample_path: settings
            .lut_sample_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        hover_audio: settings.hover_audio,
        cache_limit_mb: settings.cache_limit_mb.clamp(128, 65536),
    };
    let bytes = serde_json::to_vec_pretty(&normalized)?;
    write_bytes_atomic(path, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn settings_atomic_save_and_reload_roundtrips() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("settings.json");
        assert_eq!(load_settings(&file), AppSettings::default());

        let custom = AppSettings {
            theme: "light".to_string(),
            ffmpeg_path: Some(r"C:\tools\ffmpeg.exe".to_string()),
            lut_sample_path: Some(r"D:\Photos\sample.jpg".to_string()),
            hover_audio: false,
            cache_limit_mb: 4096,
        };
        save_settings_atomic(&file, &custom).unwrap();
        let loaded = load_settings(&file);
        assert_eq!(loaded, custom);
    }
}
