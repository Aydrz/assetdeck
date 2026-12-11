use crate::cache::CacheStore;
use crate::color::extract_dominant_colors;
use crate::models::{AssetColor, AssetKind};
use crate::{CoreError, CoreResult};
use image::{imageops::FilterType, DynamicImage, ImageFormat, ImageReader, RgbaImage};
use std::fs;
use std::io::Cursor;
use std::path::Path;

pub const DEFAULT_THUMB_MAX_DIM: u32 = 480;
pub const MAX_SVG_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct ThumbnailResult {
    pub thumb_key: String,
    pub width: i64,
    pub height: i64,
    pub has_alpha: bool,
    pub dominant_hex: Option<String>,
    pub colors: Vec<AssetColor>,
}

pub fn generate_thumbnail_for_asset(
    path: &Path,
    kind: AssetKind,
    cache: &CacheStore,
    thumb_key: &str,
    max_dim: u32,
) -> CoreResult<ThumbnailResult> {
    let (decoded_raw, orig_w, orig_h) = match kind {
        AssetKind::Image => {
            let img = decode_image_resilient(path)?;
            let (w, h) = (img.width() as i64, img.height() as i64);
            (img, w, h)
        }
        AssetKind::Vector => render_svg_offline(path, max_dim)?,
        _ => {
            return Err(CoreError::InvalidInput(format!(
                "thumbnailer does not handle kind {:?}",
                kind
            )))
        }
    };

    let has_alpha = detect_transparency(&decoded_raw);
    let normalized = normalize_to_srgb8(decoded_raw);
    let colors = extract_dominant_colors(&normalized, 5);
    let dominant_hex = colors.first().map(|c| c.hex.clone());

    let resized = if normalized.width() > max_dim || normalized.height() > max_dim {
        normalized.resize(max_dim, max_dim, FilterType::Lanczos3)
    } else {
        normalized
    };

    let webp_bytes = encode_webp(&resized)?;
    cache.write_thumb_atomic(thumb_key, &webp_bytes)?;

    Ok(ThumbnailResult {
        thumb_key: thumb_key.to_string(),
        width: orig_w,
        height: orig_h,
        has_alpha,
        dominant_hex,
        colors,
    })
}

/// Decodes raster images with format guessing fallback so misnamed files, 16-bit PNG/TIFF,
/// CMYK JPEGs, and `.ico` icons decode without failing on extension mismatches.
fn decode_image_resilient(path: &Path) -> CoreResult<DynamicImage> {
    match ImageReader::open(path)
        .map_err(|e| CoreError::Image(format!("failed to open image: {e}")))?
        .with_guessed_format()
        .map_err(|e| CoreError::Image(format!("failed to sniff image format: {e}")))?
        .decode()
    {
        Ok(img) => Ok(img),
        Err(first_err) => image::open(path)
            .map_err(|_| CoreError::Image(format!("failed to decode image: {first_err}"))),
    }
}

fn normalize_to_srgb8(img: DynamicImage) -> DynamicImage {
    match img {
        DynamicImage::ImageRgb8(_) | DynamicImage::ImageRgba8(_) => img,
        DynamicImage::ImageLuma8(_) | DynamicImage::ImageLuma16(_) => {
            DynamicImage::ImageRgb8(img.to_rgb8())
        }
        DynamicImage::ImageRgb16(_) | DynamicImage::ImageRgb32F(_) => {
            DynamicImage::ImageRgb8(img.to_rgb8())
        }
        _ => DynamicImage::ImageRgba8(img.to_rgba8()),
    }
}

fn detect_transparency(img: &DynamicImage) -> bool {
    if !img.color().has_alpha() {
        return false;
    }
    let rgba = img.to_rgba8();
    let step = ((rgba.width() as usize * rgba.height() as usize) / 4096).max(1);
    rgba.pixels().step_by(step).any(|p| p[3] < 250)
}

/// Offline-safe SVG rasterization via resvg + tiny-skia (no external resources, no script execution).
pub fn render_svg_offline(path: &Path, max_dim: u32) -> CoreResult<(DynamicImage, i64, i64)> {
    let meta = fs::metadata(path)?;
    if meta.len() > MAX_SVG_BYTES {
        return Err(CoreError::Image(format!(
            "SVG exceeds safety limit of {} bytes",
            MAX_SVG_BYTES
        )));
    }
    let bytes = fs::read(path)?;
    render_svg_bytes_offline(&bytes, max_dim)
}

pub fn render_svg_bytes_offline(
    svg_bytes: &[u8],
    max_dim: u32,
) -> CoreResult<(DynamicImage, i64, i64)> {
    let mut opt = resvg::usvg::Options::default();
    opt.resources_dir = None;

    let tree = resvg::usvg::Tree::from_data(svg_bytes, &opt)
        .map_err(|e| CoreError::Image(format!("invalid SVG: {e}")))?;
    let size = tree.size();
    let orig_w = size.width().max(1.0);
    let orig_h = size.height().max(1.0);

    let scale = max_dim as f32 / orig_w.max(orig_h);
    let target_w = ((orig_w * scale).round() as u32).clamp(1, max_dim);
    let target_h = ((orig_h * scale).round() as u32).clamp(1, max_dim);

    let mut pixmap = resvg::tiny_skia::Pixmap::new(target_w, target_h)
        .ok_or_else(|| CoreError::Image("failed to allocate SVG pixmap".to_string()))?;

    let transform = resvg::tiny_skia::Transform::from_scale(
        target_w as f32 / orig_w,
        target_h as f32 / orig_h,
    );
    resvg::render(&tree, transform, &mut pixmap.as_mut());

    let mut rgba = Vec::with_capacity((target_w * target_h * 4) as usize);
    for px in pixmap.pixels() {
        let c = px.demultiply();
        rgba.push(c.red());
        rgba.push(c.green());
        rgba.push(c.blue());
        rgba.push(c.alpha());
    }

    let img = RgbaImage::from_raw(target_w, target_h, rgba)
        .ok_or_else(|| CoreError::Image("failed to build RGBA image from SVG".to_string()))?;

    Ok((
        DynamicImage::ImageRgba8(img),
        orig_w.round() as i64,
        orig_h.round() as i64,
    ))
}

pub fn encode_webp(img: &DynamicImage) -> CoreResult<Vec<u8>> {
    let rgba = DynamicImage::ImageRgba8(img.to_rgba8());
    let mut buf = Cursor::new(Vec::new());
    rgba.write_to(&mut buf, ImageFormat::WebP)
        .map_err(|e| CoreError::Image(format!("WebP encode failed: {e}")))?;
    Ok(buf.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};
    use tempfile::TempDir;

    #[test]
    fn generates_webp_thumbnail_for_png_16bit_png_and_ico() {
        let dir = TempDir::new().unwrap();
        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let png_path = dir.path().join("sample.png");

        let mut img = RgbaImage::new(800, 400);
        for px in img.pixels_mut() {
            *px = image::Rgba([64, 88, 129, 255]);
        }
        img.save(&png_path).unwrap();

        let key = CacheStore::compute_key("sample.png", 100, 1);
        let res = generate_thumbnail_for_asset(
            &png_path,
            AssetKind::Image,
            &cache,
            &key,
            DEFAULT_THUMB_MAX_DIM,
        )
        .unwrap();

        assert_eq!(res.width, 800);
        assert_eq!(res.height, 400);
        assert!(!res.has_alpha);
        assert_eq!(res.dominant_hex.as_deref(), Some("#405881"));
        let thumb_file = cache.thumb_path(&key).unwrap();
        let thumb_bytes = fs::read(&thumb_file).unwrap();
        assert_eq!(&thumb_bytes[0..4], b"RIFF");
        assert_eq!(&thumb_bytes[8..12], b"WEBP");

        // 16-bit RGB PNG converts cleanly to 8-bit WebP.
        let png16_path = dir.path().join("hdr16.png");
        let img16: ImageBuffer<Rgb<u16>, Vec<u16>> =
            ImageBuffer::from_pixel(128, 128, Rgb([40_000, 30_000, 20_000]));
        img16.save(&png16_path).unwrap();
        let key16 = CacheStore::compute_key("hdr16.png", 100, 1);
        let res16 = generate_thumbnail_for_asset(
            &png16_path,
            AssetKind::Image,
            &cache,
            &key16,
            DEFAULT_THUMB_MAX_DIM,
        )
        .unwrap();
        assert_eq!(res16.width, 128);
        assert!(cache.thumb_path(&key16).unwrap().is_file());

        // ICO icon decodes cleanly with transparency flag.
        let ico_path = dir.path().join("app.ico");
        let mut icon = RgbaImage::from_pixel(32, 32, image::Rgba([15, 118, 110, 255]));
        icon.put_pixel(0, 0, image::Rgba([0, 0, 0, 0]));
        icon.save_with_format(&ico_path, ImageFormat::Ico).unwrap();
        let key_ico = CacheStore::compute_key("app.ico", 100, 1);
        let res_ico = generate_thumbnail_for_asset(
            &ico_path,
            AssetKind::Image,
            &cache,
            &key_ico,
            DEFAULT_THUMB_MAX_DIM,
        )
        .unwrap();
        assert_eq!(res_ico.width, 32);
        assert!(res_ico.has_alpha);
    }

    #[test]
    fn rasterizes_svg_offline_to_webp_and_rejects_broken_svg_safely() {
        let dir = TempDir::new().unwrap();
        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let svg_path = dir.path().join("badge.svg");
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><script>alert(1)</script><rect width="256" height="256" fill="#0F766E"/></svg>"##;
        fs::write(&svg_path, svg).unwrap();

        let key = CacheStore::compute_key("badge.svg", svg.len() as i64, 1);
        let res = generate_thumbnail_for_asset(
            &svg_path,
            AssetKind::Vector,
            &cache,
            &key,
            DEFAULT_THUMB_MAX_DIM,
        )
        .unwrap();
        assert_eq!(res.width, 256);
        assert_eq!(res.height, 256);
        assert_eq!(res.dominant_hex.as_deref(), Some("#0F766E"));
        assert!(cache.thumb_path(&key).unwrap().is_file());

        let broken = render_svg_bytes_offline(b"<svg><broken", DEFAULT_THUMB_MAX_DIM);
        assert!(broken.is_err());
    }
}
