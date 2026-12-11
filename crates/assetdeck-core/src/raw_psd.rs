use crate::cache::CacheStore;
use crate::color::extract_dominant_colors;
use crate::thumb::{encode_webp, ThumbnailResult};
use crate::{CoreError, CoreResult};
use image::imageops::FilterType;
use std::collections::{HashSet, VecDeque};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

const MAX_EMBEDDED_JPEG_BYTES: usize = 16 * 1024 * 1024;
const MAX_IFDS_TO_VISIT: usize = 24;
const MAX_BOX_DEPTH: usize = 6;

/// Extracts embedded JPEG previews from RAW (`.arw`/`.cr2`/`.cr3`/`.nef`/`.dng`/`.raf`) and `.psd`
/// without full demosaicing; returns `Ok(None)` when missing or malformed.
pub fn extract_embedded_jpeg(path: &Path, ext_lower: &str) -> CoreResult<Option<Vec<u8>>> {
    let mut file = File::open(path)?;
    let file_len = file.metadata()?.len();
    if file_len < 32 {
        return Ok(None);
    }

    let extracted = match ext_lower {
        "arw" | "cr2" | "nef" | "dng" => extract_tiff_embedded_jpeg(&mut file, file_len),
        "cr3" => extract_cr3_embedded_jpeg(&mut file, file_len),
        "raf" => extract_raf_embedded_jpeg(&mut file, file_len),
        "psd" => extract_psd_embedded_jpeg(&mut file, file_len),
        _ => Ok(None),
    };

    match extracted {
        Ok(Some(bytes)) if bytes.len() >= 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 => {
            Ok(Some(bytes))
        }
        Ok(_) => Ok(None),
        Err(_) => Ok(None),
    }
}

pub fn generate_raw_psd_thumbnail(
    path: &Path,
    ext_lower: &str,
    cache: &CacheStore,
    thumb_key: &str,
    max_dim: u32,
) -> CoreResult<Option<ThumbnailResult>> {
    let Some(jpeg_bytes) = extract_embedded_jpeg(path, ext_lower)? else {
        return Ok(None);
    };

    let Ok(decoded) = image::load_from_memory(&jpeg_bytes) else {
        return Ok(None);
    };

    let orig_w = decoded.width() as i64;
    let orig_h = decoded.height() as i64;
    let colors = extract_dominant_colors(&decoded, 5);
    let dominant_hex = colors.first().map(|c| c.hex.clone());

    let resized = if decoded.width() > max_dim || decoded.height() > max_dim {
        decoded.resize(max_dim, max_dim, FilterType::Lanczos3)
    } else {
        decoded
    };
    let webp = encode_webp(&resized)?;
    cache.write_thumb_atomic(thumb_key, &webp)?;

    Ok(Some(ThumbnailResult {
        thumb_key: thumb_key.to_string(),
        width: orig_w,
        height: orig_h,
        has_alpha: false,
        dominant_hex,
        colors,
    }))
}

#[derive(Clone, Copy)]
enum Endian {
    Little,
    Big,
}

impl Endian {
    fn u16(self, b: &[u8]) -> u16 {
        match self {
            Self::Little => u16::from_le_bytes([b[0], b[1]]),
            Self::Big => u16::from_be_bytes([b[0], b[1]]),
        }
    }

    fn u32(self, b: &[u8]) -> u32 {
        match self {
            Self::Little => u32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            Self::Big => u32::from_be_bytes([b[0], b[1], b[2], b[3]]),
        }
    }
}

fn extract_tiff_embedded_jpeg<R: Read + Seek>(
    reader: &mut R,
    file_len: u64,
) -> CoreResult<Option<Vec<u8>>> {
    let mut header = [0u8; 8];
    reader.seek(SeekFrom::Start(0))?;
    reader.read_exact(&mut header)?;

    let endian = match &header[0..2] {
        b"II" => Endian::Little,
        b"MM" => Endian::Big,
        _ => return Ok(None),
    };
    let magic = endian.u16(&header[2..4]);
    if magic != 42 {
        return Ok(None);
    }

    let first_ifd = endian.u32(&header[4..8]) as u64;
    let mut queue = VecDeque::new();
    let mut visited = HashSet::new();
    if first_ifd > 0 && first_ifd < file_len {
        queue.push_back(first_ifd);
    }

    let mut candidates: Vec<(u64, usize)> = Vec::new();

    while let Some(ifd_offset) = queue.pop_front() {
        if visited.len() >= MAX_IFDS_TO_VISIT || !visited.insert(ifd_offset) {
            continue;
        }
        if ifd_offset + 2 > file_len {
            continue;
        }
        reader.seek(SeekFrom::Start(ifd_offset))?;
        let mut cnt_buf = [0u8; 2];
        if reader.read_exact(&mut cnt_buf).is_err() {
            continue;
        }
        let entry_count = endian.u16(&cnt_buf) as usize;
        if entry_count == 0 || entry_count > 512 {
            continue;
        }
        let table_bytes = (entry_count * 12) as u64;
        if ifd_offset + 2 + table_bytes + 4 > file_len {
            continue;
        }
        let mut entries_buf = vec![0u8; entry_count * 12 + 4];
        if reader.read_exact(&mut entries_buf).is_err() {
            continue;
        }

        let mut jpeg_off: Option<u64> = None;
        let mut jpeg_len: Option<u64> = None;
        let mut strip_off: Option<u64> = None;
        let mut strip_len: Option<u64> = None;
        let mut compression: Option<u16> = None;

        for i in 0..entry_count {
            let e = &entries_buf[i * 12..(i + 1) * 12];
            let tag = endian.u16(&e[0..2]);
            let field_type = endian.u16(&e[2..4]);
            let count = endian.u32(&e[4..8]);
            let val_u32 = endian.u32(&e[8..12]);
            let val_u16 = endian.u16(&e[8..10]);

            match tag {
                0x0103 => compression = Some(val_u16),
                0x0201 => {
                    let v = if field_type == 3 && count == 1 {
                        val_u16 as u64
                    } else {
                        val_u32 as u64
                    };
                    jpeg_off = Some(v);
                }
                0x0202 => {
                    let v = if field_type == 3 && count == 1 {
                        val_u16 as u64
                    } else {
                        val_u32 as u64
                    };
                    jpeg_len = Some(v);
                }
                0x0111 if count == 1 => {
                    let v = if field_type == 3 {
                        val_u16 as u64
                    } else {
                        val_u32 as u64
                    };
                    strip_off = Some(v);
                }
                0x0117 if count == 1 => {
                    let v = if field_type == 3 {
                        val_u16 as u64
                    } else {
                        val_u32 as u64
                    };
                    strip_len = Some(v);
                }
                0x8769 => {
                    let off = val_u32 as u64;
                    if off > 0 && off < file_len {
                        queue.push_back(off);
                    }
                }
                0x014A => {
                    if count == 1 {
                        let off = if field_type == 3 {
                            val_u16 as u64
                        } else {
                            val_u32 as u64
                        };
                        if off > 0 && off < file_len {
                            queue.push_back(off);
                        }
                    } else if field_type == 4 || field_type == 13 {
                        let list_off = val_u32 as u64;
                        let n = (count as usize).min(24);
                        if let Some(end) = list_off.checked_add((n * 4) as u64) {
                            if end <= file_len {
                                let mut sub_buf = vec![0u8; n * 4];
                                if reader.seek(SeekFrom::Start(list_off)).is_ok()
                                    && reader.read_exact(&mut sub_buf).is_ok()
                                {
                                    for j in 0..n {
                                        let sub = endian.u32(&sub_buf[j * 4..(j + 1) * 4]) as u64;
                                        if sub > 0 && sub < file_len {
                                            queue.push_back(sub);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }

        if let (Some(off), Some(len)) = (jpeg_off, jpeg_len) {
            push_valid_candidate(&mut candidates, off, len, file_len);
        }
        if let (Some(off), Some(len)) = (strip_off, strip_len) {
            if matches!(compression, Some(6) | Some(7) | None) {
                push_valid_candidate(&mut candidates, off, len, file_len);
            }
        }

        let next_ifd = endian.u32(&entries_buf[entry_count * 12..entry_count * 12 + 4]) as u64;
        if next_ifd > 0 && next_ifd < file_len {
            queue.push_back(next_ifd);
        }
    }

    // Prefer largest embedded JPEG (skips tiny 160x120 IFD0 thumbnails on Sony ARW / Nikon NEF)
    candidates.sort_by(|a, b| b.1.cmp(&a.1));
    for (off, len) in candidates {
        if let Ok(buf) = read_checked_slice(reader, off, len, file_len) {
            if buf.len() >= 3 && buf[0] == 0xFF && buf[1] == 0xD8 && buf[2] == 0xFF {
                return Ok(Some(buf));
            }
        }
    }
    Ok(None)
}

fn push_valid_candidate(out: &mut Vec<(u64, usize)>, off: u64, len: u64, file_len: u64) {
    if len >= 256 && len <= MAX_EMBEDDED_JPEG_BYTES as u64 {
        if let Some(end) = off.checked_add(len) {
            if end <= file_len {
                out.push((off, len as usize));
            }
        }
    }
}

fn extract_cr3_embedded_jpeg<R: Read + Seek>(
    reader: &mut R,
    file_len: u64,
) -> CoreResult<Option<Vec<u8>>> {
    let mut prvw: Option<Vec<u8>> = None;
    let mut thmb: Option<Vec<u8>> = None;
    scan_isobmff_boxes(reader, 0, file_len, 0, &mut prvw, &mut thmb)?;
    Ok(prvw.or(thmb))
}

fn scan_isobmff_boxes<R: Read + Seek>(
    reader: &mut R,
    start: u64,
    end: u64,
    depth: usize,
    prvw: &mut Option<Vec<u8>>,
    thmb: &mut Option<Vec<u8>>,
) -> CoreResult<()> {
    if depth >= MAX_BOX_DEPTH || start + 8 > end {
        return Ok(());
    }

    let mut pos = start;
    while pos + 8 <= end {
        reader.seek(SeekFrom::Start(pos))?;
        let mut hdr = [0u8; 8];
        if reader.read_exact(&mut hdr).is_err() {
            break;
        }
        let size32 = u32::from_be_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]) as u64;
        let box_type = &hdr[4..8];

        let (box_size, header_len) = if size32 == 1 {
            if pos + 16 > end {
                break;
            }
            let mut ext = [0u8; 8];
            if reader.read_exact(&mut ext).is_err() {
                break;
            }
            (u64::from_be_bytes(ext), 16u64)
        } else if size32 == 0 {
            (end - pos, 8u64)
        } else {
            (size32, 8u64)
        };

        if box_size < header_len {
            break;
        }
        let Some(box_end) = pos.checked_add(box_size) else {
            break;
        };
        let box_end = box_end.min(end);
        let payload_start = pos + header_len;
        let payload_len = box_end.saturating_sub(payload_start);

        if box_type == b"PRVW" || box_type == b"THMB" {
            if payload_len >= 32 && payload_len <= (MAX_EMBEDDED_JPEG_BYTES as u64 + 128) {
                if let Ok(raw) =
                    read_checked_slice(reader, payload_start, payload_len as usize, end)
                {
                    if let Some(soi) = find_jpeg_soi(&raw, 64) {
                        let jpeg = raw[soi..].to_vec();
                        if box_type == b"PRVW" {
                            *prvw = Some(jpeg);
                        } else if thmb.is_none() {
                            *thmb = Some(jpeg);
                        }
                    }
                }
            }
        } else if matches!(box_type, b"moov" | b"trak" | b"mdia" | b"udta") {
            scan_isobmff_boxes(reader, payload_start, box_end, depth + 1, prvw, thmb)?;
        } else if box_type == b"uuid" && payload_len > 24 {
            // Canon CR3 nests PRVW/THMB boxes right after the 16-byte UUID field.
            scan_isobmff_boxes(reader, payload_start + 16, box_end, depth + 1, prvw, thmb)?;
        }

        if prvw.is_some() {
            return Ok(());
        }
        pos = box_end;
    }

    Ok(())
}

fn find_jpeg_soi(buf: &[u8], max_scan: usize) -> Option<usize> {
    let limit = buf.len().saturating_sub(3).min(max_scan);
    for i in 0..=limit {
        if buf[i] == 0xFF && buf[i + 1] == 0xD8 && buf[i + 2] == 0xFF {
            return Some(i);
        }
    }
    None
}

fn extract_raf_embedded_jpeg<R: Read + Seek>(
    reader: &mut R,
    file_len: u64,
) -> CoreResult<Option<Vec<u8>>> {
    if file_len < 0x60 {
        return Ok(None);
    }
    let mut header = [0u8; 0x60];
    reader.seek(SeekFrom::Start(0))?;
    reader.read_exact(&mut header)?;
    if &header[0..16] != b"FUJIFILMCCD-RAW " {
        return Ok(None);
    }
    let jpeg_off = u32::from_be_bytes([header[0x54], header[0x55], header[0x56], header[0x57]]) as u64;
    let jpeg_len = u32::from_be_bytes([header[0x58], header[0x59], header[0x5A], header[0x5B]]) as usize;
    if jpeg_len < 32 || jpeg_len > MAX_EMBEDDED_JPEG_BYTES {
        return Ok(None);
    }
    let buf = read_checked_slice(reader, jpeg_off, jpeg_len, file_len)?;
    Ok(Some(buf))
}

fn extract_psd_embedded_jpeg<R: Read + Seek>(
    reader: &mut R,
    file_len: u64,
) -> CoreResult<Option<Vec<u8>>> {
    if file_len < 34 {
        return Ok(None);
    }
    let mut hdr = [0u8; 26];
    reader.seek(SeekFrom::Start(0))?;
    reader.read_exact(&mut hdr)?;
    if &hdr[0..4] != b"8BPS" {
        return Ok(None);
    }
    let version = u16::from_be_bytes([hdr[4], hdr[5]]);
    if version != 1 && version != 2 {
        return Ok(None);
    }

    let color_len = read_u32_be(reader)? as u64;
    let res_len_pos = 26u64
        .checked_add(4)
        .and_then(|v| v.checked_add(color_len))
        .ok_or_else(|| CoreError::Image("PSD offset overflow".to_string()))?;
    if res_len_pos + 4 > file_len {
        return Ok(None);
    }
    reader.seek(SeekFrom::Start(res_len_pos))?;
    let res_section_len = read_u32_be(reader)? as u64;
    let res_start = res_len_pos + 4;
    let Some(res_end) = res_start.checked_add(res_section_len) else {
        return Ok(None);
    };
    let res_end = res_end.min(file_len);

    let mut pos = res_start;
    let mut fallback_1033: Option<Vec<u8>> = None;

    while pos + 12 <= res_end {
        reader.seek(SeekFrom::Start(pos))?;
        let mut sig = [0u8; 4];
        reader.read_exact(&mut sig)?;
        if &sig != b"8BIM" {
            break;
        }
        let res_id = read_u16_be(reader)?;
        let mut name_len_b = [0u8; 1];
        reader.read_exact(&mut name_len_b)?;
        let name_len = name_len_b[0] as u64;
        // Pascal string padded so (1 + name_len) is even
        let padded_name = if (1 + name_len) % 2 == 0 {
            1 + name_len
        } else {
            2 + name_len
        };
        let data_len_pos = pos + 6 + padded_name;
        if data_len_pos + 4 > res_end {
            break;
        }
        reader.seek(SeekFrom::Start(data_len_pos))?;
        let data_len = read_u32_be(reader)? as u64;
        let data_start = data_len_pos + 4;
        let Some(data_end) = data_start.checked_add(data_len) else {
            break;
        };
        if data_end > res_end {
            break;
        }

        if (res_id == 1036 || res_id == 1033) && data_len > 28 {
            let jpeg_len = (data_len - 28) as usize;
            if jpeg_len <= MAX_EMBEDDED_JPEG_BYTES {
                if let Ok(jpeg) = read_checked_slice(reader, data_start + 28, jpeg_len, res_end) {
                    if res_id == 1036 {
                        return Ok(Some(jpeg));
                    } else if fallback_1033.is_none() {
                        fallback_1033 = Some(jpeg);
                    }
                }
            }
        }

        let padded_data = if data_len % 2 == 0 {
            data_len
        } else {
            data_len + 1
        };
        pos = data_start.saturating_add(padded_data);
    }

    Ok(fallback_1033)
}

fn read_u16_be<R: Read>(r: &mut R) -> CoreResult<u16> {
    let mut b = [0u8; 2];
    r.read_exact(&mut b)?;
    Ok(u16::from_be_bytes(b))
}

fn read_u32_be<R: Read>(r: &mut R) -> CoreResult<u32> {
    let mut b = [0u8; 4];
    r.read_exact(&mut b)?;
    Ok(u32::from_be_bytes(b))
}

fn read_checked_slice<R: Read + Seek>(
    reader: &mut R,
    offset: u64,
    len: usize,
    file_len: u64,
) -> CoreResult<Vec<u8>> {
    if len == 0 || len > MAX_EMBEDDED_JPEG_BYTES {
        return Err(CoreError::Image("slice length out of bounds".to_string()));
    }
    let end = offset
        .checked_add(len as u64)
        .ok_or_else(|| CoreError::Image("offset overflow".to_string()))?;
    if end > file_len {
        return Err(CoreError::Image("slice exceeds file length".to_string()));
    }
    reader.seek(SeekFrom::Start(offset))?;
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf)?;
    Ok(buf)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::codecs::jpeg::JpegEncoder;
    use image::{Rgb, RgbImage};
    use std::fs;
    use tempfile::TempDir;

    fn make_real_jpeg(r: u8, g: u8, b: u8) -> Vec<u8> {
        let img = RgbImage::from_pixel(64, 48, Rgb([r, g, b]));
        let mut out = Vec::new();
        let mut enc = JpegEncoder::new_with_quality(&mut out, 85);
        enc.encode(img.as_raw(), 64, 48, image::ExtendedColorType::Rgb8)
            .unwrap();
        out
    }

    #[test]
    fn extracts_embedded_jpeg_from_synthetic_tiff_raw_arw() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("DSC001.arw");
        let jpeg = make_real_jpeg(64, 88, 129);
        let jpeg_offset: u32 = 8 + 2 + 2 * 12 + 4;

        let mut buf = Vec::new();
        buf.extend_from_slice(b"II");
        buf.extend_from_slice(&42u16.to_le_bytes());
        buf.extend_from_slice(&8u32.to_le_bytes());
        buf.extend_from_slice(&2u16.to_le_bytes());
        buf.extend_from_slice(&0x0201u16.to_le_bytes());
        buf.extend_from_slice(&4u16.to_le_bytes());
        buf.extend_from_slice(&1u32.to_le_bytes());
        buf.extend_from_slice(&jpeg_offset.to_le_bytes());
        buf.extend_from_slice(&0x0202u16.to_le_bytes());
        buf.extend_from_slice(&4u16.to_le_bytes());
        buf.extend_from_slice(&1u32.to_le_bytes());
        buf.extend_from_slice(&(jpeg.len() as u32).to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        buf.extend_from_slice(&jpeg);
        fs::write(&path, &buf).unwrap();

        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let key = CacheStore::compute_key("DSC001.arw", buf.len() as i64, 1);
        let thumb = generate_raw_psd_thumbnail(&path, "arw", &cache, &key, 480)
            .unwrap()
            .expect("expected ARW preview");
        assert_eq!(thumb.width, 64);
        assert_eq!(thumb.height, 48);
        assert!(cache.thumb_path(&key).unwrap().is_file());
    }

    #[test]
    fn extracts_embedded_jpeg_from_synthetic_cr3_isobmff() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("IMG_001.cr3");
        let jpeg = make_real_jpeg(15, 118, 110);

        let mut prvw = Vec::new();
        let prvw_size = (8 + 16 + jpeg.len()) as u32;
        prvw.extend_from_slice(&prvw_size.to_be_bytes());
        prvw.extend_from_slice(b"PRVW");
        prvw.extend_from_slice(&[0u8; 16]);
        prvw.extend_from_slice(&jpeg);

        let mut uuid = Vec::new();
        let uuid_size = (8 + 16 + prvw.len()) as u32;
        uuid.extend_from_slice(&uuid_size.to_be_bytes());
        uuid.extend_from_slice(b"uuid");
        uuid.extend_from_slice(&[0x85; 16]);
        uuid.extend_from_slice(&prvw);

        let mut file_bytes = Vec::new();
        file_bytes.extend_from_slice(&16u32.to_be_bytes());
        file_bytes.extend_from_slice(b"ftypcrx \x00\x00\x00\x00");
        let moov_size = (8 + uuid.len()) as u32;
        file_bytes.extend_from_slice(&moov_size.to_be_bytes());
        file_bytes.extend_from_slice(b"moov");
        file_bytes.extend_from_slice(&uuid);
        fs::write(&path, &file_bytes).unwrap();

        let extracted = extract_embedded_jpeg(&path, "cr3").unwrap().unwrap();
        assert_eq!(extracted, jpeg);
    }

    #[test]
    fn extracts_embedded_jpeg_from_synthetic_raf_and_psd_and_survives_corrupt_files() {
        let dir = TempDir::new().unwrap();
        let jpeg = make_real_jpeg(192, 64, 64);

        let raf_path = dir.path().join("DSCF01.raf");
        let mut raf = vec![0u8; 0x60];
        raf[0..16].copy_from_slice(b"FUJIFILMCCD-RAW ");
        raf[0x54..0x58].copy_from_slice(&(0x60u32).to_be_bytes());
        raf[0x58..0x5C].copy_from_slice(&(jpeg.len() as u32).to_be_bytes());
        raf.extend_from_slice(&jpeg);
        fs::write(&raf_path, &raf).unwrap();
        assert_eq!(extract_embedded_jpeg(&raf_path, "raf").unwrap().unwrap(), jpeg);

        let psd_path = dir.path().join("poster.psd");
        let mut psd = Vec::new();
        psd.extend_from_slice(b"8BPS");
        psd.extend_from_slice(&1u16.to_be_bytes());
        psd.extend_from_slice(&[0u8; 20]);
        psd.extend_from_slice(&0u32.to_be_bytes());
        let block_data_len = (28 + jpeg.len()) as u32;
        let block_total = 4 + 2 + 2 + 4 + block_data_len + (block_data_len % 2);
        psd.extend_from_slice(&block_total.to_be_bytes());
        psd.extend_from_slice(b"8BIM");
        psd.extend_from_slice(&1036u16.to_be_bytes());
        psd.extend_from_slice(&[0u8, 0u8]);
        psd.extend_from_slice(&block_data_len.to_be_bytes());
        psd.extend_from_slice(&[0u8; 28]);
        psd.extend_from_slice(&jpeg);
        if block_data_len % 2 == 1 {
            psd.push(0);
        }
        fs::write(&psd_path, &psd).unwrap();
        assert_eq!(extract_embedded_jpeg(&psd_path, "psd").unwrap().unwrap(), jpeg);

        let corrupt = dir.path().join("corrupt.arw");
        fs::write(&corrupt, b"II*\x00\xFF\xFF\xFF\xFFgarbage").unwrap();
        assert_eq!(extract_embedded_jpeg(&corrupt, "arw").unwrap(), None);
        assert_eq!(extract_embedded_jpeg(&corrupt, "psd").unwrap(), None);
    }

    #[test]
    fn motorola_big_endian_subifd_selects_largest_valid_jpeg() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("DSC_NEF.nef");
        let small_jpeg = make_real_jpeg(30, 30, 30);
        let large_img = RgbImage::from_pixel(160, 120, Rgb([64, 88, 129]));
        let mut large_jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut large_jpeg, 90)
            .encode(large_img.as_raw(), 160, 120, image::ExtendedColorType::Rgb8)
            .unwrap();
        assert!(large_jpeg.len() > small_jpeg.len());

        // Header (8) + IFD0 (2 + 3*12 + 4 = 42 -> off 50) + SubIFD (2 + 2*12 + 4 = 30 -> off 80)
        let subifd_off: u32 = 50;
        let small_off: u32 = 80;
        let large_off: u32 = small_off + small_jpeg.len() as u32;

        let mut buf = Vec::new();
        buf.extend_from_slice(b"MM");
        buf.extend_from_slice(&42u16.to_be_bytes());
        buf.extend_from_slice(&8u32.to_be_bytes());

        // IFD0: small JPEG + SubIFD pointer (0x014A)
        buf.extend_from_slice(&3u16.to_be_bytes());
        buf.extend_from_slice(&0x014Au16.to_be_bytes());
        buf.extend_from_slice(&4u16.to_be_bytes());
        buf.extend_from_slice(&1u32.to_be_bytes());
        buf.extend_from_slice(&subifd_off.to_be_bytes());
        buf.extend_from_slice(&0x0201u16.to_be_bytes());
        buf.extend_from_slice(&4u16.to_be_bytes());
        buf.extend_from_slice(&1u32.to_be_bytes());
        buf.extend_from_slice(&small_off.to_be_bytes());
        buf.extend_from_slice(&0x0202u16.to_be_bytes());
        buf.extend_from_slice(&4u16.to_be_bytes());
        buf.extend_from_slice(&1u32.to_be_bytes());
        buf.extend_from_slice(&(small_jpeg.len() as u32).to_be_bytes());
        buf.extend_from_slice(&0u32.to_be_bytes());
        assert_eq!(buf.len() as u32, subifd_off);

        // SubIFD: larger JPEG
        buf.extend_from_slice(&2u16.to_be_bytes());
        buf.extend_from_slice(&0x0201u16.to_be_bytes());
        buf.extend_from_slice(&4u16.to_be_bytes());
        buf.extend_from_slice(&1u32.to_be_bytes());
        buf.extend_from_slice(&large_off.to_be_bytes());
        buf.extend_from_slice(&0x0202u16.to_be_bytes());
        buf.extend_from_slice(&4u16.to_be_bytes());
        buf.extend_from_slice(&1u32.to_be_bytes());
        buf.extend_from_slice(&(large_jpeg.len() as u32).to_be_bytes());
        buf.extend_from_slice(&0u32.to_be_bytes());
        assert_eq!(buf.len() as u32, small_off);

        buf.extend_from_slice(&small_jpeg);
        buf.extend_from_slice(&large_jpeg);
        fs::write(&path, &buf).unwrap();

        let extracted = extract_embedded_jpeg(&path, "nef").unwrap().unwrap();
        assert_eq!(extracted, large_jpeg);
    }
}
