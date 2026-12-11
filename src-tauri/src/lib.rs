pub mod commands;
pub mod drag;
pub mod protocol;
pub mod state;

use crate::protocol::handle_admedia_request;
use crate::state::AppState;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_state = AppState::initialize(app.handle().clone())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            app.manage(app_state);
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("admedia", |ctx, request, responder| {
            let state = ctx.app_handle().state::<AppState>().inner().clone();
            tauri::async_runtime::spawn(async move {
                let response = handle_admedia_request(state, request).await;
                responder.respond(response);
            });
        })
        .invoke_handler(tauri::generate_handler![
            commands::add_watched_folder,
            commands::remove_watched_folder,
            commands::list_watched_folders,
            commands::trigger_rescan,
            commands::search_assets,
            commands::get_asset_detail,
            commands::prioritize_thumbnails,
            commands::reextract_asset,
            commands::preview_lut,
            commands::set_lut_space,
            commands::set_asset_as_lut_sample,
            commands::recheck_ffmpeg,
            commands::scaffold_structured_library,
            commands::get_category_tree,
            commands::list_folder_children,
            commands::reveal_folder_in_explorer,
            commands::plan_library_organization,
            commands::execute_library_organization,
            commands::list_undo_batches,
            commands::undo_organization_batch,
            commands::export_audio_trim,
            commands::start_native_drag_paths,
            commands::copy_paths_to_clipboard,
            commands::find_duplicates,
            commands::trash_duplicate_assets,
            commands::list_tags,
            commands::mutate_tags,
            commands::list_collections,
            commands::mutate_collections,
            commands::update_asset_meta,
            commands::start_native_drag,
            commands::copy_assets_to_clipboard,
            commands::reveal_in_explorer,
            commands::open_default_app,
            commands::get_cache_stats,
            commands::purge_orphan_cache,
            commands::get_settings,
            commands::save_settings,
            commands::pick_folder_dialog,
            commands::pick_file_dialog,
        ])
        .run(tauri::generate_context!())
        .expect("error while running AssetDeck Desktop");
}
