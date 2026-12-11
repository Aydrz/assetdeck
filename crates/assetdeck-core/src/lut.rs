use crate::cache::{write_bytes_atomic, CacheStore};
use crate::color::extract_dominant_colors;
use crate::models::AssetColor;
use crate::thumb::encode_webp;
use crate::{CoreError, CoreResult};
use image::codecs::jpeg::JpegEncoder;
use image::{imageops::FilterType, DynamicImage, Rgb, RgbImage};
use rayon::prelude::*;
use std::fs;
use std::io::Cursor;
use std::path::Path;
use std::sync::Arc;

pub const LUT_THUMB_MAX_DIM: u32 = 360;
pub const LUT_PREVIEW_MAX_DIM: u32 = 720;
const MAX_CUBE_SIZE: usize = 65;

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
pub struct LutThumbResult {
    pub thumb_key: String,
    pub lut_size: i64,
    pub dominant_hex: Option<String>,
    pub colors: Vec<AssetColor>,
}

impl CubeLut {
    /// Trilinear 3D lookup with domain normalization and output clamping.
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
            // Ignore unknown metadata headers cleanly (e.g. LUT_3D_INPUT_RANGE).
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

/// Generates an offline calibration sample with dusk sky, foliage, studio patches, and grey ramp.
pub fn generate_default_calibration_sample(width: u32, height: u32) -> RgbImage {
    let mut img = RgbImage::new(width, height);
    let wf = width.max(1) as f32;
    let hf = height.max(1) as f32;

    let swatches: [[u8; 3]; 6] = [
        [214, 165, 134],
        [135, 91, 68],
        [78, 128, 86],
        [64, 88, 129],
        [212, 134, 62],
        [192, 64, 64],
    ];

    for (x, y, px) in img.enumerate_pixels_mut() {
        let u = x as f32 / wf;
        let v = y as f32 / hf;

        let (mut r, mut g, mut b) = if v < 0.58 {
            let t = v / 0.58;
            let sun_dx = u - 0.72;
            let sun_dy = v - 0.30;
            let sun = (-(sun_dx * sun_dx * 12.0 + sun_dy * sun_dy * 18.0)).exp();
            let sky_r = 26.0 + 178.0 * t + 95.0 * sun;
            let sky_g = 48.0 + 132.0 * t + 65.0 * sun;
            let sky_b = 98.0 + 78.0 * (1.0 - t * 0.45) + 25.0 * sun;
            (sky_r, sky_g, sky_b)
        } else {
            let t = (v - 0.58) / 0.42;
            let gr_r = 44.0 + 36.0 * u * (1.0 - t * 0.4);
            let gr_g = 76.0 + 48.0 * (1.0 - t * 0.55) + 18.0 * (u * 6.0).sin().abs();
            let gr_b = 52.0 + 28.0 * (1.0 - t * 0.3);
            (gr_r, gr_g, gr_b)
        };

        if v >= 0.74 && v <= 0.88 && u >= 0.06 && u <= 0.94 {
            let local_u = (u - 0.06) / 0.88;
            let idx = ((local_u * 6.0).floor() as usize).min(5);
            let cell_u = (local_u * 6.0).fract();
            if cell_u > 0.06 && cell_u < 0.94 {
                let sw = swatches[idx];
                r = sw[0] as f32;
                g = sw[1] as f32;
                b = sw[2] as f32;
            }
        }

        if v >= 0.91 && v <= 0.96 && u >= 0.06 && u <= 0.94 {
            let lum = (0.05 + 0.90 * ((u - 0.06) / 0.88)) * 255.0;
            r = lum;
            g = lum;
            b = lum;
        }

        *px = Rgb([
            r.clamp(0.0, 255.0) as u8,
            g.clamp(0.0, 255.0) as u8,
            b.clamp(0.0, 255.0) as u8,
        ]);
    }

    img
}

/// Loads either the user's custom sample photo or the cached synthetic calibration sample,
/// returning pre-scaled 360px/720px RGB buffers and 720px JPEG for instant LUT rendering.
pub fn load_or_build_sample_cache(
    cache_root: &Path,
    custom_sample_path: Option<&str>,
) -> CoreResult<LutSampleCache> {
    let (base_img, sample_hash) = if let Some(custom) = custom_sample_path
        .map(str::trim)
        .filter(|s| !s.is_empty() && Path::new(s).is_file())
    {
        match fs::read(custom).and_then(|bytes| {
            let hash = blake3::hash(&bytes).to_hex().to_string();
            image::load_from_memory(&bytes)
                .map(|img| (img, hash))
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
        }) {
            Ok(pair) => pair,
            Err(_) => load_default_sample_image(cache_root)?,
        }
    } else {
        load_default_sample_image(cache_root)?
    };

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

fn load_default_sample_image(cache_root: &Path) -> CoreResult<(DynamicImage, String)> {
    let default_path = cache_root.join("default_lut_sample.png");
    if default_path.is_file() {
        if let Ok(bytes) = fs::read(&default_path) {
            if let Ok(img) = image::load_from_memory(&bytes) {
                let hash = blake3::hash(&bytes).to_hex().to_string();
                return Ok((img, hash));
            }
        }
    }
    let generated = generate_default_calibration_sample(720, 480);
    let dyn_img = DynamicImage::ImageRgb8(generated);
    let mut png_bytes = Cursor::new(Vec::new());
    dyn_img
        .write_to(&mut png_bytes, image::ImageFormat::Png)
        .map_err(|e| CoreError::Image(format!("failed to encode default LUT sample: {e}")))?;
    let bytes = png_bytes.into_inner();
    let hash = blake3::hash(&bytes).to_hex().to_string();
    let _ = write_bytes_atomic(&default_path, &bytes);
    Ok((dyn_img, hash))
}

fn resize_to_rgb(img: &DynamicImage, max_dim: u32) -> RgbImage {
    if img.width() > max_dim || img.height() > max_dim {
        img.resize(max_dim, max_dim, FilterType::Triangle).to_rgb8()
    } else {
        img.to_rgb8()
    }
}

/// Applies 3D LUT trilinear interpolation in parallel across CPU cores via `rayon`.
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
    size_bytes: i64,
    mtime_ms: i64,
    cache: &CacheStore,
    sample: &LutSampleCache,
) -> CoreResult<LutThumbResult> {
    let lut = parse_cube_file(lut_path)?;
    let graded = apply_lut_parallel(&sample.thumb_360, &lut, 1.0);
    let dyn_img = DynamicImage::ImageRgb8(graded);
    let colors = extract_dominant_colors(&dyn_img, 5);
    let dominant_hex = colors.first().map(|c| c.hex.clone());
    let webp = encode_webp(&dyn_img)?;
    let thumb_key =
        CacheStore::compute_lut_key(normalized_path, size_bytes, mtime_ms, &sample.sample_hash);
    cache.write_thumb_atomic(&thumb_key, &webp)?;

    Ok(LutThumbResult {
        thumb_key,
        lut_size: lut.size as i64,
        dominant_hex,
        colors,
    })
}

fn encode_jpeg_rgb(img: &RgbImage, quality: u8) -> CoreResult<Vec<u8>> {
    let mut out = Vec::with_capacity(64 * 1024);
    let mut encoder = JpegEncoder::new_with_quality(&mut out, quality);
    encoder
        .encode(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgb8)
        .map_err(|e| CoreError::Image(format!("JPEG encode failed: {e}")))?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;
    use tempfile::TempDir;

    fn build_synthetic_cube(size: usize, warm_boost: bool) -> String {
        let mut s = format!("# AssetDeck test LUT\nTITLE \"Warm Studio\"\nDOMAIN_MIN 0.0 0.0 0.0\nDOMAIN_MAX 1.0 1.0 1.0\nLUT_3D_SIZE {size}\n");
        let denom = (size - 1) as f32;
        for b in 0..size {
            for g in 0..size {
                for r in 0..size {
                    let rf = r as f32 / denom;
                    let gf = g as f32 / denom;
                    let bf = b as f32 / denom;
                    let (ro, go, bo) = if warm_boost {
                        ((rf * 1.15).min(1.0), gf, bf * 0.82)
                    } else {
                        (rf, gf, bf)
                    };
                    s.push_str(&format!("{ro:.6} {go:.6} {bo:.6}\n"));
                }
            }
        }
        s
    }

    #[test]
    fn parses_valid_cube_and_rejects_1d_and_truncated_files() {
        let cube = parse_cube_str(&build_synthetic_cube(17, false)).unwrap();
        assert_eq!(cube.title.as_deref(), Some("Warm Studio"));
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
        let sample = load_or_build_sample_cache(cache.root(), None).unwrap();

        let lut_path = dir.path().join("cine_33.cube");
        let cube_text = build_synthetic_cube(33, true);
        fs::write(&lut_path, &cube_text).unwrap();

        let lut = parse_cube_file(&lut_path).unwrap();

        let _ = render_lut_preview_jpeg(&lut, &sample.preview_720, 1.0).unwrap();
        let t0 = Instant::now();
        let jpeg_full = render_lut_preview_jpeg(&lut, &sample.preview_720, 1.0).unwrap();
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        println!(
            "LUT 33^3 720px preview render: {elapsed_ms:.2} ms ({} bytes)",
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
            cube_text.len() as i64,
            1000,
            &cache,
            &sample,
        )
        .unwrap();
        assert_eq!(thumb.lut_size, 33);
        assert!(cache.thumb_path(&thumb.thumb_key).unwrap().is_file());
    }
}
