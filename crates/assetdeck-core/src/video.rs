use crate::cache::CacheStore;
use crate::color::extract_dominant_colors;
use crate::models::AssetColor;
use crate::settings::FfmpegStatus;
use crate::thumb::encode_webp;
use crate::{CoreError, CoreResult};
use serde::Deserialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const FFMPEG_TIMEOUT_SECS: u64 = 15;
pub const SPRITE_FRAME_COUNT: usize = 10;

#[derive(Debug, Clone)]
pub struct VideoExtraction {
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub duration_ms: Option<i64>,
    pub codec: Option<String>,
    pub has_alpha: bool,
    pub thumb_key: Option<String>,
    pub sprite_frames: i64,
    pub dominant_hex: Option<String>,
    pub colors: Vec<AssetColor>,
}

/// Detects `ffmpeg` and `ffprobe` in priority order: configured path, exe-sibling `bin/`, then `PATH`.
pub fn detect_ffmpeg(configured_ffmpeg_path: Option<&str>, exe_dir: Option<&Path>) -> FfmpegStatus {
    let exe_name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    let probe_name = if cfg!(windows) {
        "ffprobe.exe"
    } else {
        "ffprobe"
    };

    let mut candidates: Vec<(PathBuf, PathBuf, &'static str)> = Vec::new();

    if let Some(cfg) = configured_ffmpeg_path.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(cfg);
        if p.is_dir() {
            candidates.push((p.join(exe_name), p.join(probe_name), "custom"));
        } else if p.is_file() {
            let sibling_probe = p
                .parent()
                .map(|dir| dir.join(probe_name))
                .unwrap_or_else(|| PathBuf::from(probe_name));
            candidates.push((p, sibling_probe, "custom"));
        }
    }

    if let Some(dir) = exe_dir {
        let bin_dir = dir.join("bin");
        candidates.push((bin_dir.join(exe_name), bin_dir.join(probe_name), "local_bin"));
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let ff = dir.join(exe_name);
            if ff.is_file() {
                candidates.push((ff, dir.join(probe_name), "path"));
                break;
            }
        }
    }

    for (ffmpeg_bin, ffprobe_bin, source) in candidates {
        if !ffmpeg_bin.is_file() {
            continue;
        }
        if let Some(version) = probe_binary_version(&ffmpeg_bin) {
            let probe_ok = ffprobe_bin.is_file();
            return FfmpegStatus {
                available: probe_ok,
                ffmpeg_path: Some(ffmpeg_bin.to_string_lossy().to_string()),
                ffprobe_path: if probe_ok {
                    Some(ffprobe_bin.to_string_lossy().to_string())
                } else {
                    None
                },
                version: Some(version),
                source: Some(source.to_string()),
            };
        }
    }

    FfmpegStatus::default()
}

fn probe_binary_version(bin: &Path) -> Option<String> {
    let mut cmd = new_hidden_command(bin);
    cmd.arg("-version");
    let out = run_command_with_timeout(&mut cmd, Duration::from_secs(5)).ok()?;
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    stdout.lines().next().map(|l| l.trim().to_string())
}

#[derive(Deserialize)]
struct FfprobeOutput {
    streams: Option<Vec<FfprobeStream>>,
    format: Option<FfprobeFormat>,
}

#[derive(Deserialize)]
struct FfprobeStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    pix_fmt: Option<String>,
    width: Option<i64>,
    height: Option<i64>,
    duration: Option<String>,
}

#[derive(Deserialize)]
struct FfprobeFormat {
    duration: Option<String>,
}

pub fn pix_fmt_has_alpha(pix_fmt: Option<&str>) -> bool {
    let Some(fmt) = pix_fmt else {
        return false;
    };
    let lower = fmt.to_ascii_lowercase();
    lower.contains("yuva")
        || lower.contains("rgba")
        || lower.contains("argb")
        || lower.contains("bgra")
        || lower.contains("abgr")
        || lower.contains("gbrap")
        || lower.starts_with("ya")
}

/// Computes 10 safe seek timestamps clamped for ultra-short (`< 1 s`) clips.
pub fn compute_sprite_timestamps(duration_secs: f64) -> [f64; SPRITE_FRAME_COUNT] {
    let mut out = [0.0f64; SPRITE_FRAME_COUNT];
    if !duration_secs.is_finite() || duration_secs <= 0.12 {
        return out;
    }
    let safe_max = if duration_secs < 1.0 {
        (duration_secs - 0.04).max(0.0)
    } else {
        (duration_secs - 0.08).max(0.0)
    };
    let start_frac = if duration_secs < 1.0 { 0.0 } else { 0.05 };
    let span_frac = if duration_secs < 1.0 { 0.96 } else { 0.90 };
    for (i, slot) in out.iter_mut().enumerate() {
        let frac = start_frac + span_frac * (i as f64 / (SPRITE_FRAME_COUNT - 1) as f64);
        *slot = (duration_secs * frac).clamp(0.0, safe_max);
    }
    out
}

/// Extracts metadata via `ffprobe`, a `480 px` WebP poster + 5 dominant colors,
/// alpha pixel format flag, and a horizontal 10-frame filmstrip sprite WebP (`320x180`/frame).
pub fn extract_video_media(
    path: &Path,
    cache: &CacheStore,
    thumb_key: &str,
    ffmpeg_status: &FfmpegStatus,
) -> CoreResult<VideoExtraction> {
    let (ffmpeg_bin, ffprobe_bin) = match (&ffmpeg_status.ffmpeg_path, &ffmpeg_status.ffprobe_path)
    {
        (Some(ff), Some(fp)) if ffmpeg_status.available => (PathBuf::from(ff), PathBuf::from(fp)),
        _ => {
            return Err(CoreError::InvalidInput(
                "FFmpeg/FFprobe belum terpasang".to_string(),
            ))
        }
    };

    let mut probe_cmd = new_hidden_command(&ffprobe_bin);
    probe_cmd.args([
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
    ]);
    probe_cmd.arg(path);
    let probe_out =
        run_command_with_timeout(&mut probe_cmd, Duration::from_secs(FFMPEG_TIMEOUT_SECS))?;
    if !probe_out.status.success() {
        return Err(CoreError::Image(
            "ffprobe gagal membaca metadata video".to_string(),
        ));
    }

    let parsed: FfprobeOutput = serde_json::from_slice(&probe_out.stdout)
        .map_err(|e| CoreError::Image(format!("ffprobe JSON invalid: {e}")))?;

    let video_stream = parsed
        .streams
        .as_deref()
        .and_then(|s| s.iter().find(|st| st.codec_type.as_deref() == Some("video")));

    let width = video_stream.and_then(|s| s.width);
    let height = video_stream.and_then(|s| s.height);
    let codec = video_stream.and_then(|s| s.codec_name.clone());
    let has_alpha = pix_fmt_has_alpha(video_stream.and_then(|s| s.pix_fmt.as_deref()));

    let duration_secs: f64 = parsed
        .format
        .as_ref()
        .and_then(|f| f.duration.as_deref())
        .or_else(|| video_stream.and_then(|s| s.duration.as_deref()))
        .and_then(|d| d.parse::<f64>().ok())
        .filter(|d| d.is_finite() && *d >= 0.0)
        .unwrap_or(0.0);

    let duration_ms = if duration_secs > 0.0 {
        Some((duration_secs * 1000.0).round() as i64)
    } else {
        None
    };

    let poster_seek = if duration_secs > 0.25 {
        (duration_secs * 0.15)
            .clamp(0.0, (duration_secs - 0.05).max(0.0))
            .min(5.0)
    } else {
        0.0
    };

    let poster_png = extract_poster_png(&ffmpeg_bin, path, poster_seek)
        .or_else(|_| extract_poster_png(&ffmpeg_bin, path, 0.0))?;
    let poster_img = image::load_from_memory(&poster_png)
        .map_err(|e| CoreError::Image(format!("gagal decode poster frame video: {e}")))?;
    let colors = extract_dominant_colors(&poster_img, 5);
    let dominant_hex = colors.first().map(|c| c.hex.clone());
    let poster_webp = encode_webp(&poster_img)?;
    cache.write_thumb_atomic(thumb_key, &poster_webp)?;

    // Graceful fallback: keep single poster frame (`sprite_frames = 0`) if filmstrip fails.
    let sprite_frames = if duration_secs >= 0.15 {
        match extract_filmstrip_sprite_png(&ffmpeg_bin, path, duration_secs) {
            Ok(sprite_png) => {
                if let Ok(sprite_img) = image::load_from_memory(&sprite_png) {
                    if let Ok(sprite_webp) = encode_webp(&sprite_img) {
                        if cache.write_sprite_atomic(thumb_key, &sprite_webp).is_ok() {
                            SPRITE_FRAME_COUNT as i64
                        } else {
                            0
                        }
                    } else {
                        0
                    }
                } else {
                    0
                }
            }
            Err(_) => 0,
        }
    } else {
        0
    };

    Ok(VideoExtraction {
        width,
        height,
        duration_ms,
        codec,
        has_alpha,
        thumb_key: Some(thumb_key.to_string()),
        sprite_frames,
        dominant_hex,
        colors,
    })
}

fn extract_poster_png(ffmpeg_bin: &Path, path: &Path, seek_secs: f64) -> CoreResult<Vec<u8>> {
    let mut cmd = new_hidden_command(ffmpeg_bin);
    cmd.args(["-v", "error", "-ss", &format!("{seek_secs:.3}"), "-i"]);
    cmd.arg(path);
    cmd.args([
        "-frames:v",
        "1",
        "-vf",
        "scale='min(480,iw)':'min(480,ih)':force_original_aspect_ratio=decrease",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "pipe:1",
    ]);

    let out = run_command_with_timeout(&mut cmd, Duration::from_secs(FFMPEG_TIMEOUT_SECS))?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err(CoreError::Image(
            "ffmpeg gagal membuat poster frame".to_string(),
        ));
    }
    Ok(out.stdout)
}

fn extract_filmstrip_sprite_png(
    ffmpeg_bin: &Path,
    path: &Path,
    duration_secs: f64,
) -> CoreResult<Vec<u8>> {
    let mut cmd = new_hidden_command(ffmpeg_bin);
    cmd.args(["-v", "error"]);

    let timestamps = compute_sprite_timestamps(duration_secs);
    for ts in timestamps {
        cmd.args(["-ss", &format!("{ts:.3}"), "-i"]);
        cmd.arg(path);
    }

    let mut filter = String::new();
    let mut inputs = String::new();
    for i in 0..SPRITE_FRAME_COUNT {
        filter.push_str(&format!(
            "[{i}:v]scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2:color=#12151E,setsar=1[v{i}];"
        ));
        inputs.push_str(&format!("[v{i}]"));
    }
    filter.push_str(&format!("{inputs}hstack=inputs={SPRITE_FRAME_COUNT}[out]"));

    cmd.args([
        "-filter_complex",
        &filter,
        "-map",
        "[out]",
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "pipe:1",
    ]);

    let out = run_command_with_timeout(&mut cmd, Duration::from_secs(FFMPEG_TIMEOUT_SECS))?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err(CoreError::Image(
            "ffmpeg gagal membuat filmstrip sprite".to_string(),
        ));
    }
    Ok(out.stdout)
}

pub fn new_hidden_command(bin: &Path) -> Command {
    let mut cmd = Command::new(bin);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Runs a subprocess with concurrent stdout/stderr draining and kills the child on timeout.
fn run_command_with_timeout(cmd: &mut Command, timeout: Duration) -> CoreResult<Output> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn()?;
    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();

    let out_handle = thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut r) = stdout_pipe {
            let _ = r.read_to_end(&mut buf);
        }
        buf
    });
    let err_handle = thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut r) = stderr_pipe {
            let _ = r.read_to_end(&mut buf);
        }
        buf
    });

    let start = Instant::now();
    let status = loop {
        if let Some(st) = child.try_wait()? {
            break st;
        }
        if start.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            let _ = out_handle.join();
            let _ = err_handle.join();
            return Err(CoreError::Image(format!(
                "proses FFmpeg melewati batas waktu {} detik",
                timeout.as_secs()
            )));
        }
        thread::sleep(Duration::from_millis(15));
    };

    let stdout = out_handle.join().unwrap_or_default();
    let stderr = err_handle.join().unwrap_or_default();
    Ok(Output {
        status,
        stdout,
        stderr,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn sprite_timestamps_clamp_short_clips_and_detect_alpha_pix_fmts() {
        let short = compute_sprite_timestamps(0.40);
        assert!(short[0] >= 0.0);
        assert!(short[9] <= 0.3601);
        assert!(short[9] > short[0]);

        let tiny = compute_sprite_timestamps(0.05);
        assert!(tiny.iter().all(|&t| t == 0.0));

        assert!(pix_fmt_has_alpha(Some("yuva420p")));
        assert!(pix_fmt_has_alpha(Some("rgba")));
        assert!(pix_fmt_has_alpha(Some("gbrap12le")));
        assert!(!pix_fmt_has_alpha(Some("yuv420p")));
    }

    #[test]
    fn graceful_error_when_ffmpeg_unavailable() {
        let dir = TempDir::new().unwrap();
        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let key = CacheStore::compute_key("demo.mp4", 10, 1);
        let res = extract_video_media(
            &dir.path().join("demo.mp4"),
            &cache,
            &key,
            &FfmpegStatus::default(),
        );
        assert!(res.is_err());
    }

    #[test]
    fn real_ffmpeg_extracts_poster_sprite_and_ultra_short_clip() {
        let status = detect_ffmpeg(None, None);
        if !status.available {
            println!("Skipping real FFmpeg test: ffmpeg/ffprobe not installed");
            return;
        }
        let ffmpeg_bin = PathBuf::from(status.ffmpeg_path.as_ref().unwrap());
        let dir = TempDir::new().unwrap();

        let mp4_path = dir.path().join("test_clip.mp4");
        let mut gen = new_hidden_command(&ffmpeg_bin);
        gen.args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=2:size=640x360:rate=24",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
        ]);
        gen.arg(&mp4_path);
        let gen_out = run_command_with_timeout(&mut gen, Duration::from_secs(15)).unwrap();
        assert!(gen_out.status.success());

        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let key = CacheStore::compute_key("test_clip.mp4", 1000, 1);
        let info = extract_video_media(&mp4_path, &cache, &key, &status).unwrap();
        assert_eq!(info.width, Some(640));
        assert_eq!(info.height, Some(360));
        assert!(!info.has_alpha);
        assert_eq!(info.sprite_frames, 10);

        let thumb_bytes = fs::read(cache.thumb_path(&key).unwrap()).unwrap();
        let poster = image::load_from_memory(&thumb_bytes).unwrap();
        assert_eq!(poster.width(), 480);

        let sprite_bytes = fs::read(cache.sprite_path(&key).unwrap()).unwrap();
        let sprite = image::load_from_memory(&sprite_bytes).unwrap();
        assert_eq!(sprite.width(), 3200);
        assert_eq!(sprite.height(), 180);

        // Ultra-short 0.4s clip must extract cleanly without failing seek bounds.
        let short_path = dir.path().join("flash_04s.mp4");
        let mut gen_short = new_hidden_command(&ffmpeg_bin);
        gen_short.args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=0.4:size=320x180:rate=30",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
        ]);
        gen_short.arg(&short_path);
        let short_out = run_command_with_timeout(&mut gen_short, Duration::from_secs(15)).unwrap();
        assert!(short_out.status.success());

        let short_key = CacheStore::compute_key("flash_04s.mp4", 500, 1);
        let short_info = extract_video_media(&short_path, &cache, &short_key, &status).unwrap();
        assert!(short_info.thumb_key.is_some());
        assert!(cache.thumb_path(&short_key).unwrap().is_file());
    }
}
