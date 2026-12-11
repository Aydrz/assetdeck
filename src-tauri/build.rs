use std::env;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;

fn fnv1a_32(bytes: &[u8]) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for &b in bytes {
        hash ^= b as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

fn find_webview2_dll_recursive(root: &Path, arch_dir: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if let Some(found) = find_webview2_dll_recursive(&p, arch_dir) {
                return Some(found);
            }
        } else if p.file_name().and_then(|n| n.to_str()) == Some("WebView2Loader.dll")
            && p.parent()
                .and_then(|par| par.file_name())
                .and_then(|n| n.to_str())
                == Some(arch_dir)
        {
            return Some(p);
        }
    }
    None
}

fn locate_webview2_loader_dll(out_dir: &Path, arch_dir: &str) -> Option<PathBuf> {
    let mut cur = Some(out_dir);
    for _ in 0..4 {
        if let Some(dir) = cur {
            if dir.file_name().and_then(|n| n.to_str()) == Some("build") {
                if let Some(found) = find_webview2_dll_recursive(dir, arch_dir) {
                    return Some(found);
                }
            }
            cur = dir.parent();
        }
    }

    let cargo_home = env::var("CARGO_HOME")
        .map(PathBuf::from)
        .or_else(|_| env::var("USERPROFILE").map(|u| PathBuf::from(u).join(".cargo")))
        .ok()?;
    let reg_src = cargo_home.join("registry").join("src");
    if reg_src.is_dir() {
        let mut candidates = Vec::new();
        for index_dir in fs::read_dir(reg_src).ok()?.flatten() {
            if let Ok(crates) = fs::read_dir(index_dir.path()) {
                for crate_dir in crates.flatten() {
                    let name = crate_dir.file_name().to_string_lossy().to_string();
                    if name.starts_with("webview2-com-sys-") {
                        let cand = crate_dir.path().join(arch_dir).join("WebView2Loader.dll");
                        if cand.is_file() {
                            candidates.push((name, cand));
                        }
                    }
                }
            }
        }
        candidates.sort_by(|a, b| b.0.cmp(&a.0));
        if let Some((_, path)) = candidates.into_iter().next() {
            return Some(path);
        }
    }
    None
}

fn build_embedded_webview2_shim() {
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let target_env = env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if target_os != "windows" || target_env != "gnu" {
        return;
    }

    let arch_dir = match env::var("CARGO_CFG_TARGET_ARCH")
        .unwrap_or_default()
        .as_str()
    {
        "x86_64" => "x64",
        "x86" => "x86",
        "aarch64" => "arm64",
        _ => "x64",
    };

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR missing"));
    let manifest_dir =
        PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR missing"));
    let shim_c = manifest_dir.join("native").join("webview2_loader_shim.c");
    println!("cargo:rerun-if-changed={}", shim_c.display());

    let dll_path = locate_webview2_loader_dll(&out_dir, arch_dir)
        .expect("WebView2Loader.dll not found in target/build or Cargo registry");
    let dll_bytes = fs::read(&dll_path).expect("failed to read WebView2Loader.dll");
    let hash = fnv1a_32(&dll_bytes);

    let shim_dir = out_dir.join("wv2shim");
    fs::create_dir_all(&shim_dir).expect("failed to create wv2shim directory");
    let header_path = shim_dir.join("webview2_dll_bytes.h");

    let mut header = fs::File::create(&header_path).expect("failed to create webview2_dll_bytes.h");
    writeln!(header, "#pragma once").unwrap();
    writeln!(header, "#include <stddef.h>").unwrap();
    writeln!(
        header,
        "#define WEBVIEW2_LOADER_DLL_LEN {}u",
        dll_bytes.len()
    )
    .unwrap();
    writeln!(header, "#define WEBVIEW2_LOADER_DLL_HASH 0x{:08x}u", hash).unwrap();
    writeln!(header, "static const unsigned char WEBVIEW2_LOADER_DLL[] = {{").unwrap();
    for chunk in dll_bytes.chunks(16) {
        write!(header, "    ").unwrap();
        for b in chunk {
            write!(header, "0x{:02x},", b).unwrap();
        }
        writeln!(header).unwrap();
    }
    writeln!(header, "}};").unwrap();
    drop(header);

    let obj_path = shim_dir.join("webview2_loader_shim.o");
    let lib_path = shim_dir.join("libwebview2_loader_shim.a");

    let status = Command::new("gcc")
        .args([
            "-O2",
            "-Wall",
            "-Wextra",
            "-I",
            shim_dir.to_str().unwrap(),
            "-c",
            shim_c.to_str().unwrap(),
            "-o",
            obj_path.to_str().unwrap(),
        ])
        .status()
        .expect("failed to invoke gcc for webview2_loader_shim.c");
    assert!(status.success(), "compiling webview2_loader_shim.c failed");

    let ar_status = Command::new("ar")
        .args(["rcs", lib_path.to_str().unwrap(), obj_path.to_str().unwrap()])
        .status()
        .expect("failed to invoke ar for libwebview2_loader_shim.a");
    assert!(
        ar_status.success(),
        "creating libwebview2_loader_shim.a failed"
    );

    println!("cargo:rustc-link-search=native={}", shim_dir.display());
    println!("cargo:rustc-link-lib=static:+whole-archive=webview2_loader_shim");
}

fn main() {
    build_embedded_webview2_shim();
    tauri_build::build()
}
