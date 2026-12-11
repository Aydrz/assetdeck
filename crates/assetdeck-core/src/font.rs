use crate::{CoreError, CoreResult};
use brotli_decompressor::Decompressor;
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;
use ttf_parser::name::{name_id, Table as NameTable};
use ttf_parser::os2::Table as Os2Table;

const MAX_WOFF2_DECOMPRESSED_BYTES: u64 = 16 * 1024 * 1024;

/// Official W3C WOFF2 63-entry known table tag directory (index 0..=62).
const WOFF2_KNOWN_TAGS: [&[u8; 4]; 63] = [
    b"cmap", b"head", b"hhea", b"hmtx", b"maxp", b"name", b"OS/2", b"post", b"cvt ", b"fpgm",
    b"glyf", b"loca", b"prep", b"CFF ", b"VORG", b"EBDT", b"EBLC", b"gasp", b"hdmx", b"kern",
    b"LTSH", b"PCLT", b"VDMX", b"vhea", b"vmtx", b"BASE", b"GDEF", b"GPOS", b"GSUB", b"EBSC",
    b"JSTF", b"MATH", b"CBDT", b"CBLC", b"COLR", b"CPAL", b"SVG ", b"sbix", b"acnt", b"avar",
    b"bdat", b"bloc", b"bsln", b"cvar", b"fdsc", b"feat", b"fmtx", b"fvar", b"gvar", b"hsty",
    b"just", b"lcar", b"mort", b"morx", b"opbd", b"prop", b"trak", b"Zapf", b"Silf", b"Glat",
    b"Gloc", b"Feat", b"Sill",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FontMetadata {
    pub font_family: String,
    pub font_style: String,
}

/// Extracts `font_family` and `font_style` from `.ttf`, `.otf`, or `.woff2` in pure Rust.
/// Decompresses WOFF2 Brotli (16 MiB cap) and parses untransformed `name`/`OS/2` slices directly.
pub fn extract_font_metadata(path: &Path) -> CoreResult<FontMetadata> {
    let bytes = fs::read(path)?;
    let fallback_name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown Font");
    extract_font_metadata_bytes(&bytes, fallback_name)
}

pub fn extract_font_metadata_bytes(bytes: &[u8], fallback_family: &str) -> CoreResult<FontMetadata> {
    if bytes.len() < 12 {
        return Err(CoreError::InvalidInput("font file too small".to_string()));
    }

    if &bytes[0..4] == b"wOF2" {
        return parse_woff2_metadata(bytes, fallback_family);
    }

    let face = ttf_parser::Face::parse(bytes, 0)
        .map_err(|e| CoreError::InvalidInput(format!("invalid SFNT font: {e}")))?;

    let (family, style) = extract_names_from_iter(face.names().into_iter());
    let font_family = family.unwrap_or_else(|| fallback_family.to_string());
    let font_style = style.unwrap_or_else(|| derive_style_from_face(&face));

    Ok(FontMetadata {
        font_family,
        font_style,
    })
}

fn parse_woff2_metadata(bytes: &[u8], fallback_family: &str) -> CoreResult<FontMetadata> {
    if bytes.len() < 48 {
        return Err(CoreError::InvalidInput("truncated WOFF2 header".to_string()));
    }
    let num_tables = u16::from_be_bytes([bytes[12], bytes[13]]) as usize;
    let total_compressed_size =
        u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]) as usize;
    if num_tables == 0 || num_tables > 256 {
        return Err(CoreError::InvalidInput(format!(
            "invalid WOFF2 numTables: {num_tables}"
        )));
    }

    let mut pos = 48usize;
    let mut stream_offset = 0usize;
    let mut name_range: Option<(usize, usize)> = None;
    let mut os2_range: Option<(usize, usize)> = None;

    for _ in 0..num_tables {
        if pos >= bytes.len() {
            return Err(CoreError::InvalidInput(
                "truncated WOFF2 table directory".to_string(),
            ));
        }
        let flags = bytes[pos];
        pos += 1;

        let tag_idx = (flags & 0x3F) as usize;
        let transform_version = (flags >> 6) & 0x03;

        let tag: [u8; 4] = if tag_idx == 63 {
            if pos + 4 > bytes.len() {
                return Err(CoreError::InvalidInput(
                    "truncated custom WOFF2 tag".to_string(),
                ));
            }
            let t = [bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]];
            pos += 4;
            t
        } else {
            *WOFF2_KNOWN_TAGS[tag_idx]
        };

        let orig_length = read_uint_base128(bytes, &mut pos)? as usize;

        // Per W3C WOFF2 spec: for glyf/loca, transformVersion 0 IS transformed (has transformLength);
        // for all other tables, transformVersion != 0 has transformLength.
        let is_glyf_or_loca = &tag == b"glyf" || &tag == b"loca";
        let has_transform_len = if is_glyf_or_loca {
            transform_version == 0
        } else {
            transform_version != 0
        };

        let stored_len = if has_transform_len {
            read_uint_base128(bytes, &mut pos)? as usize
        } else {
            orig_length
        };

        if &tag == b"name" && transform_version == 0 {
            name_range = Some((stream_offset, stored_len));
        } else if &tag == b"OS/2" && transform_version == 0 {
            os2_range = Some((stream_offset, stored_len));
        }

        stream_offset = stream_offset
            .checked_add(stored_len)
            .ok_or_else(|| CoreError::InvalidInput("WOFF2 stream offset overflow".to_string()))?;
    }

    let comp_end = pos
        .checked_add(total_compressed_size)
        .ok_or_else(|| CoreError::InvalidInput("WOFF2 compressed size overflow".to_string()))?;
    if comp_end > bytes.len() {
        return Err(CoreError::InvalidInput(
            "WOFF2 compressed stream exceeds file length".to_string(),
        ));
    }

    let compressed_slice = &bytes[pos..comp_end];
    let mut decoder = Decompressor::new(Cursor::new(compressed_slice), 4096);
    let mut decompressed = Vec::new();
    (&mut decoder)
        .take(MAX_WOFF2_DECOMPRESSED_BYTES + 1)
        .read_to_end(&mut decompressed)
        .map_err(|e| CoreError::InvalidInput(format!("WOFF2 Brotli decode failed: {e}")))?;

    if decompressed.len() as u64 > MAX_WOFF2_DECOMPRESSED_BYTES {
        return Err(CoreError::InvalidInput(
            "WOFF2 decompressed stream exceeds safety limit".to_string(),
        ));
    }

    let mut family: Option<String> = None;
    let mut style: Option<String> = None;

    if let Some((off, len)) = name_range {
        if let Some(end) = off.checked_add(len) {
            if end <= decompressed.len() {
                if let Some(name_table) = NameTable::parse(&decompressed[off..end]) {
                    let (f, s) = extract_names_from_iter(name_table.names.into_iter());
                    family = f;
                    style = s;
                }
            }
        }
    }

    if style.is_none() {
        if let Some((off, len)) = os2_range {
            if let Some(end) = off.checked_add(len) {
                if end <= decompressed.len() {
                    if let Some(os2) = Os2Table::parse(&decompressed[off..end]) {
                        style = Some(format_os2_style(os2));
                    }
                }
            }
        }
    }

    Ok(FontMetadata {
        font_family: family.unwrap_or_else(|| fallback_family.to_string()),
        font_style: style.unwrap_or_else(|| "Regular".to_string()),
    })
}

fn read_uint_base128(data: &[u8], pos: &mut usize) -> CoreResult<u32> {
    let mut accum: u32 = 0;
    for i in 0..5 {
        if *pos >= data.len() {
            return Err(CoreError::InvalidInput(
                "truncated WOFF2 UIntBase128".to_string(),
            ));
        }
        let b = data[*pos];
        *pos += 1;
        if i == 0 && b == 0x80 {
            return Err(CoreError::InvalidInput(
                "invalid leading zero in WOFF2 UIntBase128".to_string(),
            ));
        }
        if (accum & 0xFE00_0000) != 0 {
            return Err(CoreError::InvalidInput(
                "WOFF2 UIntBase128 overflow".to_string(),
            ));
        }
        accum = (accum << 7) | ((b & 0x7F) as u32);
        if (b & 0x80) == 0 {
            return Ok(accum);
        }
    }
    Err(CoreError::InvalidInput(
        "WOFF2 UIntBase128 exceeds 5 bytes".to_string(),
    ))
}

fn extract_names_from_iter<'a, I>(names: I) -> (Option<String>, Option<String>)
where
    I: Iterator<Item = ttf_parser::name::Name<'a>>,
{
    let mut typo_family: Option<String> = None;
    let mut legacy_family: Option<String> = None;
    let mut typo_style: Option<String> = None;
    let mut legacy_style: Option<String> = None;

    for n in names {
        let Some(val) = decode_name_record(&n) else {
            continue;
        };
        let trimmed = val.trim();
        if trimmed.is_empty() {
            continue;
        }
        let prefer_en = n.language_id == 0x0409 || n.language_id == 0;
        match n.name_id {
            name_id::TYPOGRAPHIC_FAMILY if typo_family.is_none() || prefer_en => {
                typo_family = Some(trimmed.to_string());
            }
            name_id::FAMILY if legacy_family.is_none() || prefer_en => {
                legacy_family = Some(trimmed.to_string());
            }
            name_id::TYPOGRAPHIC_SUBFAMILY if typo_style.is_none() || prefer_en => {
                typo_style = Some(trimmed.to_string());
            }
            name_id::SUBFAMILY if legacy_style.is_none() || prefer_en => {
                legacy_style = Some(trimmed.to_string());
            }
            _ => {}
        }
    }

    (typo_family.or(legacy_family), typo_style.or(legacy_style))
}

fn decode_name_record(name: &ttf_parser::name::Name<'_>) -> Option<String> {
    if let Some(s) = name.to_string() {
        return Some(s);
    }
    // Fallback for MacRoman ASCII records when `to_string` only handles Unicode platforms.
    if name.platform_id == ttf_parser::PlatformId::Macintosh && name.encoding_id == 0 {
        let s: String = name
            .name
            .iter()
            .filter(|&&b| b >= 0x20 && b <= 0x7E)
            .map(|&b| b as char)
            .collect();
        if !s.is_empty() {
            return Some(s);
        }
    }
    None
}

fn derive_style_from_face(face: &ttf_parser::Face<'_>) -> String {
    if let Some(os2) = face.tables().os2 {
        return format_os2_style(os2);
    }
    if face.is_bold() && face.is_italic() {
        "Bold Italic".to_string()
    } else if face.is_bold() {
        "Bold".to_string()
    } else if face.is_italic() {
        "Italic".to_string()
    } else {
        "Regular".to_string()
    }
}

fn format_os2_style(os2: Os2Table<'_>) -> String {
    let w = os2.weight().to_number();
    let base = match w {
        0..=150 => "Thin",
        151..=250 => "ExtraLight",
        251..=350 => "Light",
        351..=450 => "Regular",
        451..=550 => "Medium",
        551..=650 => "SemiBold",
        651..=750 => "Bold",
        751..=850 => "ExtraBold",
        _ => "Black",
    };
    if matches!(
        os2.style(),
        ttf_parser::Style::Italic | ttf_parser::Style::Oblique
    ) {
        if base == "Regular" {
            "Italic".to_string()
        } else {
            format!("{base} Italic")
        }
    } else {
        base.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn build_name_table_bytes(family: &str, style: &str) -> Vec<u8> {
        let fam_u16: Vec<u8> = family
            .encode_utf16()
            .flat_map(|c| c.to_be_bytes())
            .collect();
        let sty_u16: Vec<u8> = style
            .encode_utf16()
            .flat_map(|c| c.to_be_bytes())
            .collect();

        let count: u16 = 2;
        let string_offset: u16 = 6 + count * 12;
        let mut out = Vec::new();
        out.extend_from_slice(&0u16.to_be_bytes());
        out.extend_from_slice(&count.to_be_bytes());
        out.extend_from_slice(&string_offset.to_be_bytes());

        out.extend_from_slice(&3u16.to_be_bytes());
        out.extend_from_slice(&1u16.to_be_bytes());
        out.extend_from_slice(&0x0409u16.to_be_bytes());
        out.extend_from_slice(&1u16.to_be_bytes());
        out.extend_from_slice(&(fam_u16.len() as u16).to_be_bytes());
        out.extend_from_slice(&0u16.to_be_bytes());

        out.extend_from_slice(&3u16.to_be_bytes());
        out.extend_from_slice(&1u16.to_be_bytes());
        out.extend_from_slice(&0x0409u16.to_be_bytes());
        out.extend_from_slice(&2u16.to_be_bytes());
        out.extend_from_slice(&(sty_u16.len() as u16).to_be_bytes());
        out.extend_from_slice(&(fam_u16.len() as u16).to_be_bytes());

        out.extend_from_slice(&fam_u16);
        out.extend_from_slice(&sty_u16);
        out
    }

    /// Compresses raw table bytes into a real Brotli stream (Huffman + LZ77) for WOFF2 testing.
    fn brotli_compress_stream(payload: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut writer = brotli::CompressorWriter::new(&mut out, 4096, 5, 22);
            std::io::Write::write_all(&mut writer, payload).unwrap();
        }
        out
    }

    fn encode_uint_base128(mut v: u32, out: &mut Vec<u8>) {
        let mut tmp = [0u8; 5];
        let mut n = 0;
        loop {
            tmp[n] = (v & 0x7F) as u8;
            n += 1;
            v >>= 7;
            if v == 0 {
                break;
            }
        }
        for i in (0..n).rev() {
            let mut b = tmp[i];
            if i > 0 {
                b |= 0x80;
            }
            out.push(b);
        }
    }

    #[test]
    fn extracts_metadata_from_real_offline_geist_ttf() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let geist_path = manifest_dir
            .join("..")
            .join("..")
            .join("public")
            .join("fonts")
            .join("Geist-Variable.ttf");
        assert!(geist_path.is_file(), "expected offline Geist-Variable.ttf");
        let meta = extract_font_metadata(&geist_path).unwrap();
        assert!(
            meta.font_family.to_ascii_lowercase().contains("geist"),
            "unexpected family: {}",
            meta.font_family
        );
        assert!(!meta.font_style.is_empty());
    }

    #[test]
    fn decodes_woff2_brotli_and_extracts_name_table_directly() {
        let name_tbl = build_name_table_bytes("Dek Slate Sans", "SemiBold");
        let brotli_stream = brotli_compress_stream(&name_tbl);

        let mut dir_bytes = Vec::new();
        // Known tag index 5 ("name"), transformVersion 0.
        dir_bytes.push(5u8);
        encode_uint_base128(name_tbl.len() as u32, &mut dir_bytes);

        let total_len = (48 + dir_bytes.len() + brotli_stream.len()) as u32;
        let mut woff2 = Vec::with_capacity(total_len as usize);
        woff2.extend_from_slice(b"wOF2");
        woff2.extend_from_slice(&0x0001_0000u32.to_be_bytes());
        woff2.extend_from_slice(&total_len.to_be_bytes());
        woff2.extend_from_slice(&1u16.to_be_bytes());
        woff2.extend_from_slice(&0u16.to_be_bytes());
        woff2.extend_from_slice(&(name_tbl.len() as u32).to_be_bytes());
        woff2.extend_from_slice(&(brotli_stream.len() as u32).to_be_bytes());
        woff2.extend_from_slice(&[0u8; 24]);
        woff2.extend_from_slice(&dir_bytes);
        woff2.extend_from_slice(&brotli_stream);

        let meta = extract_font_metadata_bytes(&woff2, "fallback").unwrap();
        assert_eq!(meta.font_family, "Dek Slate Sans");
        assert_eq!(meta.font_style, "SemiBold");
    }

    #[test]
    fn corrupt_woff2_and_ttf_never_panic() {
        assert!(extract_font_metadata_bytes(b"wOF2\x00\x01\x00\x00truncated", "x").is_err());
        assert!(extract_font_metadata_bytes(b"not a valid font buffer at all", "x").is_err());
    }
}
