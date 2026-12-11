use crate::models::AssetColor;
use crate::{CoreError, CoreResult};
use image::{imageops::FilterType, DynamicImage};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LabColor {
    pub l: f64,
    pub a: f64,
    pub b: f64,
}

pub fn parse_hex_rgb(hex: &str) -> CoreResult<(u8, u8, u8)> {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() != 6 {
        return Err(CoreError::InvalidInput(format!("invalid hex color: {hex}")));
    }
    let r = u8::from_str_radix(&clean[0..2], 16)
        .map_err(|_| CoreError::InvalidInput(format!("invalid hex color: {hex}")))?;
    let g = u8::from_str_radix(&clean[2..4], 16)
        .map_err(|_| CoreError::InvalidInput(format!("invalid hex color: {hex}")))?;
    let b = u8::from_str_radix(&clean[4..6], 16)
        .map_err(|_| CoreError::InvalidInput(format!("invalid hex color: {hex}")))?;
    Ok((r, g, b))
}

pub fn rgb_to_hex(r: u8, g: u8, b: u8) -> String {
    format!("#{r:02X}{g:02X}{b:02X}")
}

/// Converts sRGB (0..255) to CIE Lab (D65 reference white: L in 0..100, a/b approx -128..127).
pub fn rgb_to_lab(r: u8, g: u8, b: u8) -> LabColor {
    let sr = linearize_srgb(r as f64 / 255.0);
    let sg = linearize_srgb(g as f64 / 255.0);
    let sb = linearize_srgb(b as f64 / 255.0);

    let x = sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375;
    let y = sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750;
    let z = sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041;

    let fx = lab_f(x / 0.95047);
    let fy = lab_f(y / 1.00000);
    let fz = lab_f(z / 1.08883);

    LabColor {
        l: (116.0 * fy - 16.0).clamp(0.0, 100.0),
        a: 500.0 * (fx - fy),
        b: 200.0 * (fy - fz),
    }
}

pub fn hex_to_lab(hex: &str) -> CoreResult<LabColor> {
    let (r, g, b) = parse_hex_rgb(hex)?;
    Ok(rgb_to_lab(r, g, b))
}

pub fn cie76_distance(c1: LabColor, c2: LabColor) -> f64 {
    let dl = c1.l - c2.l;
    let da = c1.a - c2.a;
    let db = c1.b - c2.b;
    (dl * dl + da * da + db * db).sqrt()
}

fn linearize_srgb(c: f64) -> f64 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

fn lab_f(t: f64) -> f64 {
    const DELTA_CUBED: f64 = 216.0 / 24389.0; // (6/29)^3
    const KAPPA_FACTOR: f64 = 841.0 / 108.0; // (1/3)*(29/6)^2
    if t > DELTA_CUBED {
        t.cbrt()
    } else {
        KAPPA_FACTOR * t + 4.0 / 29.0
    }
}

/// Extracts up to `max_colors` (up to 5) dominant colors using median-cut on a 64x64 sample.
pub fn extract_dominant_colors(img: &DynamicImage, max_colors: usize) -> Vec<AssetColor> {
    let target_count = max_colors.clamp(1, 5);
    let sample = img.resize(64, 64, FilterType::Triangle).to_rgba8();

    let mut pixels: Vec<[u8; 3]> = sample
        .pixels()
        .filter(|p| p[3] >= 128)
        .map(|p| [p[0], p[1], p[2]])
        .collect();

    if pixels.is_empty() {
        return Vec::new();
    }

    let total_pixels = pixels.len() as f64;
    let mut buckets: Vec<Vec<[u8; 3]>> = vec![pixels.split_off(0)];

    while buckets.len() < target_count {
        let best_idx = buckets
            .iter()
            .enumerate()
            .filter(|(_, b)| b.len() > 1)
            .max_by_key(|(_, b)| channel_range(b).1)
            .map(|(idx, _)| idx);

        let Some(idx) = best_idx else {
            break;
        };

        let mut bucket = buckets.swap_remove(idx);
        let (channel, span) = channel_range(&bucket);
        if span == 0 {
            buckets.push(bucket);
            break;
        }
        bucket.sort_unstable_by_key(|rgb| rgb[channel]);
        let mid = bucket.len() / 2;
        let right = bucket.split_off(mid);
        buckets.push(bucket);
        buckets.push(right);
    }

    let mut merged: Vec<(usize, u64, u64, u64)> = Vec::new();
    for b in buckets.into_iter().filter(|b| !b.is_empty()) {
        let count = b.len();
        let (mut sr, mut sg, mut sb) = (0u64, 0u64, 0u64);
        for p in &b {
            sr += p[0] as u64;
            sg += p[1] as u64;
            sb += p[2] as u64;
        }
        let c = count as u64;
        let avg = [(sr / c) as u8, (sg / c) as u8, (sb / c) as u8];
        let lab = rgb_to_lab(avg[0], avg[1], avg[2]);

        let mut merged_into = false;
        for entry in &mut merged {
            let ec = entry.0 as u64;
            let elab = rgb_to_lab((entry.1 / ec) as u8, (entry.2 / ec) as u8, (entry.3 / ec) as u8);
            if cie76_distance(lab, elab) < 4.0 {
                entry.0 += count;
                entry.1 += sr;
                entry.2 += sg;
                entry.3 += sb;
                merged_into = true;
                break;
            }
        }
        if !merged_into {
            merged.push((count, sr, sg, sb));
        }
    }

    let mut results: Vec<(usize, [u8; 3])> = merged
        .into_iter()
        .map(|(count, sr, sg, sb)| {
            let c = count as u64;
            (count, [(sr / c) as u8, (sg / c) as u8, (sb / c) as u8])
        })
        .collect();

    results.sort_by(|a, b| b.0.cmp(&a.0));

    results
        .into_iter()
        .take(target_count)
        .enumerate()
        .map(|(rank, (count, rgb))| {
            let lab = rgb_to_lab(rgb[0], rgb[1], rgb[2]);
            AssetColor {
                rank: rank as u8,
                hex: rgb_to_hex(rgb[0], rgb[1], rgb[2]),
                lab_l: lab.l,
                lab_a: lab.a,
                lab_b: lab.b,
                ratio: count as f64 / total_pixels,
            }
        })
        .collect()
}

fn channel_range(pixels: &[[u8; 3]]) -> (usize, u8) {
    let (mut min_r, mut max_r) = (255u8, 0u8);
    let (mut min_g, mut max_g) = (255u8, 0u8);
    let (mut min_b, mut max_b) = (255u8, 0u8);
    for p in pixels {
        min_r = min_r.min(p[0]);
        max_r = max_r.max(p[0]);
        min_g = min_g.min(p[1]);
        max_g = max_g.max(p[1]);
        min_b = min_b.min(p[2]);
        max_b = max_b.max(p[2]);
    }
    let dr = max_r - min_r;
    let dg = max_g - min_g;
    let db = max_b - min_b;
    if dr >= dg && dr >= db {
        (0, dr)
    } else if dg >= db {
        (1, dg)
    } else {
        (2, db)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::RgbaImage;

    #[test]
    fn rgb_to_lab_matches_reference_anchors() {
        let white = rgb_to_lab(255, 255, 255);
        assert!((white.l - 100.0).abs() < 0.05);
        assert!(white.a.abs() < 0.05);
        assert!(white.b.abs() < 0.05);

        let black = rgb_to_lab(0, 0, 0);
        assert!(black.l.abs() < 0.05);

        let slate = hex_to_lab("#405881").unwrap();
        let near_slate = hex_to_lab("#455E88").unwrap();
        let red = hex_to_lab("#C81E2B").unwrap();
        assert!(cie76_distance(slate, near_slate) < 8.0);
        assert!(cie76_distance(slate, red) > 50.0);
    }

    #[test]
    fn median_cut_extracts_dominant_colors_sorted_by_ratio() {
        let mut img = RgbaImage::new(64, 64);
        for (x, _y, px) in img.enumerate_pixels_mut() {
            if x < 48 {
                *px = image::Rgba([64, 88, 129, 255]);
            } else {
                *px = image::Rgba([15, 118, 110, 255]);
            }
        }
        let colors = extract_dominant_colors(&DynamicImage::ImageRgba8(img), 5);
        assert!(!colors.is_empty());
        assert_eq!(colors[0].hex, "#405881");
        assert!(colors[0].ratio > 0.70);
    }
}
