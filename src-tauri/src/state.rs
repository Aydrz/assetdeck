use assetdeck_core::cache::CacheStore;
use assetdeck_core::db::Database;
use assetdeck_core::lut::{CubeLut, LutSampleBank};
use assetdeck_core::queue::{IndexProgressEvent, MediaWorkerQueue, QueueListener};
use assetdeck_core::settings::{load_settings, AppSettings, FfmpegStatus};
use assetdeck_core::video::detect_ffmpeg;
use assetdeck_core::watcher::{LibraryWatcher, WatcherDeltaEvent, WatcherListener};
use assetdeck_core::xmp::XmpPreset;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const PROGRESS_MIN_INTERVAL_MS: u64 = 250;
const UPDATED_BATCH_INTERVAL_MS: u64 = 250;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetUpdatedPayload {
    pub asset_ids: Vec<i64>,
}

struct TauriQueueListener {
    app: AppHandle,
    last_progress_emit: Mutex<Option<Instant>>,
    pending_updated: Arc<Mutex<HashSet<i64>>>,
    stop_batcher: Arc<AtomicBool>,
}

impl TauriQueueListener {
    fn new(app: AppHandle) -> Arc<Self> {
        let pending_updated: Arc<Mutex<HashSet<i64>>> = Arc::new(Mutex::new(HashSet::new()));
        let stop_batcher = Arc::new(AtomicBool::new(false));

        let batch_app = app.clone();
        let batch_pending = Arc::clone(&pending_updated);
        let batch_stop = Arc::clone(&stop_batcher);

        let _ = thread::Builder::new()
            .name("assetdeck-event-batcher".to_string())
            .spawn(move || {
                while !batch_stop.load(Ordering::Relaxed) {
                    thread::sleep(Duration::from_millis(UPDATED_BATCH_INTERVAL_MS));
                    let ids: Vec<i64> = {
                        let mut set = batch_pending.lock().expect("pending_updated poisoned");
                        if set.is_empty() {
                            continue;
                        }
                        set.drain().collect()
                    };
                    let _ = batch_app.emit("asset:updated", AssetUpdatedPayload { asset_ids: ids });
                }
            });

        Arc::new(Self {
            app,
            last_progress_emit: Mutex::new(None),
            pending_updated,
            stop_batcher,
        })
    }
}

impl Drop for TauriQueueListener {
    fn drop(&mut self) {
        self.stop_batcher.store(true, Ordering::Relaxed);
    }
}

impl QueueListener for TauriQueueListener {
    fn on_asset_updated(&self, asset_id: i64) {
        let mut set = self.pending_updated.lock().expect("pending_updated poisoned");
        set.insert(asset_id);
    }

    fn on_progress(&self, progress: IndexProgressEvent) {
        let is_idle = progress.state == "idle";
        let should_emit = {
            let mut last = self.last_progress_emit.lock().expect("progress timer poisoned");
            let now = Instant::now();
            if is_idle
                || last
                    .map(|prev| {
                        now.duration_since(prev) >= Duration::from_millis(PROGRESS_MIN_INTERVAL_MS)
                    })
                    .unwrap_or(true)
            {
                *last = Some(now);
                true
            } else {
                false
            }
        };
        if should_emit {
            let _ = self.app.emit("index:progress", progress);
        }
    }
}

struct TauriWatcherListener {
    app: AppHandle,
}

impl WatcherListener for TauriWatcherListener {
    fn on_delta(&self, delta: WatcherDeltaEvent) {
        let _ = self.app.emit("watcher:delta", delta);
    }
}

#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub cache: CacheStore,
    pub data_dir: PathBuf,
    pub settings_path: PathBuf,
    pub exe_dir: Option<PathBuf>,
    pub settings: Arc<RwLock<AppSettings>>,
    pub ffmpeg_status: Arc<RwLock<FfmpegStatus>>,
    pub lut_samples: Arc<RwLock<LutSampleBank>>,
    pub lut_cache: Arc<Mutex<HashMap<i64, (i64, Arc<CubeLut>)>>>,
    pub xmp_cache: Arc<Mutex<HashMap<i64, (i64, Arc<XmpPreset>)>>>,
    pub queue: Arc<MediaWorkerQueue>,
    pub watcher: Arc<LibraryWatcher>,
    pub internal_drag_active: Arc<AtomicBool>,
}

impl AppState {
    pub fn initialize(app: AppHandle) -> Result<Self, String> {
        let data_dir = resolve_app_data_dir();
        std::fs::create_dir_all(&data_dir)
            .map_err(|e| format!("failed to create data dir {}: {e}", data_dir.display()))?;

        let db = Database::open(data_dir.join("library.db"))
            .map_err(|e| format!("failed to open SQLite library: {e}"))?;
        let cache = CacheStore::new(data_dir.join("cache"))
            .map_err(|e| format!("failed to open cache store: {e}"))?;

        let settings_path = data_dir.join("settings.json");
        let loaded_settings = load_settings(&settings_path);
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()));

        let ff_status = detect_ffmpeg(loaded_settings.ffmpeg_path.as_deref(), exe_dir.as_deref());
        let sample_bank = LutSampleBank::build(&loaded_settings)
            .map_err(|e| format!("failed to initialize LUT sample bank: {e}"))?;

        let settings = Arc::new(RwLock::new(loaded_settings));
        let ffmpeg_status = Arc::new(RwLock::new(ff_status));
        let lut_samples = Arc::new(RwLock::new(sample_bank));

        let listener = TauriQueueListener::new(app.clone());
        let queue = Arc::new(MediaWorkerQueue::start(
            db.clone(),
            cache.clone(),
            Arc::clone(&ffmpeg_status),
            Arc::clone(&lut_samples),
            listener,
            None,
        ));

        let watcher = Arc::new(
            LibraryWatcher::start(
                db.clone(),
                Arc::clone(&queue),
                Arc::new(TauriWatcherListener { app }),
            )
            .map_err(|e| format!("failed to start live watcher: {e}"))?,
        );

        if let Ok(pending) = db.list_pending_asset_ids(None) {
            if !pending.is_empty() {
                queue.enqueue_background(&pending, None);
            }
        }

        Ok(Self {
            db,
            cache,
            data_dir,
            settings_path,
            exe_dir,
            settings,
            ffmpeg_status,
            lut_samples,
            lut_cache: Arc::new(Mutex::new(HashMap::new())),
            xmp_cache: Arc::new(Mutex::new(HashMap::new())),
            queue,
            watcher,
            internal_drag_active: Arc::new(AtomicBool::new(false)),
        })
    }
}

fn resolve_app_data_dir() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        if !local_app_data.trim().is_empty() {
            return PathBuf::from(local_app_data).join("AssetDeck");
        }
    }
    std::env::temp_dir().join("AssetDeck")
}
