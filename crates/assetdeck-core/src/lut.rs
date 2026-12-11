use crate::cache::CacheStore;
use crate::color::extract_dominant_colors;
use crate::models::{AssetColor, LutSpace};
use crate::settings::AppSettings;
use crate::thumb::encode_webp;
use crate::{CoreError, CoreResult};
use image::codecs::jpeg::JpegEncoder;
use image::{imageops::FilterType, DynamicImage, RgbImage};
use rayon::prelude::*;
use std::fs;
use std::path::Path;
use std::sync::Arc;

pub const LUT_THUMB_MAX_DIM: u32 = 360;
pub const LUT_PREVIEW_MAX_DIM: u32 = 720;
const MAX_CUBE_SIZE: usize = 65;

const SAMPLE_DAYLIGHT_REC709: &[u8] = include_bytes!("../assets/sample_rec709.jpg");
const SAMPLE_DAYLIGHT_LOG: &[u8] = include_bytes!("../assets/sample_log.jpg");
const SAMPLE_DUSK_REC709: &[u8] = include_bytes!("../assets/sample_dusk_rec709.jpg");
const SAMPLE_DUSK_LOG: &[u8] = include_bytes!("../assets/sample_dusk_log.jpg");

#[derive(Debug, Clone)]
pub struct CubeLut {
    pub title: Option<String>,
    pub size: usize,
    pub domain_min: [f32; 3],
    pub domain_max: [f32; 3],
    /// Table in Adobe/Iridas order: Red changes fastest, then Green, then Blue.
    pub table: Vec<[f32; 3]>,
}

#[derive(Debug, Clone)]
pub struct DecodedRgb {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct LutSampleCache {
    pub sample_hash: String,
    pub thumb_360: Arc<DecodedRgb>,
    pub preview_720: Arc<DecodedRgb>,
    pub preview_jpeg: Arc<Vec<u8>>,
}

#[derive(Debug, Clone)]
pub struct LutSampleBank {
    pub active_preset: String,
    pub daylight_rec709: LutSampleCache,
    pub daylight_log: LutSampleCache,
    pub dusk_rec709: LutSampleCache,
    pub dusk_log: LutSampleCache,
    pub custom_rec709: Option<LutSampleCache>,
    pub custom_log: Option<LutSampleCache>,
}

impl LutSampleBank {
    pub fn build(settings: &AppSettings) -> CoreResult<Self> {
        let daylight_rec709 = build_sample_from_bytes(SAMPLE_DAYLIGHT_REC709)?;
        let daylight_log = build_sample_from_bytes(SAMPLE_DAYLIGHT_LOG)?;
        let dusk_rec709 = build_sample_from_bytes(SAMPLE_DUSK_REC709)?;
        let dusk_log = build_sample_from_bytes(SAMPLE_DUSK_LOG)?;

        let custom_rec709 = settings
            .lut_sample_rec709_path
            .as_deref()
            .or(settings.lut_sample_path.as_deref())
            .and_then(|p| build_sample_from_path(p).ok());

        let custom_log = settings
            .lut_sample_log_path
            .as_deref()
            .and_then(|p| build_sample_from_path(p).ok());

        let active_preset = match settings.lut_sample_preset.as_str() {
            "dusk" => "dusk".to_string(),
            "custom" => "custom".to_string(),
            _ => "daylight".to_string(),
        };

        Ok(Self {
            active_preset,
            daylight_rec709,
            daylight_log,
            dusk_rec709,
            dusk_log,
            custom_rec709,
            custom_log,
        })
    }

    pub fn resolve(&self, space: LutSpace, preset_override: Option<&str>) -> &LutSampleCache {
        let preset = preset_override
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(self.active_preset.as_str());

        match (preset.to_ascii_lowercase().as_str(), space) {
            ("dusk", LutSpace::Log) => &self.dusk_log,
            ("dusk", LutSpace::Rec709) => &self.dusk_rec709,
            ("custom", LutSpace::Log) => self.custom_log.as_ref().unwrap_or(&self.daylight_log),
            ("custom", LutSpace::Rec709) => {
                self.custom_rec709.as_ref().unwrap_or(&self.daylight_rec709)
            }
            (_, LutSpace::Log) => &self.daylight_log,
            (_, LutSpace::Rec709) => &self.daylight_rec709,
        }
    }
}

#[derive(Debug, Clone)]
pub struct LutThumbResult {
    pub thumb_key: String,
    pub lut_size: i64,
    pub lut_space: LutSpace,
    pub dominant_hex: Option<String>,
    pub colors: Vec<AssetColor>,
}

impl CubeLut {
    #[inline]
    pub fn sample_trilinear(&self, rgb: [f32; 3]) -> [f32; 3] {
        let n = self.size;
        let max_idx = (n - 1) as f32;

        let norm = |v: f32, lo: f32, hi: f32| -> f32 {
            let span = hi - lo;
            if span.abs() < 1e-6 {
                0.0
            } else {
                ((v - lo) / span).clamp(0.0, 1.0)
            }
        };

        let rx = norm(rgb[0], self.domain_min[0], self.domain_max[0]) * max_idx;
        let gy = norm(rgb[1], self.domain_min[1], self.domain_max[1]) * max_idx;
        let bz = norm(rgb[2], self.domain_min[2], self.domain_max[2]) * max_idx;

        let r0 = (rx.floor() as usize).min(n - 1);
        let g0 = (gy.floor() as usize).min(n - 1);
        let b0 = (bz.floor() as usize).min(n - 1);
        let r1 = (r0 + 1).min(n - 1);
        let g1 = (g0 + 1).min(n - 1);
        let b1 = (b0 + 1).min(n - 1);

        let fr = rx - r0 as f32;
        let fg = gy - g0 as f32;
        let fb = bz - b0 as f32;

        let idx = |r: usize, g: usize, b: usize| -> [f32; 3] {
            self.table[r + g * n + b * n * n]
        };

        let c000 = idx(r0, g0, b0);
        let c100 = idx(r1, g0, b0);
        let c010 = idx(r0, g1, b0);
        let c110 = idx(r1, g1, b0);
        let c001 = idx(r0, g0, b1);
        let c101 = idx(r1, g0, b1);
        let c011 = idx(r0, g1, b1);
        let c111 = idx(r1, g1, b1);

        let lerp3 = |a: [f32; 3], b: [f32; 3], t: f32| -> [f32; 3] {
            [
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t,
                a[2] + (b[2] - a[2]) * t,
            ]
        };

        let c00 = lerp3(c000, c100, fr);
        let c10 = lerp3(c010, c110, fr);
        let c01 = lerp3(c001, c101, fr);
        let c11 = lerp3(c011, c111, fr);

        let c0 = lerp3(c00, c10, fg);
        let c1 = lerp3(c01, c11, fg);

        let out = lerp3(c0, c1, fb);
        [
            out[0].clamp(0.0, 1.0),
            out[1].clamp(0.0, 1.0),
            out[2].clamp(0.0, 1.0),
        ]
    }
}

/// 2-layer LUT input color-space classifier:
/// Layer 1 checks filename, relative path, and `.cube` TITLE keywords.
/// Layer 2 evaluates neutral gray contrast expansion and desaturated chroma gain when Layer 1 is ambiguous.
pub fn classify_lut_space(
    path: &Path,
    rel_path: &str,
    title: Option<&str>,
    lut: &CubeLut,
) -> LutSpace {
    let fname = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let combined = format!(
        "{} {} {}",
        fname.to_ascii_lowercase(),
        rel_path.to_ascii_lowercase(),
        title.unwrap_or_default().to_ascii_lowercase()
    );

    let log_markers = [
        "slog3",
        "slog2",
        "slog",
        "s-log",
        "s_log",
        "clog3",
        "clog2",
        "clog",
        "c-log",
        "c_log",
        "vlog",
        "v-log",
        "v_log",
        "flog2",
        "flog",
        "f-log",
        "dlog-m",
        "dlog",
        "d-log",
        "logc4",
        "logc3",
        "logc",
        "nlog",
        "n-log",
        "apple-log",
        "applelog",
        "apple log",
        "bmdfilm",
        "bmd",
        "redlog",
        "ipp2",
        "to709",
        "to_709",
        "to-709",
        "log2rec",
        "log2709",
        "log_to_709",
        "log-to-709",
        "lut log",
        "lut-log",
        "lut_log",
    ];
    let rec709_markers = [
        "rec709",
        "rec.709",
        "rec_709",
        "rec-709",
        "lut rec709",
        "lut-rec709",
        "lut_rec709",
        "lut-709",
        "srgb",
        "standard709",
    ];

    let has_log_marker = log_markers.iter().any(|m| combined.contains(m));
    let has_rec_marker = rec709_markers.iter().any(|m| combined.contains(m));

    // A name like "SLog3_to_Rec709.cube" converts FROM Log TO Rec.709, so its input space is Log.
    if has_log_marker {
        return LutSpace::Log;
    }
    if has_rec_marker {
        return LutSpace::Rec709;
    }

    // Check standalone token "709" or "log" bounded by non-alphanumeric separators.
    let tokens: Vec<&str> = combined
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();
    if tokens.contains(&"log") {
        return LutSpace::Log;
    }
    if tokens.contains(&"709") {
        return LutSpace::Rec709;
    }

    classify_lut_space_math(lut)
}

fn classify_lut_space_math(lut: &CubeLut) -> LutSpace {
    let luma = |rgb: [f32; 3]| -> f32 { 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] };

    let l_15 = luma(lut.sample_trilinear([0.15, 0.15, 0.15]));
    let l_35 = luma(lut.sample_trilinear([0.35, 0.35, 0.35]));
    let l_55 = luma(lut.sample_trilinear([0.55, 0.55, 0.55]));
    let l_75 = luma(lut.sample_trilinear([0.75, 0.75, 0.75]));

    let mid_slope = (l_55 - l_35) / 0.20;
    let shadow_drop = 0.15 - l_15;
    let highlight_lift = l_75 - 0.75;

    let probes: [[f32; 3]; 3] = [
        [0.52, 0.44, 0.40],
        [0.42, 0.50, 0.44],
        [0.40, 0.44, 0.52],
    ];
    let chroma = |c: [f32; 3]| -> f32 {
        c[0].max(c[1]).max(c[2]) - c[0].min(c[1]).min(c[2])
    };
    let mut gain_sum = 0.0f32;
    for p in probes {
        let in_c = chroma(p).max(1e-4);
        let out_c = chroma(lut.sample_trilinear(p));
        gain_sum += out_c / in_c;
    }
    let avg_chroma_gain = gain_sum / probes.len() as f32;

    let mut score = 0u8;
    if mid_slope > 1.38 {
        score += 1;
    }
    if shadow_drop > 0.07 {
        score += 1;
    }
    if highlight_lift > 0.08 {
        score += 1;
    }
    if avg_chroma_gain > 1.35 {
        score += 1;
    }

    if score >= 2 && (avg_chroma_gain > 1.25 || shadow_drop > 0.06) {
        LutSpace::Log
    } else {
        LutSpace::Rec709
    }
}

pub fn parse_cube_file(path: &Path) -> CoreResult<CubeLut> {
    let raw = fs::read_to_string(path)
        .map_err(|e| CoreError::InvalidInput(format!("failed to read .cube file: {e}")))?;
    parse_cube_str(&raw)
}

pub fn parse_cube_str(content: &str) -> CoreResult<CubeLut> {
    let text = content.strip_prefix('\u{FEFF}').unwrap_or(content);
    let mut title: Option<String> = None;
    let mut size: Option<usize> = None;
    let mut domain_min = [0.0f32, 0.0, 0.0];
    let mut domain_max = [1.0f32, 1.0, 1.0];
    let mut table: Vec<[f32; 3]> = Vec::new();

    for raw_line in text.lines() {
        let line = raw_line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }

        if let Some(rest) = strip_keyword(line, "TITLE") {
            let clean = rest.trim().trim_matches('"').to_string();
            if !clean.is_empty() {
                title = Some(clean);
            }
            continue;
        }
        if strip_keyword(line, "LUT_1D_SIZE").is_some() {
            return Err(CoreError::InvalidInput(
                "1D LUT (.cube) is not supported; expected LUT_3D_SIZE".to_string(),
            ));
        }
        if let Some(rest) = strip_keyword(line, "LUT_3D_SIZE") {
            let n: usize = rest
                .trim()
                .parse()
                .map_err(|_| CoreError::InvalidInput("invalid LUT_3D_SIZE".to_string()))?;
            if !(2..=MAX_CUBE_SIZE).contains(&n) {
                return Err(CoreError::InvalidInput(format!(
                    "unsupported LUT_3D_SIZE {n} (expected 2..={MAX_CUBE_SIZE})"
                )));
            }
            size = Some(n);
            table.reserve(n * n * n);
            continue;
        }
        if let Some(rest) = strip_keyword(line, "DOMAIN_MIN") {
            domain_min = parse_triplet(rest)?;
            continue;
        }
        if let Some(rest) = strip_keyword(line, "DOMAIN_MAX") {
            domain_max = parse_triplet(rest)?;
            continue;
        }
        if line
            .chars()
            .next()
            .map(|c| c.is_ascii_alphabetic())
            .unwrap_or(false)
        {
            continue;
        }

        let rgb = parse_triplet(line)?;
        table.push(rgb);
    }

    let n = size.ok_or_else(|| CoreError::InvalidInput("missing LUT_3D_SIZE header".to_string()))?;
    let expected = n * n * n;
    if table.len() != expected {
        return Err(CoreError::InvalidInput(format!(
            "LUT table count mismatch: expected {expected}, found {}",
            table.len()
        )));
    }

    Ok(CubeLut {
        title,
        size: n,
        domain_min,
        domain_max,
        table,
    })
}

fn strip_keyword<'a>(line: &'a str, kw: &str) -> Option<&'a str> {
    if line.len() >= kw.len() && line[..kw.len()].eq_ignore_ascii_case(kw) {
        let rest = &line[kw.len()..];
        if rest.is_empty() || rest.starts_with(char::is_whitespace) {
            return Some(rest);
        }
    }
    None
}

fn parse_triplet(s: &str) -> CoreResult<[f32; 3]> {
    let mut parts = s.split_whitespace();
    let parse_one = |tok: Option<&str>| -> CoreResult<f32> {
        let v: f32 = tok
            .ok_or_else(|| CoreError::InvalidInput(format!("incomplete RGB triplet: {s}")))?
            .parse()
            .map_err(|_| CoreError::InvalidInput(format!("invalid float in triplet: {s}")))?;
        if !v.is_finite() {
            return Err(CoreError::InvalidInput(format!(
                "non-finite float in triplet: {s}"
            )));
        }
        Ok(v)
    };
    Ok([
        parse_one(parts.next())?,
        parse_one(parts.next())?,
        parse_one(parts.next())?,
    ])
}

pub fn build_sample_from_path(custom_path: &str) -> CoreResult<LutSampleCache> {
    let trimmed = custom_path.trim();
    if trimmed.is_empty() || !Path::new(trimmed).is_file() {
        return Err(CoreError::NotFound(format!("sample photo not found: {trimmed}")));
    }
    let bytes = fs::read(trimmed)?;
    build_sample_from_bytes(&bytes)
}

pub fn build_sample_from_bytes(bytes: &[u8]) -> CoreResult<LutSampleCache> {
    let sample_hash = blake3::hash(bytes).to_hex().to_string();
    let base_img = image::load_from_memory(bytes)
        .map_err(|e| CoreError::Image(format!("failed to decode sample image: {e}")))?;
    let preview_img = resize_to_rgb(&base_img, LUT_PREVIEW_MAX_DIM);
    let thumb_img = resize_to_rgb(&base_img, LUT_THUMB_MAX_DIM);
    let preview_jpeg = encode_jpeg_rgb(&preview_img, 88)?;

    Ok(LutSampleCache {
        sample_hash,
        thumb_360: Arc::new(DecodedRgb {
            width: thumb_img.width(),
            height: thumb_img.height(),
            data: thumb_img.into_raw(),
        }),
        preview_720: Arc::new(DecodedRgb {
            width: preview_img.width(),
            height: preview_img.height(),
            data: preview_img.into_raw(),
        }),
        preview_jpeg: Arc::new(preview_jpeg),
    })
}

/// Loads either a custom sample photo path or the embedded real daylight Rec.709 photograph.
pub fn load_or_build_sample_cache(
    _cache_root: &Path,
    custom_sample_path: Option<&str>,
) -> CoreResult<LutSampleCache> {
    if let Some(custom) = custom_sample_path
        .map(str::trim)
        .filter(|s| !s.is_empty() && Path::new(s).is_file())
    {
        if let Ok(sample) = build_sample_from_path(custom) {
            return Ok(sample);
        }
    }
    build_sample_from_bytes(SAMPLE_DAYLIGHT_REC709)
}

fn resize_to_rgb(img: &DynamicImage, max_dim: u32) -> RgbImage {
    if img.width() > max_dim || img.height() > max_dim {
        img.resize(max_dim, max_dim, FilterType::Triangle).to_rgb8()
    } else {
        img.to_rgb8()
    }
}

pub fn apply_lut_parallel(sample: &DecodedRgb, lut: &CubeLut, intensity: f32) -> RgbImage {
    let k = intensity.clamp(0.0, 1.0);
    let inv_k = 1.0 - k;
    let mut out = vec![0u8; sample.data.len()];

    if k <= 1e-6 {
        out.copy_from_slice(&sample.data);
    } else {
        out.par_chunks_exact_mut(3)
            .zip(sample.data.par_chunks_exact(3))
            .for_each(|(dst, src)| {
                let r = src[0] as f32 * (1.0 / 255.0);
                let g = src[1] as f32 * (1.0 / 255.0);
                let b = src[2] as f32 * (1.0 / 255.0);
                let mapped = lut.sample_trilinear([r, g, b]);
                let nr = r * inv_k + mapped[0] * k;
                let ng = g * inv_k + mapped[1] * k;
                let nb = b * inv_k + mapped[2] * k;
                dst[0] = (nr * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                dst[1] = (ng * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                dst[2] = (nb * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
            });
    }

    RgbImage::from_raw(sample.width, sample.height, out).expect("valid rgb buffer dimensions")
}

pub fn render_lut_preview_jpeg(
    lut: &CubeLut,
    sample: &DecodedRgb,
    intensity: f32,
) -> CoreResult<Vec<u8>> {
    let graded = apply_lut_parallel(sample, lut, intensity);
    encode_jpeg_rgb(&graded, 88)
}

pub fn generate_lut_thumbnail(
    lut_path: &Path,
    normalized_path: &str,
    rel_path: &str,
    size_bytes: i64,
    mtime_ms: i64,
    forced_space: Option<LutSpace>,
    cache: &CacheStore,
    bank: &LutSampleBank,
) -> CoreResult<LutThumbResult> {
    let lut = parse_cube_file(lut_path)?;
    let lut_space =
        forced_space.unwrap_or_else(|| classify_lut_space(lut_path, rel_path, lut.title.as_deref(), &lut));
    let sample = bank.resolve(lut_space, None);
    let graded = apply_lut_parallel(&sample.thumb_360, &lut, 1.0);
    let dyn_img = DynamicImage::ImageRgb8(graded);
    let colors = extract_dominant_colors(&dyn_img, 5);
    let dominant_hex = colors.first().map(|c| c.hex.clone());
    let webp = encode_webp(&dyn_img)?;
    let key_hash = format!("{}:{}", lut_space.as_str(), sample.sample_hash);
    let thumb_key =
        CacheStore::compute_lut_key(normalized_path, size_bytes, mtime_ms, &key_hash);
    cache.write_thumb_atomic(&thumb_key, &webp)?;

    Ok(LutThumbResult {
        thumb_key,
        lut_size: lut.size as i64,
        lut_space,
        dominant_hex,
        colors,
    })
}

pub(crate) fn encode_jpeg_rgb(img: &RgbImage, quality: u8) -> CoreResult<Vec<u8>> {
    let mut out = Vec::with_capacity(64 * 1024);
    let mut encoder = JpegEncoder::new_with_quality(&mut out, quality);
    encoder
        .encode(
            img.as_raw(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|e| CoreError::Image(format!("JPEG encode failed: {e}")))?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;
    use tempfile::TempDir;

    fn build_synthetic_cube(size: usize, mode: &str) -> String {
        let mut s = format!(
            "# AssetDeck test LUT\nTITLE \"Studio Test\"\nDOMAIN_MIN 0.0 0.0 0.0\nDOMAIN_MAX 1.0 1.0 1.0\nLUT_3D_SIZE {size}\n"
        );
        let denom = (size - 1) as f32;
        for b in 0..size {
            for g in 0..size {
                for r in 0..size {
                    let rf = r as f32 / denom;
                    let gf = g as f32 / denom;
                    let bf = b as f32 / denom;
                    let (ro, go, bo) = match mode {
                        "warm" => ((rf * 1.15).min(1.0), gf, bf * 0.82),
                        "slog_to_709" => {
                            let s_curve = |v: f32| -> f32 {
                                let x = ((v - 0.12) / 0.72).clamp(0.0, 1.0);
                                x * x * (3.0 - 2.0 * x)
                            };
                            let lr = s_curve(rf);
                            let lg = s_curve(gf);
                            let lb = s_curve(bf);
                            let avg = (lr + lg + lb) / 3.0;
                            let sat = 1.65;
                            (
                                (avg + (lr - avg) * sat).clamp(0.0, 1.0),
                                (avg + (lg - avg) * sat).clamp(0.0, 1.0),
                                (avg + (lb - avg) * sat).clamp(0.0, 1.0),
                            )
                        }
                        _ => (rf, gf, bf),
                    };
                    s.push_str(&format!("{ro:.6} {go:.6} {bo:.6}\n"));
                }
            }
        }
        s
    }

    #[test]
    fn embedded_real_photos_load_for_all_four_presets() {
        let bank = LutSampleBank::build(&AppSettings::default()).unwrap();
        assert_eq!(bank.daylight_rec709.preview_720.width, 720);
        assert_eq!(bank.daylight_log.preview_720.width, 720);
        assert_eq!(bank.dusk_rec709.preview_720.width, 720);
        assert_eq!(bank.dusk_log.preview_720.width, 720);
        assert_ne!(
            bank.daylight_rec709.sample_hash,
            bank.daylight_log.sample_hash
        );
        assert_ne!(bank.dusk_rec709.sample_hash, bank.dusk_log.sample_hash);
    }

    #[test]
    fn two_layer_lut_classifier_handles_keywords_and_ambiguous_curve_math() {
        let identity = parse_cube_str(&build_synthetic_cube(9, "identity")).unwrap();
        let slog_math = parse_cube_str(&build_synthetic_cube(17, "slog_to_709")).unwrap();

        assert_eq!(
            classify_lut_space(Path::new("Sony_SLog3_Cine.cube"), "LUTs/Sony_SLog3_Cine.cube", None, &identity),
            LutSpace::Log
        );
        assert_eq!(
            classify_lut_space(Path::new("Kodak_Rec709.cube"), "LUTs/Kodak_Rec709.cube", None, &slog_math),
            LutSpace::Rec709
        );
        assert_eq!(
            classify_lut_space(Path::new("SLog3_to_Rec709.cube"), "SLog3_to_Rec709.cube", None, &identity),
            LutSpace::Log
        );
        // Ambiguous filename falls back to Layer 2 mathematical curve + chroma gain check.
        assert_eq!(
            classify_lut_space(Path::new("Mystery_01.cube"), "Pack/Mystery_01.cube", None, &slog_math),
            LutSpace::Log
        );
        assert_eq!(
            classify_lut_space(Path::new("Mystery_02.cube"), "Pack/Mystery_02.cube", None, &identity),
            LutSpace::Rec709
        );
    }

    #[test]
    fn parses_valid_cube_and_rejects_1d_and_truncated_files() {
        let cube = parse_cube_str(&build_synthetic_cube(17, "identity")).unwrap();
        assert_eq!(cube.title.as_deref(), Some("Studio Test"));
        assert_eq!(cube.size, 17);
        let mid = cube.sample_trilinear([0.37, 0.52, 0.81]);
        assert!((mid[0] - 0.37).abs() < 1e-4);
        assert!((mid[1] - 0.52).abs() < 1e-4);
        assert!((mid[2] - 0.81).abs() < 1e-4);

        assert!(parse_cube_str("LUT_1D_SIZE 32\n0 0 0\n").is_err());
        assert!(parse_cube_str("LUT_3D_SIZE 17\n0.0 0.0 0.0\n").is_err());
        assert!(parse_cube_str("LUT_3D_SIZE 9999\n").is_err());
    }

    #[test]
    fn lut_720px_preview_and_thumbnail_render_fast_and_respect_intensity() {
        let dir = TempDir::new().unwrap();
        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let bank = LutSampleBank::build(&AppSettings::default()).unwrap();

        let lut_path = dir.path().join("cine_33.cube");
        let cube_text = build_synthetic_cube(33, "warm");
        fs::write(&lut_path, &cube_text).unwrap();

        let lut = parse_cube_file(&lut_path).unwrap();
        let sample = bank.resolve(LutSpace::Rec709, None);

        let _ = render_lut_preview_jpeg(&lut, &sample.preview_720, 1.0).unwrap();
        let t0 = Instant::now();
        let jpeg_full = render_lut_preview_jpeg(&lut, &sample.preview_720, 1.0).unwrap();
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        println!(
            "LUT 33^3 720px preview render on real photo: {elapsed_ms:.2} ms ({} bytes)",
            jpeg_full.len()
        );
        #[cfg(not(debug_assertions))]
        assert!(
            elapsed_ms < 25.0,
            "expected release LUT 720px render < 25ms, got {elapsed_ms:.2}ms"
        );
        assert_eq!(&jpeg_full[0..2], &[0xFF, 0xD8]);

        let jpeg_zero = render_lut_preview_jpeg(&lut, &sample.preview_720, 0.0).unwrap();
        assert_ne!(jpeg_full, jpeg_zero);

        let thumb = generate_lut_thumbnail(
            &lut_path,
            r"D:\LUT\cine_33.cube",
            "LUT Rec709/cine_33.cube",
            cube_text.len() as i64,
            1000,
            None,
            &cache,
            &bank,
        )
        .unwrap();
        assert_eq!(thumb.lut_size, 33);
        assert_eq!(thumb.lut_space, LutSpace::Rec709);
        assert!(cache.thumb_path(&thumb.thumb_key).unwrap().is_file());
    }
}
