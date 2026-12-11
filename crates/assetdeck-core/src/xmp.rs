use crate::cache::CacheStore;
use crate::color::extract_dominant_colors;
use crate::lut::{encode_jpeg_rgb, DecodedRgb, LutSampleBank};
use crate::models::{AssetColor, LutSpace};
use crate::thumb::encode_webp;
use crate::{CoreError, CoreResult};
use image::{DynamicImage, RgbImage};
use rayon::prelude::*;
use std::fs;
use std::path::Path;

const HSL_CENTERS_DEG: [f32; 8] = [0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 285.0, 330.0];
const HSL_NAMES: [&str; 8] = [
    "Red", "Orange", "Yellow", "Green", "Aqua", "Blue", "Purple", "Magenta",
];

#[derive(Debug, Clone)]
pub struct XmpPreset {
    pub name: Option<String>,
    pub exposure: f32,
    pub contrast: f32,
    pub highlights: f32,
    pub shadows: f32,
    pub whites: f32,
    pub blacks: f32,
    pub temperature_delta: f32,
    pub tint_delta: f32,
    pub vibrance: f32,
    pub saturation: f32,
    pub hsl_hue: [f32; 8],
    pub hsl_sat: [f32; 8],
    pub hsl_lum: [f32; 8],
    pub split_shadow_hue: f32,
    pub split_shadow_sat: f32,
    pub split_mid_hue: f32,
    pub split_mid_sat: f32,
    pub split_highlight_hue: f32,
    pub split_highlight_sat: f32,
    pub split_balance: f32,
    pub grain_amount: f32,
    pub vignette_amount: f32,
    pub curve_master: [f32; 256],
    pub curve_r: [f32; 256],
    pub curve_g: [f32; 256],
    pub curve_b: [f32; 256],
}

impl Default for XmpPreset {
    fn default() -> Self {
        let mut identity = [0.0f32; 256];
        for (i, slot) in identity.iter_mut().enumerate() {
            *slot = i as f32 / 255.0;
        }
        Self {
            name: None,
            exposure: 0.0,
            contrast: 0.0,
            highlights: 0.0,
            shadows: 0.0,
            whites: 0.0,
            blacks: 0.0,
            temperature_delta: 0.0,
            tint_delta: 0.0,
            vibrance: 0.0,
            saturation: 0.0,
            hsl_hue: [0.0; 8],
            hsl_sat: [0.0; 8],
            hsl_lum: [0.0; 8],
            split_shadow_hue: 0.0,
            split_shadow_sat: 0.0,
            split_mid_hue: 0.0,
            split_mid_sat: 0.0,
            split_highlight_hue: 0.0,
            split_highlight_sat: 0.0,
            split_balance: 0.0,
            grain_amount: 0.0,
            vignette_amount: 0.0,
            curve_master: identity,
            curve_r: identity,
            curve_g: identity,
            curve_b: identity,
        }
    }
}

#[derive(Debug, Clone)]
pub struct XmpThumbResult {
    pub thumb_key: String,
    pub dominant_hex: Option<String>,
    pub colors: Vec<AssetColor>,
}

pub fn parse_xmp_file(path: &Path) -> CoreResult<XmpPreset> {
    let raw = fs::read_to_string(path)
        .map_err(|e| CoreError::InvalidInput(format!("failed to read .xmp file: {e}")))?;
    parse_xmp_str(&raw)
}

pub fn parse_xmp_str(xml: &str) -> CoreResult<XmpPreset> {
    if !xml.contains("crs:") && !xml.contains("xmpmeta") && !xml.contains("RDF") {
        return Err(CoreError::InvalidInput(
            "file is not a valid Lightroom/Camera Raw XMP preset".to_string(),
        ));
    }

    let mut p = XmpPreset::default();
    p.name = extract_name_tag(xml);

    p.exposure = get_crs_f32(xml, "Exposure2012").unwrap_or(0.0).clamp(-5.0, 5.0);
    p.contrast = get_crs_f32(xml, "Contrast2012").unwrap_or(0.0).clamp(-100.0, 100.0);
    p.highlights = get_crs_f32(xml, "Highlights2012").unwrap_or(0.0).clamp(-100.0, 100.0);
    p.shadows = get_crs_f32(xml, "Shadows2012").unwrap_or(0.0).clamp(-100.0, 100.0);
    p.whites = get_crs_f32(xml, "Whites2012").unwrap_or(0.0).clamp(-100.0, 100.0);
    p.blacks = get_crs_f32(xml, "Blacks2012").unwrap_or(0.0).clamp(-100.0, 100.0);

    if let Some(inc_temp) = get_crs_f32(xml, "IncrementalTemperature") {
        p.temperature_delta = (inc_temp / 100.0).clamp(-1.0, 1.0);
    } else if let Some(abs_temp) = get_crs_f32(xml, "Temperature") {
        // Normalize Kelvin around 5500K neutral daylight.
        p.temperature_delta = ((abs_temp - 5500.0) / 3500.0).clamp(-1.0, 1.0);
    }

    if let Some(inc_tint) = get_crs_f32(xml, "IncrementalTint") {
        p.tint_delta = (inc_tint / 100.0).clamp(-1.0, 1.0);
    } else if let Some(abs_tint) = get_crs_f32(xml, "Tint") {
        p.tint_delta = (abs_tint / 100.0).clamp(-1.0, 1.0);
    }

    p.vibrance = get_crs_f32(xml, "Vibrance").unwrap_or(0.0).clamp(-100.0, 100.0);
    p.saturation = get_crs_f32(xml, "Saturation").unwrap_or(0.0).clamp(-100.0, 100.0);

    for (idx, color_name) in HSL_NAMES.iter().enumerate() {
        p.hsl_hue[idx] = get_crs_f32(xml, &format!("HueAdjustment{color_name}"))
            .unwrap_or(0.0)
            .clamp(-100.0, 100.0);
        p.hsl_sat[idx] = get_crs_f32(xml, &format!("SaturationAdjustment{color_name}"))
            .unwrap_or(0.0)
            .clamp(-100.0, 100.0);
        p.hsl_lum[idx] = get_crs_f32(xml, &format!("LuminanceAdjustment{color_name}"))
            .unwrap_or(0.0)
            .clamp(-100.0, 100.0);
    }

    p.split_shadow_hue = get_crs_f32(xml, "ColorGradeShadowHue")
        .or_else(|| get_crs_f32(xml, "SplitToningShadowHue"))
        .unwrap_or(0.0);
    p.split_shadow_sat = get_crs_f32(xml, "ColorGradeShadowSat")
        .or_else(|| get_crs_f32(xml, "SplitToningShadowSaturation"))
        .unwrap_or(0.0)
        .clamp(0.0, 100.0);
    p.split_mid_hue = get_crs_f32(xml, "ColorGradeMidtoneHue").unwrap_or(0.0);
    p.split_mid_sat = get_crs_f32(xml, "ColorGradeMidtoneSat")
        .unwrap_or(0.0)
        .clamp(0.0, 100.0);
    p.split_highlight_hue = get_crs_f32(xml, "ColorGradeHighlightHue")
        .or_else(|| get_crs_f32(xml, "SplitToningHighlightHue"))
        .unwrap_or(0.0);
    p.split_highlight_sat = get_crs_f32(xml, "ColorGradeHighlightSat")
        .or_else(|| get_crs_f32(xml, "SplitToningHighlightSaturation"))
        .unwrap_or(0.0)
        .clamp(0.0, 100.0);
    p.split_balance = get_crs_f32(xml, "SplitToningBalance")
        .unwrap_or(0.0)
        .clamp(-100.0, 100.0);

    p.grain_amount = get_crs_f32(xml, "GrainAmount").unwrap_or(0.0).clamp(0.0, 100.0);
    p.vignette_amount = get_crs_f32(xml, "PostCropVignetteAmount")
        .unwrap_or(0.0)
        .clamp(-100.0, 100.0);

    if let Some(pts) = extract_tone_curve(xml, "ToneCurvePV2012") {
        p.curve_master = build_curve_lut(&pts);
    }
    if let Some(pts) = extract_tone_curve(xml, "ToneCurvePV2012Red") {
        p.curve_r = build_curve_lut(&pts);
    }
    if let Some(pts) = extract_tone_curve(xml, "ToneCurvePV2012Green") {
        p.curve_g = build_curve_lut(&pts);
    }
    if let Some(pts) = extract_tone_curve(xml, "ToneCurvePV2012Blue") {
        p.curve_b = build_curve_lut(&pts);
    }

    Ok(p)
}

fn extract_name_tag(xml: &str) -> Option<String> {
    let start_tag = "<crs:Name>";
    let end_tag = "</crs:Name>";
    let s = xml.find(start_tag)?;
    let rest = &xml[s + start_tag.len()..];
    let e = rest.find(end_tag)?;
    let block = &rest[..e];
    let li_start = block.find("<rdf:li")?;
    let after_li = &block[li_start..];
    let gt = after_li.find('>')?;
    let val_rest = &after_li[gt + 1..];
    let li_end = val_rest.find("</rdf:li>")?;
    let name = val_rest[..li_end].trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

fn get_crs_f32(xml: &str, key: &str) -> Option<f32> {
    let attr_double = format!("crs:{key}=\"");
    if let Some(idx) = xml.find(&attr_double) {
        let rest = &xml[idx + attr_double.len()..];
        if let Some(end) = rest.find('"') {
            if let Ok(v) = rest[..end].trim().parse::<f32>() {
                if v.is_finite() {
                    return Some(v);
                }
            }
        }
    }
    let attr_single = format!("crs:{key}='");
    if let Some(idx) = xml.find(&attr_single) {
        let rest = &xml[idx + attr_single.len()..];
        if let Some(end) = rest.find('\'') {
            if let Ok(v) = rest[..end].trim().parse::<f32>() {
                if v.is_finite() {
                    return Some(v);
                }
            }
        }
    }
    let elem_open = format!("<crs:{key}>");
    let elem_close = format!("</crs:{key}>");
    if let Some(s) = xml.find(&elem_open) {
        let rest = &xml[s + elem_open.len()..];
        if let Some(e) = rest.find(&elem_close) {
            if let Ok(v) = rest[..e].trim().parse::<f32>() {
                if v.is_finite() {
                    return Some(v);
                }
            }
        }
    }
    None
}

fn extract_tone_curve(xml: &str, tag: &str) -> Option<Vec<(f32, f32)>> {
    let open = format!("<crs:{tag}>");
    let close = format!("</crs:{tag}>");
    let start = xml.find(&open)?;
    let rest = &xml[start + open.len()..];
    let end = rest.find(&close)?;
    let block = &rest[..end];

    let mut pts: Vec<(f32, f32)> = Vec::new();
    let mut cursor = block;
    while let Some(li) = cursor.find("<rdf:li>") {
        let after = &cursor[li + 8..];
        let Some(li_end) = after.find("</rdf:li>") else {
            break;
        };
        let entry = after[..li_end].trim();
        if let Some((xs, ys)) = entry.split_once(',') {
            if let (Ok(x), Ok(y)) = (xs.trim().parse::<f32>(), ys.trim().parse::<f32>()) {
                if x.is_finite() && y.is_finite() {
                    pts.push(((x / 255.0).clamp(0.0, 1.0), (y / 255.0).clamp(0.0, 1.0)));
                }
            }
        }
        cursor = &after[li_end + 9..];
    }

    if pts.len() < 2 {
        return None;
    }
    pts.sort_by(|a, b| a.0.total_cmp(&b.0));
    pts.dedup_by(|a, b| (a.0 - b.0).abs() < 1e-4);
    if pts.len() < 2 {
        None
    } else {
        Some(pts)
    }
}

/// Builds a monotonic Fritsch-Carlson cubic Hermite lookup table for smooth tone curves without overshoot.
fn build_curve_lut(pts: &[(f32, f32)]) -> [f32; 256] {
    let n = pts.len();
    let mut lut = [0.0f32; 256];
    let mut dx = vec![0.0f32; n - 1];
    let mut slopes = vec![0.0f32; n - 1];
    for i in 0..(n - 1) {
        dx[i] = (pts[i + 1].0 - pts[i].0).max(1e-5);
        slopes[i] = (pts[i + 1].1 - pts[i].1) / dx[i];
    }

    let mut tangents = vec![0.0f32; n];
    tangents[0] = slopes[0];
    tangents[n - 1] = slopes[n - 2];
    for i in 1..(n - 1) {
        if slopes[i - 1] * slopes[i] <= 0.0 {
            tangents[i] = 0.0;
        } else {
            tangents[i] = (slopes[i - 1] + slopes[i]) * 0.5;
        }
    }

    for i in 0..(n - 1) {
        if slopes[i].abs() < 1e-6 {
            tangents[i] = 0.0;
            tangents[i + 1] = 0.0;
        } else {
            let a = tangents[i] / slopes[i];
            let b = tangents[i + 1] / slopes[i];
            let mag = (a * a + b * b).sqrt();
            if mag > 3.0 {
                let scale = 3.0 / mag;
                tangents[i] = scale * a * slopes[i];
                tangents[i + 1] = scale * b * slopes[i];
            }
        }
    }

    for (i, slot) in lut.iter_mut().enumerate() {
        let x = i as f32 / 255.0;
        if x <= pts[0].0 {
            *slot = pts[0].1;
            continue;
        }
        if x >= pts[n - 1].0 {
            *slot = pts[n - 1].1;
            continue;
        }
        let mut seg = 0usize;
        while seg + 1 < n - 1 && x > pts[seg + 1].0 {
            seg += 1;
        }
        let h = dx[seg];
        let t = ((x - pts[seg].0) / h).clamp(0.0, 1.0);
        let t2 = t * t;
        let t3 = t2 * t;
        let y = (2.0 * t3 - 3.0 * t2 + 1.0) * pts[seg].1
            + (t3 - 2.0 * t2 + t) * h * tangents[seg]
            + (-2.0 * t3 + 3.0 * t2) * pts[seg + 1].1
            + (t3 - t2) * h * tangents[seg + 1];
        *slot = y.clamp(0.0, 1.0);
    }

    lut
}

#[inline]
fn lookup_curve(lut: &[f32; 256], v: f32) -> f32 {
    let scaled = v.clamp(0.0, 1.0) * 255.0;
    let i0 = (scaled.floor() as usize).min(255);
    let i1 = (i0 + 1).min(255);
    let frac = scaled - i0 as f32;
    lut[i0] + (lut[i1] - lut[i0]) * frac
}

#[inline]
fn rgb_to_hsl(r: f32, g: f32, b: f32) -> (f32, f32, f32) {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) * 0.5;
    let d = max - min;
    if d < 1e-6 {
        return (0.0, 0.0, l);
    }
    let s = if l > 0.5 {
        d / (2.0 - max - min).max(1e-6)
    } else {
        d / (max + min).max(1e-6)
    };
    let h = if (max - r).abs() < 1e-6 {
        60.0 * (((g - b) / d).rem_euclid(6.0))
    } else if (max - g).abs() < 1e-6 {
        60.0 * ((b - r) / d + 2.0)
    } else {
        60.0 * ((r - g) / d + 4.0)
    };
    (h.rem_euclid(360.0), s.clamp(0.0, 1.0), l.clamp(0.0, 1.0))
}

#[inline]
fn hsl_to_rgb(h: f32, s: f32, l: f32) -> (f32, f32, f32) {
    if s <= 1e-6 {
        return (l, l, l);
    }
    let q = if l < 0.5 {
        l * (1.0 + s)
    } else {
        l + s - l * s
    };
    let p = 2.0 * l - q;
    let hk = (h.rem_euclid(360.0)) / 360.0;
    let hue_to_ch = |t_in: f32| -> f32 {
        let t = t_in.rem_euclid(1.0);
        if t < 1.0 / 6.0 {
            p + (q - p) * 6.0 * t
        } else if t < 0.5 {
            q
        } else if t < 2.0 / 3.0 {
            p + (q - p) * (2.0 / 3.0 - t) * 6.0
        } else {
            p
        }
    };
    (
        hue_to_ch(hk + 1.0 / 3.0),
        hue_to_ch(hk),
        hue_to_ch(hk - 1.0 / 3.0),
    )
}

#[inline]
fn hue_dist_deg(a: f32, b: f32) -> f32 {
    let diff = (a - b).abs();
    diff.min(360.0 - diff)
}

pub fn apply_xmp_parallel(sample: &DecodedRgb, preset: &XmpPreset, intensity: f32) -> RgbImage {
    let k = intensity.clamp(0.0, 1.0);
    let inv_k = 1.0 - k;
    let mut out = vec![0u8; sample.data.len()];
    if k <= 1e-6 {
        out.copy_from_slice(&sample.data);
        return RgbImage::from_raw(sample.width, sample.height, out)
            .expect("valid rgb buffer dimensions");
    }

    let exp_mult = 2.0f32.powf(preset.exposure * 0.85);
    let contrast_k = preset.contrast / 100.0;
    let hi_k = preset.highlights / 100.0;
    let sh_k = preset.shadows / 100.0;
    let wh_k = preset.whites / 100.0;
    let bl_k = preset.blacks / 100.0;
    let sat_k = preset.saturation / 100.0;
    let vib_k = preset.vibrance / 100.0;
    let has_hsl = preset.hsl_hue.iter().any(|&v| v.abs() > 0.1)
        || preset.hsl_sat.iter().any(|&v| v.abs() > 0.1)
        || preset.hsl_lum.iter().any(|&v| v.abs() > 0.1);
    let has_split = preset.split_shadow_sat > 0.5
        || preset.split_mid_sat > 0.5
        || preset.split_highlight_sat > 0.5;
    let grain_amp = (preset.grain_amount / 100.0) * 0.045;
    let vig_k = preset.vignette_amount / 100.0;
    let width = sample.width.max(1) as usize;
    let height = sample.height.max(1) as usize;

    let sh_rgb = hsl_to_rgb(preset.split_shadow_hue, 1.0, 0.5);
    let mid_rgb = hsl_to_rgb(preset.split_mid_hue, 1.0, 0.5);
    let hi_rgb = hsl_to_rgb(preset.split_highlight_hue, 1.0, 0.5);
    let bal_shift = (preset.split_balance / 100.0) * 0.25;

    out.par_chunks_exact_mut(3)
        .zip(sample.data.par_chunks_exact(3))
        .enumerate()
        .for_each(|(px_idx, (dst, src))| {
            let sr = src[0] as f32 * (1.0 / 255.0);
            let sg = src[1] as f32 * (1.0 / 255.0);
            let sb = src[2] as f32 * (1.0 / 255.0);

            // White balance shift + exposure.
            let mut r = (sr * (1.0 + preset.temperature_delta * 0.18 + preset.tint_delta * 0.08)
                * exp_mult)
                .clamp(0.0, 1.5);
            let mut g =
                (sg * (1.0 - preset.tint_delta * 0.12) * exp_mult).clamp(0.0, 1.5);
            let mut b = (sb * (1.0 - preset.temperature_delta * 0.18 + preset.tint_delta * 0.08)
                * exp_mult)
                .clamp(0.0, 1.5);

            // Tonal regions (Highlights, Shadows, Whites, Blacks).
            let lum = (0.2126 * r + 0.7152 * g + 0.0722 * b).clamp(0.0, 1.0);
            let shadow_w = (1.0 - lum).powf(2.2);
            let high_w = lum.powf(2.2);
            let black_w = (1.0 - (lum * 2.5).min(1.0)).powf(2.0);
            let white_w = ((lum - 0.55) / 0.45).clamp(0.0, 1.0).powf(2.0);
            let tone_delta = sh_k * 0.28 * shadow_w
                + hi_k * 0.26 * high_w
                + bl_k * 0.18 * black_w
                + wh_k * 0.18 * white_w;

            r = (r + tone_delta).clamp(0.0, 1.0);
            g = (g + tone_delta).clamp(0.0, 1.0);
            b = (b + tone_delta).clamp(0.0, 1.0);

            // Contrast S-curve.
            if contrast_k.abs() > 1e-3 {
                let c_scale = 1.0 + contrast_k * 0.55;
                r = ((r - 0.5) * c_scale + 0.5).clamp(0.0, 1.0);
                g = ((g - 0.5) * c_scale + 0.5).clamp(0.0, 1.0);
                b = ((b - 0.5) * c_scale + 0.5).clamp(0.0, 1.0);
            }

            // Master + RGB tone curves.
            r = lookup_curve(&preset.curve_r, lookup_curve(&preset.curve_master, r));
            g = lookup_curve(&preset.curve_g, lookup_curve(&preset.curve_master, g));
            b = lookup_curve(&preset.curve_b, lookup_curve(&preset.curve_master, b));

            // 8-channel HSL + Vibrance + Saturation.
            if has_hsl || sat_k.abs() > 1e-3 || vib_k.abs() > 1e-3 {
                let (mut h, mut s, mut l) = rgb_to_hsl(r, g, b);
                if has_hsl && s > 0.02 {
                    let mut dh = 0.0f32;
                    let mut ds = 0.0f32;
                    let mut dl = 0.0f32;
                    for c_idx in 0..8 {
                        let dist = hue_dist_deg(h, HSL_CENTERS_DEG[c_idx]);
                        if dist < 45.0 {
                            let w = (1.0 - dist / 45.0).powf(1.5);
                            dh += w * preset.hsl_hue[c_idx] * 0.35;
                            ds += w * (preset.hsl_sat[c_idx] / 100.0);
                            dl += w * (preset.hsl_lum[c_idx] / 100.0) * 0.22;
                        }
                    }
                    h = (h + dh).rem_euclid(360.0);
                    s = (s * (1.0 + ds)).clamp(0.0, 1.0);
                    l = (l + dl * s).clamp(0.0, 1.0);
                }
                if vib_k.abs() > 1e-3 {
                    let skin_guard = if (10.0..=50.0).contains(&h) { 0.5 } else { 1.0 };
                    let boost = vib_k * 0.6 * (1.0 - s) * skin_guard;
                    s = (s + boost * s.sqrt()).clamp(0.0, 1.0);
                }
                if sat_k.abs() > 1e-3 {
                    s = (s * (1.0 + sat_k)).clamp(0.0, 1.0);
                }
                let (nr, ng, nb) = hsl_to_rgb(h, s, l);
                r = nr;
                g = ng;
                b = nb;
            }

            // Split Toning / 3-Way Color Grading.
            if has_split {
                let lum_post = (0.2126 * r + 0.7152 * g + 0.0722 * b).clamp(0.0, 1.0);
                let split_mid = (0.5 + bal_shift).clamp(0.2, 0.8);
                let sw = ((split_mid - lum_post) / split_mid).clamp(0.0, 1.0)
                    * (preset.split_shadow_sat / 100.0)
                    * 0.25;
                let hw = ((lum_post - split_mid) / (1.0 - split_mid)).clamp(0.0, 1.0)
                    * (preset.split_highlight_sat / 100.0)
                    * 0.25;
                let mw = (1.0 - (lum_post - 0.5).abs() * 2.0).clamp(0.0, 1.0)
                    * (preset.split_mid_sat / 100.0)
                    * 0.22;
                r = (r + (sh_rgb.0 - 0.5) * sw + (hi_rgb.0 - 0.5) * hw + (mid_rgb.0 - 0.5) * mw)
                    .clamp(0.0, 1.0);
                g = (g + (sh_rgb.1 - 0.5) * sw + (hi_rgb.1 - 0.5) * hw + (mid_rgb.1 - 0.5) * mw)
                    .clamp(0.0, 1.0);
                b = (b + (sh_rgb.2 - 0.5) * sw + (hi_rgb.2 - 0.5) * hw + (mid_rgb.2 - 0.5) * mw)
                    .clamp(0.0, 1.0);
            }

            // Optional post-crop vignette & deterministic film grain.
            if vig_k.abs() > 1e-3 {
                let x = (px_idx % width) as f32 / width as f32 - 0.5;
                let y = (px_idx / width) as f32 / height as f32 - 0.5;
                let rad = ((x * x + y * y) * 3.2).clamp(0.0, 1.0);
                let delta = vig_k * 0.35 * rad * rad;
                r = (r + delta).clamp(0.0, 1.0);
                g = (g + delta).clamp(0.0, 1.0);
                b = (b + delta).clamp(0.0, 1.0);
            }
            if grain_amp > 1e-4 {
                let h = (px_idx as u32)
                    .wrapping_mul(747_796_405)
                    .wrapping_add(2_891_336_453);
                let n = (((h >> ((h >> 28).wrapping_add(4))) ^ h).wrapping_mul(277_803_737)
                    >> 24) as f32
                    / 255.0
                    - 0.5;
                let g_delta = n * grain_amp;
                r = (r + g_delta).clamp(0.0, 1.0);
                g = (g + g_delta).clamp(0.0, 1.0);
                b = (b + g_delta).clamp(0.0, 1.0);
            }

            let fr = sr * inv_k + r * k;
            let fg = sg * inv_k + g * k;
            let fb = sb * inv_k + b * k;
            dst[0] = (fr * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
            dst[1] = (fg * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
            dst[2] = (fb * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
        });

    RgbImage::from_raw(sample.width, sample.height, out).expect("valid rgb buffer dimensions")
}

pub fn render_xmp_preview_jpeg(
    preset: &XmpPreset,
    sample: &DecodedRgb,
    intensity: f32,
) -> CoreResult<Vec<u8>> {
    let graded = apply_xmp_parallel(sample, preset, intensity);
    encode_jpeg_rgb(&graded, 88)
}

pub fn generate_xmp_thumbnail(
    xmp_path: &Path,
    normalized_path: &str,
    size_bytes: i64,
    mtime_ms: i64,
    cache: &CacheStore,
    bank: &LutSampleBank,
) -> CoreResult<XmpThumbResult> {
    let preset = parse_xmp_file(xmp_path)?;
    let sample = bank.resolve(LutSpace::Rec709, None);
    let graded = apply_xmp_parallel(&sample.thumb_360, &preset, 1.0);
    let dyn_img = DynamicImage::ImageRgb8(graded);
    let colors = extract_dominant_colors(&dyn_img, 5);
    let dominant_hex = colors.first().map(|c| c.hex.clone());
    let webp = encode_webp(&dyn_img)?;
    let key_hash = format!("xmp:{}", sample.sample_hash);
    let thumb_key = CacheStore::compute_lut_key(normalized_path, size_bytes, mtime_ms, &key_hash);
    cache.write_thumb_atomic(&thumb_key, &webp)?;

    Ok(XmpThumbResult {
        thumb_key,
        dominant_hex,
        colors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::AppSettings;
    use tempfile::TempDir;

    const SAMPLE_XMP: &str = r#"
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description
      xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
      crs:Exposure2012="+0.45"
      crs:Contrast2012="+22"
      crs:Highlights2012="-35"
      crs:Shadows2012="+30"
      crs:Whites2012="+12"
      crs:Blacks2012="-15"
      crs:IncrementalTemperature="+18"
      crs:IncrementalTint="+6"
      crs:Vibrance="+20"
      crs:Saturation="-8"
      crs:HueAdjustmentOrange="-10"
      crs:SaturationAdjustmentBlue="-25"
      crs:LuminanceAdjustmentGreen="-15"
      crs:SplitToningShadowHue="215"
      crs:SplitToningShadowSaturation="22"
      crs:SplitToningHighlightHue="42"
      crs:SplitToningHighlightSaturation="18"
      crs:GrainAmount="25">
      <crs:Name><rdf:Alt><rdf:li xml:lang="x-default">Fuji Warm Street</rdf:li></rdf:Alt></crs:Name>
      <crs:ToneCurvePV2012>
        <rdf:Seq>
          <rdf:li>0, 18</rdf:li>
          <rdf:li>64, 56</rdf:li>
          <rdf:li>192, 208</rdf:li>
          <rdf:li>255, 245</rdf:li>
        </rdf:Seq>
      </crs:ToneCurvePV2012>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
"#;

    #[test]
    fn parses_xmp_attributes_tone_curve_hsl_and_renders_real_photo_preview() {
        let preset = parse_xmp_str(SAMPLE_XMP).unwrap();
        assert_eq!(preset.name.as_deref(), Some("Fuji Warm Street"));
        assert!((preset.exposure - 0.45).abs() < 1e-4);
        assert!((preset.contrast - 22.0).abs() < 1e-4);
        assert!((preset.hsl_sat[5] - (-25.0)).abs() < 1e-4);
        assert!(preset.curve_master[0] > 0.05);

        let dir = TempDir::new().unwrap();
        let xmp_path = dir.path().join("fuji_warm.xmp");
        fs::write(&xmp_path, SAMPLE_XMP).unwrap();

        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let bank = LutSampleBank::build(&AppSettings::default()).unwrap();
        let sample = bank.resolve(LutSpace::Rec709, None);

        let jpeg_full = render_xmp_preview_jpeg(&preset, &sample.preview_720, 1.0).unwrap();
        let jpeg_zero = render_xmp_preview_jpeg(&preset, &sample.preview_720, 0.0).unwrap();
        assert_eq!(&jpeg_full[0..2], &[0xFF, 0xD8]);
        assert_ne!(jpeg_full, jpeg_zero);

        let thumb = generate_xmp_thumbnail(
            &xmp_path,
            r"D:\Presets\fuji_warm.xmp",
            SAMPLE_XMP.len() as i64,
            1000,
            &cache,
            &bank,
        )
        .unwrap();
        assert!(cache.thumb_path(&thumb.thumb_key).unwrap().is_file());
        assert!(thumb.dominant_hex.is_some());

        assert!(parse_xmp_str("not xml at all").is_err());
    }
}
