use crate::drag::{copy_assets_to_clipboard_sync, start_native_drag_for_assets, DragResult};
use crate::state::AppState;
use assetdeck_core::lut::{
    load_or_build_sample_cache, parse_cube_file, render_lut_preview_jpeg,
};
use assetdeck_core::models::{
    AssetDetail, AssetKind, AssetMetaPatch, CacheStats, CollectionMutation, CollectionSummary,
    PurgeResult, RemoveSummary, ScanSummary, SearchPage, SearchQuery, TagMutation, TagSummary,
    WatchedFolder, WatchedFolderSummary,
};
use assetdeck_core::path_util::normalize_path_str;
use assetdeck_core::scanner::scan_watched_folder;
use assetdeck_core::settings::{save_settings_atomic, AppSettings, AppSettingsResponse};
use assetdeck_core::video::detect_ffmpeg;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, State};

const MAX_CACHED_PARSED_LUTS: usize = 32;

#[tauri::command]
pub async fn add_watched_folder(
    state: State<'_, AppState>,
    path: String,
    label: Option<String>,
) -> Result<WatchedFolder, String> {
    if state
        .internal_drag_active
        .load(std::sync::atomic::Ordering::SeqCst)
    {
        return Err("operasi drag internal sedang berlangsung".to_string());
    }
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let clean = normalize_path_str(&path);
        if Path::new(&clean).is_file() {
            return Err("pilih folder, bukan berkas tunggal".to_string());
        }
        let folder = st
            .db
            .add_watched_folder(&clean, label)
            .map_err(|e| e.to_string())?;
        let _ = scan_watched_folder(&st.db, folder.id);
        let _ = st.watcher.sync_folders();
        if let Ok(pending) = st.db.list_pending_asset_ids(Some(folder.id)) {
            st.queue
                .enqueue_background(&pending, Some(folder.label.clone()));
        }
        Ok(folder)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn remove_watched_folder(
    state: State<'_, AppState>,
    folder_id: i64,
) -> Result<RemoveSummary, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let summary = st
            .db
            .remove_watched_folder(folder_id)
            .map_err(|e| e.to_string())?;
        let _ = st.watcher.sync_folders();
        Ok(summary)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn list_watched_folders(
    state: State<'_, AppState>,
) -> Result<Vec<WatchedFolderSummary>, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_watched_folders().map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn trigger_rescan(
    state: State<'_, AppState>,
    folder_id: Option<i64>,
) -> Result<Vec<ScanSummary>, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let targets: Vec<(i64, String)> = match folder_id {
            Some(id) => {
                let f = st.db.get_watched_folder(id).map_err(|e| e.to_string())?;
                vec![(f.id, f.label)]
            }
            None => st
                .db
                .list_watched_folders()
                .map_err(|e| e.to_string())?
                .into_iter()
                .map(|f| (f.id, f.label))
                .collect(),
        };
        let mut results = Vec::with_capacity(targets.len());
        for (id, label) in targets {
            let summary = scan_watched_folder(&st.db, id).map_err(|e| e.to_string())?;
            if let Ok(pending) = st.db.list_pending_asset_ids(Some(id)) {
                st.queue.enqueue_background(&pending, Some(label));
            }
            results.push(summary);
        }
        Ok(results)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn search_assets(
    state: State<'_, AppState>,
    query: SearchQuery,
) -> Result<SearchPage, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.search_assets(&query).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn get_asset_detail(
    state: State<'_, AppState>,
    asset_id: i64,
) -> Result<AssetDetail, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.get_asset_detail(asset_id).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn prioritize_thumbnails(
    state: State<'_, AppState>,
    asset_ids: Vec<i64>,
) -> Result<(), String> {
    state.queue.prioritize_viewport(&asset_ids);
    Ok(())
}

#[tauri::command]
pub async fn reextract_asset(
    state: State<'_, AppState>,
    asset_id: i64,
) -> Result<(), String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        if st.db.reset_asset_pending(asset_id).map_err(|e| e.to_string())? {
            st.queue.prioritize_viewport(&[asset_id]);
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn preview_lut(
    state: State<'_, AppState>,
    asset_id: i64,
    sample_path: Option<String>,
    intensity: f32,
) -> Result<tauri::ipc::Response, String> {
    let st = state.inner().clone();
    let jpeg_bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let asset = st
            .db
            .get_asset_by_id(asset_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("asset {asset_id} not found"))?;
        if asset.kind != AssetKind::Lut || asset.is_missing {
            return Err("asset is not an available 3D LUT".to_string());
        }

        let cached_lut = {
            let map = st.lut_cache.lock().expect("lut_cache mutex poisoned");
            map.get(&asset_id)
                .filter(|(mtime, _)| *mtime == asset.mtime_ms)
                .map(|(_, lut)| Arc::clone(lut))
        };

        let lut = match cached_lut {
            Some(l) => l,
            None => {
                let parsed =
                    Arc::new(parse_cube_file(Path::new(&asset.path)).map_err(|e| e.to_string())?);
                let mut map = st.lut_cache.lock().expect("lut_cache mutex poisoned");
                if map.len() >= MAX_CACHED_PARSED_LUTS {
                    map.clear();
                }
                map.insert(asset_id, (asset.mtime_ms, Arc::clone(&parsed)));
                parsed
            }
        };

        let custom_clean = sample_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let preview_rgb = if let Some(custom) = custom_clean {
            let tmp = load_or_build_sample_cache(st.cache.root(), Some(custom))
                .map_err(|e| e.to_string())?;
            tmp.preview_720
        } else {
            st.lut_sample
                .read()
                .expect("lut_sample lock poisoned")
                .preview_720
                .clone()
        };

        render_lut_preview_jpeg(&lut, &preview_rgb, intensity).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))??;

    Ok(tauri::ipc::Response::new(jpeg_bytes))
}

#[tauri::command]
pub async fn list_tags(state: State<'_, AppState>) -> Result<Vec<TagSummary>, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_tags().map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn mutate_tags(
    state: State<'_, AppState>,
    req: TagMutation,
) -> Result<Vec<TagSummary>, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.mutate_tags(req).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn list_collections(
    state: State<'_, AppState>,
) -> Result<Vec<CollectionSummary>, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_collections().map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn mutate_collections(
    state: State<'_, AppState>,
    req: CollectionMutation,
) -> Result<Vec<CollectionSummary>, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.mutate_collections(req).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn update_asset_meta(
    state: State<'_, AppState>,
    asset_ids: Vec<i64>,
    patch: AssetMetaPatch,
) -> Result<u64, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        db.update_asset_meta(&asset_ids, &patch)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn start_native_drag(
    app: AppHandle,
    state: State<'_, AppState>,
    asset_ids: Vec<i64>,
) -> Result<DragResult, String> {
    start_native_drag_for_assets(&app, state.inner(), asset_ids).await
}

#[tauri::command]
pub async fn copy_assets_to_clipboard(
    state: State<'_, AppState>,
    asset_ids: Vec<i64>,
) -> Result<u64, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || copy_assets_to_clipboard_sync(&st, &asset_ids))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn reveal_in_explorer(
    state: State<'_, AppState>,
    asset_id: i64,
) -> Result<(), String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let path = db
            .get_available_asset_path(asset_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "berkas tidak ditemukan atau sedang luring".to_string())?;
        let clean = normalize_path_str(&path);
        if !Path::new(&clean).exists() {
            return Err("berkas tidak ada di disk".to_string());
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let escaped = clean.replace('"', "");
            Command::new("explorer.exe")
                .raw_arg(format!("/select,\"{escaped}\""))
                .spawn()
                .map_err(|e| format!("gagal membuka Explorer: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn open_default_app(
    state: State<'_, AppState>,
    asset_id: i64,
) -> Result<(), String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let path = db
            .get_available_asset_path(asset_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "berkas tidak ditemukan atau sedang luring".to_string())?;
        let clean = normalize_path_str(&path);
        if !Path::new(&clean).is_file() {
            return Err("berkas tidak ada di disk".to_string());
        }
        #[cfg(windows)]
        {
            win32_shell::open_file_default(&clean)?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn get_cache_stats(state: State<'_, AppState>) -> Result<CacheStats, String> {
    let cache = state.cache.clone();
    tokio::task::spawn_blocking(move || cache.stats().map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn purge_orphan_cache(state: State<'_, AppState>) -> Result<PurgeResult, String> {
    let db = state.db.clone();
    let cache = state.cache.clone();
    tokio::task::spawn_blocking(move || {
        let active = db.active_thumb_keys().map_err(|e| e.to_string())?;
        cache.purge_orphans(&active).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettingsResponse, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let settings = st.settings.read().expect("settings lock poisoned").clone();
        let ffmpeg_status = detect_ffmpeg(settings.ffmpeg_path.as_deref(), st.exe_dir.as_deref());
        *st.ffmpeg_status.write().expect("ffmpeg lock poisoned") = ffmpeg_status.clone();
        Ok(AppSettingsResponse {
            settings,
            ffmpeg_status,
        })
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettingsResponse, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let prev_lut_sample = st
            .settings
            .read()
            .expect("settings lock poisoned")
            .lut_sample_path
            .clone();
        let prev_ffmpeg_available = st
            .ffmpeg_status
            .read()
            .expect("ffmpeg lock poisoned")
            .available;

        save_settings_atomic(&st.settings_path, &settings).map_err(|e| e.to_string())?;
        let reloaded = assetdeck_core::settings::load_settings(&st.settings_path);
        *st.settings.write().expect("settings lock poisoned") = reloaded.clone();

        let ffmpeg_status = detect_ffmpeg(reloaded.ffmpeg_path.as_deref(), st.exe_dir.as_deref());
        *st.ffmpeg_status.write().expect("ffmpeg lock poisoned") = ffmpeg_status.clone();

        if !prev_ffmpeg_available && ffmpeg_status.available {
            if let Ok(video_ids) = st.db.reset_unextracted_videos_pending() {
                st.queue.enqueue_background(&video_ids, None);
            }
        }

        if prev_lut_sample != reloaded.lut_sample_path {
            if let Ok(new_sample) =
                load_or_build_sample_cache(st.cache.root(), reloaded.lut_sample_path.as_deref())
            {
                *st.lut_sample.write().expect("lut_sample lock poisoned") = new_sample;
                if let Ok(lut_ids) = st.db.reset_lut_assets_pending() {
                    st.queue.enqueue_background(&lut_ids, None);
                }
            }
        }

        Ok(AppSettingsResponse {
            settings: reloaded,
            ffmpeg_status,
        })
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn pick_folder_dialog() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        Ok(rfd::FileDialog::new()
            .set_title("Pilih Folder Aset")
            .pick_folder()
            .map(|p| assetdeck_core::path_util::normalize_windows_path(&p)))
    })
    .await
    .map_err(|e| format!("dialog task error: {e}"))?
}

#[tauri::command]
pub async fn pick_file_dialog(
    title: Option<String>,
    extensions: Option<Vec<String>>,
) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let mut dlg = rfd::FileDialog::new()
            .set_title(title.as_deref().unwrap_or("Pilih Berkas"));
        if let Some(exts) = extensions.as_ref().filter(|e| !e.is_empty()) {
            let ext_refs: Vec<&str> = exts.iter().map(String::as_str).collect();
            dlg = dlg.add_filter("Berkas Didukung", &ext_refs);
        }
        Ok(dlg
            .pick_file()
            .map(|p| assetdeck_core::path_util::normalize_windows_path(&p)))
    })
    .await
    .map_err(|e| format!("dialog task error: {e}"))?
}

#[cfg(windows)]
mod win32_shell {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    const SW_SHOWNORMAL: i32 = 1;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    pub fn open_file_default(path: &str) -> Result<(), String> {
        let verb: Vec<u16> = "open\0".encode_utf16().collect();
        let file: Vec<u16> = std::ffi::OsStr::new(path)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let res = unsafe {
            ShellExecuteW(
                ptr::null_mut(),
                verb.as_ptr(),
                file.as_ptr(),
                ptr::null(),
                ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if res <= 32 {
            Err(format!("gagal membuka berkas dengan aplikasi bawaan (code {res})"))
        } else {
            Ok(())
        }
    }
}
