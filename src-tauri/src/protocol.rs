use crate::state::AppState;
use assetdeck_core::cache::CacheStore;
use assetdeck_core::models::LutSpace;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use tauri::http::{header, Method, Request, Response, StatusCode};

const MAX_RANGE_CHUNK_BYTES: u64 = 2 * 1024 * 1024;
const MAX_FULL_BODY_BYTES: u64 = 32 * 1024 * 1024;

/// Async `admedia://` (`http://admedia.localhost/`) protocol with `GET`/`HEAD`/`OPTIONS`,
/// HTTP `206 Partial Content` (2 MiB chunk), CORS for WebView2 `FontFace`, and strict allowlist.
pub async fn handle_admedia_request(state: AppState, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let method = request.method().clone();

    if method == Method::OPTIONS {
        return with_cors(Response::builder().status(StatusCode::NO_CONTENT))
            .body(Vec::new())
            .unwrap();
    }

    if method != Method::GET && method != Method::HEAD {
        return error_response(StatusCode::METHOD_NOT_ALLOWED, "method not allowed");
    }

    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let route = match parse_route(request.uri()) {
        Some(r) => r,
        None => return error_response(StatusCode::BAD_REQUEST, "invalid admedia route"),
    };

    tokio::task::spawn_blocking(move || serve_route_blocking(&state, route, method, range_header))
        .await
        .unwrap_or_else(|_| error_response(StatusCode::INTERNAL_SERVER_ERROR, "worker panicked"))
}

#[derive(Debug, PartialEq, Eq)]
enum MediaRoute {
    Thumb(String),
    Sprite(String),
    File(i64),
    LutSample {
        space: LutSpace,
        preset: Option<String>,
    },
}

fn extract_query_param(query: Option<&str>, key: &str) -> Option<String> {
    let q = query?;
    for pair in q.split('&') {
        let (k, v) = pair.split_once('=')?;
        if k.eq_ignore_ascii_case(key) && !v.trim().is_empty() {
            return Some(v.trim().to_string());
        }
    }
    None
}

fn parse_route(uri: &tauri::http::Uri) -> Option<MediaRoute> {
    let host = uri.host().unwrap_or("");
    let path_trimmed = uri.path().trim_matches('/');
    let preset = extract_query_param(uri.query(), "preset");

    if host == "lut-sample" {
        let space = match path_trimmed.to_ascii_lowercase().as_str() {
            "" | "rec709" => LutSpace::Rec709,
            "log" => LutSpace::Log,
            _ => return None,
        };
        return Some(MediaRoute::LutSample { space, preset });
    }

    if path_trimmed == "lut-sample" {
        return Some(MediaRoute::LutSample {
            space: LutSpace::Rec709,
            preset,
        });
    }
    if let Some(sub) = path_trimmed.strip_prefix("lut-sample/") {
        let space = match sub.to_ascii_lowercase().as_str() {
            "rec709" => LutSpace::Rec709,
            "log" => LutSpace::Log,
            _ => return None,
        };
        return Some(MediaRoute::LutSample { space, preset });
    }

    let (kind, param) = if matches!(host, "thumb" | "sprite" | "file") {
        (host, path_trimmed)
    } else {
        let mut parts = path_trimmed.splitn(2, '/');
        (parts.next()?, parts.next()?)
    };

    if param.contains('/') || param.contains('\\') || param.contains("..") {
        return None;
    }

    match kind {
        "thumb" if CacheStore::is_valid_key(param) => Some(MediaRoute::Thumb(param.to_string())),
        "sprite" if CacheStore::is_valid_key(param) => Some(MediaRoute::Sprite(param.to_string())),
        "file" => {
            let id: i64 = param.parse().ok()?;
            if id > 0 {
                Some(MediaRoute::File(id))
            } else {
                None
            }
        }
        _ => None,
    }
}

fn serve_route_blocking(
    state: &AppState,
    route: MediaRoute,
    method: Method,
    range_header: Option<String>,
) -> Response<Vec<u8>> {
    if let MediaRoute::LutSample { space, preset } = route {
        let jpeg = {
            let bank = state
                .lut_samples
                .read()
                .expect("lut_samples lock poisoned");
            bank.resolve(space, preset.as_deref()).preview_jpeg.clone()
        };
        let len = jpeg.len();
        let body = if method == Method::HEAD {
            Vec::new()
        } else {
            (*jpeg).clone()
        };
        return with_cors(
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "image/jpeg")
                .header(header::CONTENT_LENGTH, len.to_string())
                .header(header::CACHE_CONTROL, "no-cache"),
        )
        .body(body)
        .unwrap();
    }

    let (file_path, is_immutable): (PathBuf, bool) = match route {
        MediaRoute::Thumb(key) => match state.cache.thumb_path(&key) {
            Ok(p) => (p, true),
            Err(_) => return error_response(StatusCode::BAD_REQUEST, "invalid thumb key"),
        },
        MediaRoute::Sprite(key) => match state.cache.sprite_path(&key) {
            Ok(p) => (p, true),
            Err(_) => return error_response(StatusCode::BAD_REQUEST, "invalid sprite key"),
        },
        MediaRoute::File(asset_id) => match state.db.get_available_asset_path(asset_id) {
            Ok(Some(p)) => (PathBuf::from(p), false),
            Ok(None) => return error_response(StatusCode::NOT_FOUND, "asset not found or offline"),
            Err(_) => return error_response(StatusCode::INTERNAL_SERVER_ERROR, "db lookup failed"),
        },
        MediaRoute::LutSample { .. } => unreachable!(),
    };

    let Ok(mut file) = File::open(&file_path) else {
        return error_response(StatusCode::NOT_FOUND, "file missing on disk");
    };
    let Ok(meta) = file.metadata() else {
        return error_response(StatusCode::INTERNAL_SERVER_ERROR, "metadata unavailable");
    };
    let total_len = meta.len();
    let mime = mime_for_path(&file_path);

    let cache_control = if is_immutable {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    if let Some(raw_range) = range_header {
        let Some((start, end)) = parse_byte_range(&raw_range, total_len) else {
            return with_cors(
                Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{total_len}")),
            )
            .body(Vec::new())
            .unwrap();
        };

        let chunk_len = (end - start + 1) as usize;
        let body = if method == Method::HEAD {
            Vec::new()
        } else {
            if file.seek(SeekFrom::Start(start)).is_err() {
                return error_response(StatusCode::INTERNAL_SERVER_ERROR, "seek failed");
            }
            let mut buf = vec![0u8; chunk_len];
            if file.read_exact(&mut buf).is_err() {
                return error_response(StatusCode::INTERNAL_SERVER_ERROR, "read failed");
            }
            buf
        };

        return with_cors(
            Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CONTENT_LENGTH, chunk_len.to_string())
                .header(
                    header::CONTENT_RANGE,
                    format!("bytes {start}-{end}/{total_len}"),
                )
                .header(header::CACHE_CONTROL, cache_control),
        )
        .body(body)
        .unwrap();
    }

    if method != Method::HEAD && total_len > MAX_FULL_BODY_BYTES {
        let end = (MAX_RANGE_CHUNK_BYTES - 1).min(total_len - 1);
        let chunk_len = (end + 1) as usize;
        let mut buf = vec![0u8; chunk_len];
        if file.read_exact(&mut buf).is_err() {
            return error_response(StatusCode::INTERNAL_SERVER_ERROR, "read failed");
        }
        return with_cors(
            Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CONTENT_LENGTH, chunk_len.to_string())
                .header(header::CONTENT_RANGE, format!("bytes 0-{end}/{total_len}"))
                .header(header::CACHE_CONTROL, cache_control),
        )
        .body(buf)
        .unwrap();
    }

    let body = if method == Method::HEAD {
        Vec::new()
    } else {
        let mut buf = Vec::with_capacity(total_len.min(MAX_RANGE_CHUNK_BYTES) as usize);
        if file.read_to_end(&mut buf).is_err() {
            return error_response(StatusCode::INTERNAL_SERVER_ERROR, "read failed");
        }
        buf
    };

    with_cors(
        Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CONTENT_LENGTH, total_len.to_string())
            .header(header::CACHE_CONTROL, cache_control),
    )
    .body(body)
    .unwrap()
}

fn parse_byte_range(header_val: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = header_val.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;

    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        let end = (start + MAX_RANGE_CHUNK_BYTES - 1).min(total_len - 1);
        return Some((start, end));
    }

    let start: u64 = start_str.parse().ok()?;
    if start >= total_len {
        return None;
    }

    let end = if end_str.is_empty() {
        (start + MAX_RANGE_CHUNK_BYTES - 1).min(total_len - 1)
    } else {
        let req_end: u64 = end_str.parse().ok()?;
        if req_end < start {
            return None;
        }
        req_end
            .min(total_len - 1)
            .min(start + MAX_RANGE_CHUNK_BYTES - 1)
    };

    Some((start, end))
}

fn with_cors(builder: tauri::http::response::Builder) -> tauri::http::response::Builder {
    builder
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Range, Accept-Ranges, Content-Length",
        )
        .header(header::ACCEPT_RANGES, "bytes")
}

fn error_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    with_cors(
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8"),
    )
    .body(msg.as_bytes().to_vec())
    .unwrap()
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("webp") => "image/webp",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("bmp") => "image/bmp",
        Some("ico") => "image/x-icon",
        Some("tif") | Some("tiff") => "image/tiff",
        Some("svg") => "image/svg+xml",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("flac") => "audio/flac",
        Some("ogg") => "audio/ogg",
        Some("m4a") => "audio/mp4",
        Some("aac") => "audio/aac",
        Some("mp4") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::http::Uri;

    fn sample_hex_key() -> String {
        "a1b2c3d4".repeat(8)
    }

    #[test]
    fn parse_route_allows_valid_routes_and_blocks_traversal() {
        let key = sample_hex_key();
        let u1: Uri = format!("http://admedia.localhost/thumb/{key}").parse().unwrap();
        assert_eq!(parse_route(&u1), Some(MediaRoute::Thumb(key.clone())));

        let u2: Uri = format!("admedia://sprite/{key}").parse().unwrap();
        assert_eq!(parse_route(&u2), Some(MediaRoute::Sprite(key)));

        let u3: Uri = "http://admedia.localhost/file/42".parse().unwrap();
        assert_eq!(parse_route(&u3), Some(MediaRoute::File(42)));

        let u4: Uri = "http://admedia.localhost/lut-sample?v=12345".parse().unwrap();
        assert_eq!(
            parse_route(&u4),
            Some(MediaRoute::LutSample {
                space: LutSpace::Rec709,
                preset: None
            })
        );

        let u5: Uri = "http://admedia.localhost/lut-sample/log?preset=dusk&v=9".parse().unwrap();
        assert_eq!(
            parse_route(&u5),
            Some(MediaRoute::LutSample {
                space: LutSpace::Log,
                preset: Some("dusk".to_string())
            })
        );

        let u6: Uri = "admedia://lut-sample/rec709?preset=daylight".parse().unwrap();
        assert_eq!(
            parse_route(&u6),
            Some(MediaRoute::LutSample {
                space: LutSpace::Rec709,
                preset: Some("daylight".to_string())
            })
        );

        for bad in [
            "http://admedia.localhost/thumb/../secret",
            "http://admedia.localhost/thumb/deadbeef",
            "http://admedia.localhost/sprite/../../etc/passwd",
            "http://admedia.localhost/file/0",
            "http://admedia.localhost/file/-7",
            "http://admedia.localhost/file/notanumber",
            "http://admedia.localhost/lut-sample/invalid",
            "http://admedia.localhost/unknown/1",
        ] {
            let uri: Uri = bad.parse().unwrap();
            assert!(parse_route(&uri).is_none(), "expected rejection for {bad}");
        }
    }

    #[test]
    fn parse_byte_range_enforces_2mib_cap_suffix_and_416_bounds() {
        assert_eq!(parse_byte_range("bytes=0-0", 1000), Some((0, 0)));

        let fifty_mb = 50 * 1024 * 1024;
        assert_eq!(
            parse_byte_range("bytes=0-", fifty_mb),
            Some((0, MAX_RANGE_CHUNK_BYTES - 1))
        );

        assert_eq!(parse_byte_range("bytes=100-199", 1000), Some((100, 199)));
        assert_eq!(parse_byte_range("bytes=-256", 1000), Some((744, 999)));

        assert_eq!(parse_byte_range("bytes=1000-", 1000), None);
        assert_eq!(parse_byte_range("bytes=500-400", 1000), None);
        assert_eq!(parse_byte_range("bytes=0-0", 0), None);
        assert_eq!(parse_byte_range("bytes=-0", 1000), None);
    }
}
