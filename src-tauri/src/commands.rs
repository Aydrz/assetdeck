use crate::drag::{
    copy_assets_to_clipboard_sync, copy_paths_to_clipboard_sync, start_native_drag_for_assets,
    start_native_drag_for_paths, DragResult,
};
use crate::state::{AppState, AssetUpdatedPayload};
use assetdeck_core::audio::export_audio_trim as core_export_audio_trim;
use assetdeck_core::duplicates::{
    find_duplicates as core_find_duplicates, trash_duplicate_assets as core_trash_duplicates,
};
use assetdeck_core::lut::{
    build_sample_from_path, generate_lut_thumbnail, parse_cube_file, render_lut_preview_jpeg,
    LutSampleBank,
};
use assetdeck_core::models::{
    AssetDetail, AssetKind, AssetMetaPatch, AudioTrimResult, CacheStats, CategoryTree,
    CollectionMutation, CollectionSummary, DuplicateReport, FolderListing, LutSpace,
    OrganizeExecuteRequest, OrganizeExecutionResult, OrganizePlan, OrganizePlanRequest,
    PurgeResult, RemoveSummary, ScaffoldResult, ScanSummary, SearchPage, SearchQuery, TagMutation,
    TagSummary, TrashDuplicatesResult, UndoBatchSummary, UndoExecutionResult, WatchedFolder,
    WatchedFolderSummary,
};
use assetdeck_core::organizer::{
    execute_library_organization as core_execute_org, list_undo_batches as core_list_undo,
    plan_library_organization as core_plan_org, scaffold_structured_library_dirs,
    undo_organization_batch as core_undo_batch,
};
use assetdeck_core::path_util::normalize_path_str;
use assetdeck_core::scanner::scan_watched_folder;
use assetdeck_core::settings::{
    load_settings, save_settings_atomic, AppSettings, AppSettingsResponse,
};
use assetdeck_core::video::detect_ffmpeg;
use assetdeck_core::xmp::{parse_xmp_file, render_xmp_preview_jpeg};
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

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
    sample_preset: Option<String>,
    sample_space: Option<String>,
) -> Result<tauri::ipc::Response, String> {
    let st = state.inner().clone();
    let jpeg_bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let asset = st
            .db
            .get_asset_by_id(asset_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("asset {asset_id} not found"))?;
        if asset.is_missing || !matches!(asset.kind, AssetKind::Lut | AssetKind::Preset) {
            return Err("asset is not an available LUT or XMP preset".to_string());
        }

        let effective_space = sample_space
            .as_deref()
            .and_then(LutSpace::from_str_opt)
            .or_else(|| asset.lut_space.as_deref().and_then(LutSpace::from_str_opt))
            .unwrap_or(LutSpace::Rec709);

        let custom_clean = sample_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let preview_rgb = if let Some(custom) = custom_clean {
            let tmp = build_sample_from_path(custom).map_err(|e| e.to_string())?;
            tmp.preview_720
        } else {
            let bank = st.lut_samples.read().expect("lut_samples lock poisoned");
            bank.resolve(effective_space, sample_preset.as_deref())
                .preview_720
                .clone()
        };

        match asset.kind {
            AssetKind::Lut => {
                let cached_lut = {
                    let map = st.lut_cache.lock().expect("lut_cache mutex poisoned");
                    map.get(&asset_id)
                        .filter(|(mtime, _)| *mtime == asset.mtime_ms)
                        .map(|(_, lut)| Arc::clone(lut))
                };
                let lut = match cached_lut {
                    Some(l) => l,
                    None => {
                        let parsed = Arc::new(
                            parse_cube_file(Path::new(&asset.path)).map_err(|e| e.to_string())?,
                        );
                        let mut map = st.lut_cache.lock().expect("lut_cache mutex poisoned");
                        if map.len() >= MAX_CACHED_PARSED_LUTS {
                            map.clear();
                        }
                        map.insert(asset_id, (asset.mtime_ms, Arc::clone(&parsed)));
                        parsed
                    }
                };
                render_lut_preview_jpeg(&lut, &preview_rgb, intensity).map_err(|e| e.to_string())
            }
            AssetKind::Preset => {
                let cached_xmp = {
                    let map = st.xmp_cache.lock().expect("xmp_cache mutex poisoned");
                    map.get(&asset_id)
                        .filter(|(mtime, _)| *mtime == asset.mtime_ms)
                        .map(|(_, p)| Arc::clone(p))
                };
                let preset = match cached_xmp {
                    Some(p) => p,
                    None => {
                        let parsed = Arc::new(
                            parse_xmp_file(Path::new(&asset.path)).map_err(|e| e.to_string())?,
                        );
                        let mut map = st.xmp_cache.lock().expect("xmp_cache mutex poisoned");
                        if map.len() >= MAX_CACHED_PARSED_LUTS {
                            map.clear();
                        }
                        map.insert(asset_id, (asset.mtime_ms, Arc::clone(&parsed)));
                        parsed
                    }
                };
                render_xmp_preview_jpeg(&preset, &preview_rgb, intensity)
                    .map_err(|e| e.to_string())
            }
            _ => unreachable!(),
        }
    })
    .await
    .map_err(|e| format!("task join error: {e}"))??;

    Ok(tauri::ipc::Response::new(jpeg_bytes))
}

#[tauri::command]
pub async fn set_lut_space(
    app: AppHandle,
    state: State<'_, AppState>,
    asset_id: i64,
    lut_space: LutSpace,
) -> Result<AssetDetail, String> {
    let st = state.inner().clone();
    let detail = tokio::task::spawn_blocking(move || -> Result<AssetDetail, String> {
        let asset = st
            .db
            .get_asset_by_id(asset_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("asset {asset_id} not found"))?;
        if asset.kind != AssetKind::Lut || asset.is_missing {
            return Err("aset bukan berkas LUT .cube yang tersedia".to_string());
        }

        let bank = st
            .lut_samples
            .read()
            .expect("lut_samples lock poisoned")
            .clone();
        let rendered = generate_lut_thumbnail(
            Path::new(&asset.path),
            &asset.path,
            &asset.rel_path,
            asset.size_bytes,
            asset.mtime_ms,
            Some(lut_space),
            &st.cache,
            &bank,
        )
        .map_err(|e| e.to_string())?;

        st.db
            .set_asset_lut_space_and_thumb(
                asset_id,
                lut_space,
                Some(rendered.thumb_key),
                rendered.dominant_hex,
                &rendered.colors,
            )
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))??;

    let _ = app.emit(
        "asset:updated",
        AssetUpdatedPayload {
            asset_ids: vec![asset_id],
        },
    );
    Ok(detail)
}

#[tauri::command]
pub async fn set_asset_as_lut_sample(
    state: State<'_, AppState>,
    asset_id: i64,
    space: LutSpace,
) -> Result<AppSettingsResponse, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || -> Result<AppSettingsResponse, String> {
        let asset = st
            .db
            .get_asset_by_id(asset_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("asset {asset_id} not found"))?;
        if asset.is_missing
            || !matches!(asset.kind, AssetKind::Image | AssetKind::Raw | AssetKind::Psd)
        {
            return Err("hanya foto atau berkas RAW/PSD yang dapat dijadikan sampel LUT".to_string());
        }

        let candidate_path = if build_sample_from_path(&asset.path).is_ok() {
            normalize_path_str(&asset.path)
        } else if let Some(key) = asset.thumb_key.as_deref() {
            let p = st.cache.thumb_path(key).map_err(|e| e.to_string())?;
            if build_sample_from_path(&p.to_string_lossy()).is_ok() {
                p.to_string_lossy().to_string()
            } else {
                return Err("berkas gambar tidak dapat didekode sebagai sampel LUT".to_string());
            }
        } else {
            return Err("berkas gambar tidak dapat didekode sebagai sampel LUT".to_string());
        };

        let mut next = st.settings.read().expect("settings lock poisoned").clone();
        next.lut_sample_preset = "custom".to_string();
        match space {
            LutSpace::Log => next.lut_sample_log_path = Some(candidate_path),
            LutSpace::Rec709 => {
                next.lut_sample_rec709_path = Some(candidate_path.clone());
                next.lut_sample_path = Some(candidate_path);
            }
        }
        apply_updated_settings(&st, next)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn recheck_ffmpeg(
    state: State<'_, AppState>,
    ffmpeg_dir_or_exe: Option<String>,
) -> Result<AppSettingsResponse, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let mut next = st.settings.read().expect("settings lock poisoned").clone();
        if let Some(raw) = ffmpeg_dir_or_exe {
            let trimmed = raw.trim();
            next.ffmpeg_path = if trimmed.is_empty() {
                None
            } else {
                Some(normalize_path_str(trimmed))
            };
        }
        apply_updated_settings(&st, next)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn scaffold_structured_library(
    state: State<'_, AppState>,
    base_path: String,
    folder_name: Option<String>,
) -> Result<ScaffoldResult, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let (root_path, created_dirs) =
            scaffold_structured_library_dirs(&base_path, folder_name.as_deref())
                .map_err(|e| e.to_string())?;
        let folder = st
            .db
            .add_watched_folder(&root_path, folder_name)
            .map_err(|e| e.to_string())?;
        let _ = scan_watched_folder(&st.db, folder.id);
        let _ = st.watcher.sync_folders();
        if let Ok(pending) = st.db.list_pending_asset_ids(Some(folder.id)) {
            st.queue
                .enqueue_background(&pending, Some(folder.label.clone()));
        }

        let mut next = st.settings.read().expect("settings lock poisoned").clone();
        if !next.onboarding_dismissed {
            next.onboarding_dismissed = true;
            let _ = save_settings_atomic(&st.settings_path, &next);
            *st.settings.write().expect("settings lock poisoned") = next;
        }

        Ok(ScaffoldResult {
            root_path,
            folder,
            created_dirs,
        })
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn get_category_tree(state: State<'_, AppState>) -> Result<CategoryTree, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.get_category_tree().map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn list_folder_children(
    state: State<'_, AppState>,
    folder_id: Option<i64>,
    parent_prefix: Option<String>,
    kinds: Option<Vec<AssetKind>>,
    include_missing: Option<bool>,
) -> Result<FolderListing, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        db.list_folder_children(
            folder_id,
            parent_prefix.as_deref(),
            kinds.as_deref().unwrap_or(&[]),
            include_missing.unwrap_or(false),
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn reveal_folder_in_explorer(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let clean = normalize_path_str(&path);
        let target = Path::new(&clean);
        if !target.is_dir() {
            return Err("folder tidak ditemukan di disk".to_string());
        }
        let folders = db.list_watched_folders().map_err(|e| e.to_string())?;
        let allowed = folders
            .iter()
            .any(|wf| target.starts_with(Path::new(&normalize_path_str(&wf.path))));
        if !allowed {
            return Err("folder berada di luar daftar folder pantauan".to_string());
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let escaped = clean.replace('"', "");
            Command::new("explorer.exe")
                .raw_arg(format!("\"{escaped}\""))
                .spawn()
                .map_err(|e| format!("gagal membuka Explorer: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn plan_library_organization(
    req: OrganizePlanRequest,
) -> Result<OrganizePlan, String> {
    tokio::task::spawn_blocking(move || core_plan_org(&req).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn execute_library_organization(
    state: State<'_, AppState>,
    req: OrganizeExecuteRequest,
) -> Result<OrganizeExecutionResult, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let mut result = core_execute_org(&st.data_dir, &req).map_err(|e| e.to_string())?;
        let target_clean = normalize_path_str(&req.target_root);
        if Path::new(&target_clean).is_dir() {
            if let Ok(folder) = st.db.add_watched_folder(&target_clean, None) {
                let _ = scan_watched_folder(&st.db, folder.id);
                let _ = st.watcher.sync_folders();
                if let Ok(pending) = st.db.list_pending_asset_ids(Some(folder.id)) {
                    st.queue
                        .enqueue_background(&pending, Some(folder.label.clone()));
                }
                result.target_folder_id = Some(folder.id);
            }
        }
        // Rescan all watched folders so moved-out files update cleanly.
        if let Ok(folders) = st.db.list_watched_folders() {
            for f in folders {
                if result.target_folder_id != Some(f.id) {
                    let _ = scan_watched_folder(&st.db, f.id);
                }
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn list_undo_batches(
    state: State<'_, AppState>,
) -> Result<Vec<UndoBatchSummary>, String> {
    let data_dir = state.data_dir.clone();
    tokio::task::spawn_blocking(move || core_list_undo(&data_dir).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn undo_organization_batch(
    state: State<'_, AppState>,
    batch_id: String,
) -> Result<UndoExecutionResult, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let res = core_undo_batch(&st.data_dir, &batch_id).map_err(|e| e.to_string())?;
        if let Ok(folders) = st.db.list_watched_folders() {
            for f in folders {
                let _ = scan_watched_folder(&st.db, f.id);
                if let Ok(pending) = st.db.list_pending_asset_ids(Some(f.id)) {
                    st.queue.enqueue_background(&pending, Some(f.label));
                }
            }
        }
        Ok(res)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn export_audio_trim(
    state: State<'_, AppState>,
    asset_id: i64,
    start_ms: u64,
    end_ms: u64,
) -> Result<AudioTrimResult, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let asset = st
            .db
            .get_asset_by_id(asset_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("asset {asset_id} not found"))?;
        if asset.kind != AssetKind::Audio || asset.is_missing {
            return Err("aset bukan berkas audio yang tersedia".to_string());
        }
        core_export_audio_trim(
            Path::new(&asset.path),
            st.cache.root(),
            asset_id,
            start_ms,
            end_ms,
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn start_native_drag_paths(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<DragResult, String> {
    start_native_drag_for_paths(&app, state.inner(), paths).await
}

#[tauri::command]
pub async fn copy_paths_to_clipboard(paths: Vec<String>) -> Result<u64, String> {
    tokio::task::spawn_blocking(move || copy_paths_to_clipboard_sync(&paths))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn find_duplicates(state: State<'_, AppState>) -> Result<DuplicateReport, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || core_find_duplicates(&db).map_err(|e| e.to_string()))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
pub async fn trash_duplicate_assets(
    state: State<'_, AppState>,
    asset_ids: Vec<i64>,
) -> Result<TrashDuplicatesResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        core_trash_duplicates(&db, &asset_ids).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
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
    tokio::task::spawn_blocking(move || apply_updated_settings(&st, settings))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

fn apply_updated_settings(
    st: &AppState,
    settings: AppSettings,
) -> Result<AppSettingsResponse, String> {
    let prev = st.settings.read().expect("settings lock poisoned").clone();
    let prev_ffmpeg_available = st
        .ffmpeg_status
        .read()
        .expect("ffmpeg lock poisoned")
        .available;

    save_settings_atomic(&st.settings_path, &settings).map_err(|e| e.to_string())?;
    let reloaded = load_settings(&st.settings_path);
    *st.settings.write().expect("settings lock poisoned") = reloaded.clone();

    let ffmpeg_status = detect_ffmpeg(reloaded.ffmpeg_path.as_deref(), st.exe_dir.as_deref());
    *st.ffmpeg_status.write().expect("ffmpeg lock poisoned") = ffmpeg_status.clone();

    if !prev_ffmpeg_available && ffmpeg_status.available {
        if let Ok(video_ids) = st.db.reset_unextracted_videos_pending() {
            st.queue.enqueue_background(&video_ids, None);
        }
    }

    let sample_changed = prev.lut_sample_preset != reloaded.lut_sample_preset
        || prev.lut_sample_rec709_path != reloaded.lut_sample_rec709_path
        || prev.lut_sample_log_path != reloaded.lut_sample_log_path
        || prev.lut_sample_path != reloaded.lut_sample_path;

    if sample_changed {
        if let Ok(new_bank) = LutSampleBank::build(&reloaded) {
            *st.lut_samples.write().expect("lut_samples lock poisoned") = new_bank;
            if let Ok(ids) = st.db.reset_lut_assets_pending() {
                st.queue.enqueue_background(&ids, None);
            }
        }
    }

    Ok(AppSettingsResponse {
        settings: reloaded,
        ffmpeg_status,
    })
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
        let mut dlg = rfd::FileDialog::new().set_title(title.as_deref().unwrap_or("Pilih Berkas"));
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
            Err(format!(
                "gagal membuka berkas dengan aplikasi bawaan (code {res})"
            ))
        } else {
            Ok(())
        }
    }
}
