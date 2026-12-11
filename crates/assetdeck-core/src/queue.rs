use crate::audio::analyze_audio_file;
use crate::cache::CacheStore;
use crate::db::Database;
use crate::font::extract_font_metadata;
use crate::lut::{generate_lut_thumbnail, LutSampleBank};
use crate::models::{Asset, AssetKind, AssetMediaPatch, IndexStatus, LutSpace};
use crate::raw_psd::generate_raw_psd_thumbnail;
use crate::settings::FfmpegStatus;
use crate::thumb::{generate_thumbnail_for_asset, DEFAULT_THUMB_MAX_DIM};
use crate::video::extract_video_media;
use crate::xmp::generate_xmp_thumbnail;
use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::thread::{self, JoinHandle};

pub const MAX_FFMPEG_CONCURRENT: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgressEvent {
    pub state: String,
    pub scanned: usize,
    pub processed: usize,
    pub total: usize,
    pub current_folder: Option<String>,
}

pub trait QueueListener: Send + Sync + 'static {
    fn on_asset_updated(&self, asset_id: i64);
    fn on_progress(&self, progress: IndexProgressEvent);
}

pub struct NoopQueueListener;
impl QueueListener for NoopQueueListener {
    fn on_asset_updated(&self, _asset_id: i64) {}
    fn on_progress(&self, _progress: IndexProgressEvent) {}
}

struct Semaphore {
    permits: Mutex<usize>,
    cvar: Condvar,
}

impl Semaphore {
    fn new(max_permits: usize) -> Self {
        Self {
            permits: Mutex::new(max_permits.max(1)),
            cvar: Condvar::new(),
        }
    }

    fn acquire(self: &Arc<Self>) -> SemaphorePermit {
        let mut count = self.permits.lock().expect("semaphore poisoned");
        while *count == 0 {
            count = self.cvar.wait(count).expect("semaphore cvar poisoned");
        }
        *count -= 1;
        SemaphorePermit {
            sem: Arc::clone(self),
        }
    }
}

struct SemaphorePermit {
    sem: Arc<Semaphore>,
}

impl Drop for SemaphorePermit {
    fn drop(&mut self) {
        let mut count = self.sem.permits.lock().expect("semaphore poisoned");
        *count += 1;
        self.sem.cvar.notify_one();
    }
}

#[derive(Default)]
struct QueueState {
    high: VecDeque<i64>,
    low: VecDeque<i64>,
    in_high: HashSet<i64>,
    in_low: HashSet<i64>,
    in_flight: HashSet<i64>,
    total_batch: usize,
    processed_batch: usize,
    current_folder: Option<String>,
    shutdown: bool,
}

impl QueueState {
    fn enqueue_background(&mut self, ids: &[i64], folder_label: Option<String>) {
        if let Some(lbl) = folder_label {
            self.current_folder = Some(lbl);
        }
        for &id in ids {
            if self.in_flight.contains(&id)
                || self.in_high.contains(&id)
                || self.in_low.contains(&id)
            {
                continue;
            }
            self.in_low.insert(id);
            self.low.push_back(id);
            self.total_batch += 1;
        }
    }

    fn prioritize_viewport(&mut self, ids: &[i64]) {
        for &id in ids.iter().rev() {
            if self.in_flight.contains(&id) || self.in_high.contains(&id) {
                continue;
            }
            let was_in_low = self.in_low.remove(&id);
            self.in_high.insert(id);
            self.high.push_front(id);
            if !was_in_low {
                self.total_batch += 1;
            }
        }
    }

    fn pop_next(&mut self) -> Option<i64> {
        while let Some(id) = self.high.pop_front() {
            if self.in_high.remove(&id) && !self.in_flight.contains(&id) {
                self.in_flight.insert(id);
                return Some(id);
            }
        }
        while let Some(id) = self.low.pop_front() {
            if self.in_low.remove(&id) && !self.in_flight.contains(&id) {
                self.in_flight.insert(id);
                return Some(id);
            }
        }
        None
    }

    fn mark_done(&mut self, id: i64) -> IndexProgressEvent {
        self.in_flight.remove(&id);
        self.processed_batch += 1;
        let remaining = self.in_high.len() + self.in_low.len() + self.in_flight.len();
        if remaining == 0 {
            let total = self.total_batch;
            let processed = self.processed_batch;
            self.total_batch = 0;
            self.processed_batch = 0;
            let folder = self.current_folder.take();
            IndexProgressEvent {
                state: "idle".to_string(),
                scanned: total,
                processed,
                total,
                current_folder: folder,
            }
        } else {
            IndexProgressEvent {
                state: "extracting".to_string(),
                scanned: self.total_batch,
                processed: self.processed_batch,
                total: self.total_batch,
                current_folder: self.current_folder.clone(),
            }
        }
    }

    #[cfg(test)]
    fn has_pending(&self) -> bool {
        !self.in_high.is_empty() || !self.in_low.is_empty()
    }
}

/// 2-tier priority background media extraction pool (`Viewport Priority` > `Background Scan`)
/// with bounded CPU concurrency `max(1, num_cpus / 2)` and separate FFmpeg semaphore (max 2).
pub struct MediaWorkerQueue {
    state: Arc<(Mutex<QueueState>, Condvar)>,
    listener: Arc<dyn QueueListener>,
    workers: Mutex<Vec<JoinHandle<()>>>,
}

impl MediaWorkerQueue {
    pub fn start(
        db: Database,
        cache: CacheStore,
        ffmpeg_status: Arc<RwLock<FfmpegStatus>>,
        lut_samples: Arc<RwLock<LutSampleBank>>,
        listener: Arc<dyn QueueListener>,
        worker_count_override: Option<usize>,
    ) -> Self {
        let worker_count = worker_count_override.unwrap_or_else(|| {
            std::thread::available_parallelism()
                .map(|n| (n.get() / 2).max(1))
                .unwrap_or(2)
                .clamp(1, 8)
        });

        let state = Arc::new((Mutex::new(QueueState::default()), Condvar::new()));
        let ffmpeg_sem = Arc::new(Semaphore::new(MAX_FFMPEG_CONCURRENT));
        let mut handles = Vec::with_capacity(worker_count);

        for idx in 0..worker_count {
            let st = Arc::clone(&state);
            let db_c = db.clone();
            let cache_c = cache.clone();
            let ff_c = Arc::clone(&ffmpeg_status);
            let lut_c = Arc::clone(&lut_samples);
            let sem_c = Arc::clone(&ffmpeg_sem);
            let lis_c = Arc::clone(&listener);

            let handle = thread::Builder::new()
                .name(format!("assetdeck-worker-{idx}"))
                .spawn(move || {
                    worker_loop(st, db_c, cache_c, ff_c, lut_c, sem_c, lis_c);
                })
                .expect("failed to spawn media worker thread");
            handles.push(handle);
        }

        Self {
            state,
            listener,
            workers: Mutex::new(handles),
        }
    }

    pub fn enqueue_background(&self, asset_ids: &[i64], current_folder: Option<String>) {
        if asset_ids.is_empty() {
            return;
        }
        let (lock, cvar) = &*self.state;
        let snapshot = {
            let mut q = lock.lock().expect("queue mutex poisoned");
            q.enqueue_background(asset_ids, current_folder);
            IndexProgressEvent {
                state: "extracting".to_string(),
                scanned: q.total_batch,
                processed: q.processed_batch,
                total: q.total_batch,
                current_folder: q.current_folder.clone(),
            }
        };
        cvar.notify_all();
        self.listener.on_progress(snapshot);
    }

    pub fn prioritize_viewport(&self, asset_ids: &[i64]) {
        if asset_ids.is_empty() {
            return;
        }
        let (lock, cvar) = &*self.state;
        {
            let mut q = lock.lock().expect("queue mutex poisoned");
            q.prioritize_viewport(asset_ids);
        }
        cvar.notify_all();
    }

    pub fn shutdown(&self) {
        let (lock, cvar) = &*self.state;
        {
            let mut q = lock.lock().expect("queue mutex poisoned");
            q.shutdown = true;
        }
        cvar.notify_all();

        let mut workers = self.workers.lock().expect("workers mutex poisoned");
        for h in workers.drain(..) {
            let _ = h.join();
        }
    }
}

impl Drop for MediaWorkerQueue {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn worker_loop(
    state: Arc<(Mutex<QueueState>, Condvar)>,
    db: Database,
    cache: CacheStore,
    ffmpeg_status: Arc<RwLock<FfmpegStatus>>,
    lut_samples: Arc<RwLock<LutSampleBank>>,
    ffmpeg_sem: Arc<Semaphore>,
    listener: Arc<dyn QueueListener>,
) {
    let (lock, cvar) = &*state;
    loop {
        let asset_id = {
            let mut q = lock.lock().expect("queue mutex poisoned");
            loop {
                if q.shutdown {
                    return;
                }
                if let Some(id) = q.pop_next() {
                    break id;
                }
                q = cvar.wait(q).expect("queue cvar poisoned");
            }
        };

        let updated = process_single_asset(
            asset_id,
            &db,
            &cache,
            &ffmpeg_status,
            &lut_samples,
            &ffmpeg_sem,
        );

        let progress = {
            let mut q = lock.lock().expect("queue mutex poisoned");
            q.mark_done(asset_id)
        };

        if updated {
            listener.on_asset_updated(asset_id);
        }
        listener.on_progress(progress);
    }
}

fn process_single_asset(
    asset_id: i64,
    db: &Database,
    cache: &CacheStore,
    ffmpeg_status: &Arc<RwLock<FfmpegStatus>>,
    lut_samples: &Arc<RwLock<LutSampleBank>>,
    ffmpeg_sem: &Arc<Semaphore>,
) -> bool {
    let Ok(Some(asset)) = db.get_asset_by_id(asset_id) else {
        return false;
    };
    if asset.is_missing || asset.index_status == IndexStatus::Ready {
        return false;
    }

    let path = Path::new(&asset.path);
    if !path.is_file() {
        return false;
    }

    let patch = extract_for_asset(&asset, path, cache, ffmpeg_status, lut_samples, ffmpeg_sem);
    db.update_asset_media(asset.id, &patch).is_ok()
}

fn extract_for_asset(
    asset: &Asset,
    path: &Path,
    cache: &CacheStore,
    ffmpeg_status: &Arc<RwLock<FfmpegStatus>>,
    lut_samples: &Arc<RwLock<LutSampleBank>>,
    ffmpeg_sem: &Arc<Semaphore>,
) -> AssetMediaPatch {
    let key = CacheStore::compute_key(&asset.path, asset.size_bytes, asset.mtime_ms);

    match asset.kind {
        AssetKind::Image | AssetKind::Vector => {
            match generate_thumbnail_for_asset(path, asset.kind, cache, &key, DEFAULT_THUMB_MAX_DIM)
            {
                Ok(res) => AssetMediaPatch {
                    width: Some(res.width),
                    height: Some(res.height),
                    has_alpha: Some(res.has_alpha),
                    dominant_hex: res.dominant_hex,
                    thumb_key: Some(res.thumb_key),
                    colors: res.colors,
                    index_status: Some(IndexStatus::Ready),
                    error_msg: None,
                    ..Default::default()
                },
                Err(e) => error_patch(e.to_string()),
            }
        }
        AssetKind::Audio => match analyze_audio_file(path) {
            Ok(info) => {
                let mut auto_tags = Vec::new();
                let lower_rel = asset.rel_path.to_ascii_lowercase();
                if !lower_rel.contains("ambience") && !lower_rel.contains("ambient") {
                    if info.duration_ms < 15_000 {
                        auto_tags.push("sfx".to_string());
                    } else {
                        auto_tags.push("bgm".to_string());
                    }
                }
                AssetMediaPatch {
                    duration_ms: Some(info.duration_ms),
                    sample_rate: Some(info.sample_rate),
                    channels: Some(info.channels),
                    audio_bpm: info.bpm,
                    waveform_peaks: Some(info.waveform_peaks),
                    auto_tags,
                    index_status: Some(IndexStatus::Ready),
                    error_msg: None,
                    ..Default::default()
                }
            }
            Err(e) => error_patch(e.to_string()),
        },
        AssetKind::Video => {
            let ff = ffmpeg_status
                .read()
                .expect("ffmpeg status lock poisoned")
                .clone();
            if !ff.available {
                return AssetMediaPatch {
                    index_status: Some(IndexStatus::Ready),
                    error_msg: Some("FFmpeg belum terpasang".to_string()),
                    ..Default::default()
                };
            }
            let _permit = ffmpeg_sem.acquire();
            match extract_video_media(path, cache, &key, &ff) {
                Ok(v) => AssetMediaPatch {
                    width: v.width,
                    height: v.height,
                    duration_ms: v.duration_ms,
                    has_alpha: Some(v.has_alpha),
                    dominant_hex: v.dominant_hex,
                    thumb_key: v.thumb_key,
                    sprite_frames: Some(v.sprite_frames),
                    colors: v.colors,
                    index_status: Some(IndexStatus::Ready),
                    error_msg: None,
                    ..Default::default()
                },
                Err(e) => error_patch(e.to_string()),
            }
        }
        AssetKind::Lut => {
            let bank = lut_samples
                .read()
                .expect("lut samples lock poisoned")
                .clone();
            let forced_space = asset
                .lut_space
                .as_deref()
                .and_then(LutSpace::from_str_opt);
            match generate_lut_thumbnail(
                path,
                &asset.path,
                &asset.rel_path,
                asset.size_bytes,
                asset.mtime_ms,
                forced_space,
                cache,
                &bank,
            ) {
                Ok(res) => AssetMediaPatch {
                    lut_size: Some(res.lut_size),
                    lut_space: Some(res.lut_space.as_str().to_string()),
                    dominant_hex: res.dominant_hex,
                    thumb_key: Some(res.thumb_key),
                    colors: res.colors,
                    auto_tags: vec![res.lut_space.tag_name().to_string()],
                    index_status: Some(IndexStatus::Ready),
                    error_msg: None,
                    ..Default::default()
                },
                Err(e) => error_patch(e.to_string()),
            }
        }
        AssetKind::Preset => {
            let bank = lut_samples
                .read()
                .expect("lut samples lock poisoned")
                .clone();
            match generate_xmp_thumbnail(
                path,
                &asset.path,
                asset.size_bytes,
                asset.mtime_ms,
                cache,
                &bank,
            ) {
                Ok(res) => AssetMediaPatch {
                    dominant_hex: res.dominant_hex,
                    thumb_key: Some(res.thumb_key),
                    colors: res.colors,
                    auto_tags: vec!["preset-xmp".to_string()],
                    index_status: Some(IndexStatus::Ready),
                    error_msg: None,
                    ..Default::default()
                },
                Err(e) => error_patch(e.to_string()),
            }
        }
        AssetKind::Font => match extract_font_metadata(path) {
            Ok(meta) => AssetMediaPatch {
                font_family: Some(meta.font_family),
                font_style: Some(meta.font_style),
                index_status: Some(IndexStatus::Ready),
                error_msg: None,
                ..Default::default()
            },
            Err(e) => error_patch(e.to_string()),
        },
        AssetKind::Raw | AssetKind::Psd => {
            match generate_raw_psd_thumbnail(path, &asset.ext, cache, &key, DEFAULT_THUMB_MAX_DIM) {
                Ok(Some(res)) => AssetMediaPatch {
                    width: Some(res.width),
                    height: Some(res.height),
                    dominant_hex: res.dominant_hex,
                    thumb_key: Some(res.thumb_key),
                    colors: res.colors,
                    index_status: Some(IndexStatus::Ready),
                    error_msg: None,
                    ..Default::default()
                },
                Ok(None) => AssetMediaPatch {
                    index_status: Some(IndexStatus::Ready),
                    error_msg: None,
                    ..Default::default()
                },
                Err(e) => error_patch(e.to_string()),
            }
        }
    }
}

fn error_patch(msg: String) -> AssetMediaPatch {
    AssetMediaPatch {
        index_status: Some(IndexStatus::Error),
        error_msg: Some(msg),
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scanner::scan_watched_folder;
    use crate::settings::AppSettings;
    use image::RgbaImage;
    use std::fs;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{Duration, Instant};
    use tempfile::TempDir;

    #[test]
    fn queue_state_pops_viewport_priority_before_background_and_deduplicates() {
        let mut q = QueueState::default();
        q.enqueue_background(&[1, 2, 3, 4], Some("Pack".to_string()));
        q.enqueue_background(&[2, 3], None);
        assert_eq!(q.total_batch, 4);

        q.prioritize_viewport(&[4, 99]);
        assert_eq!(q.total_batch, 5);

        assert_eq!(q.pop_next(), Some(4));
        assert_eq!(q.pop_next(), Some(99));
        assert_eq!(q.pop_next(), Some(1));
        assert_eq!(q.pop_next(), Some(2));
        assert_eq!(q.pop_next(), Some(3));
        assert_eq!(q.pop_next(), None);
        assert!(!q.has_pending());
    }

    struct CountingListener {
        updated: Arc<AtomicUsize>,
        reached_idle: Arc<Mutex<bool>>,
    }
    impl QueueListener for CountingListener {
        fn on_asset_updated(&self, _asset_id: i64) {
            self.updated.fetch_add(1, Ordering::SeqCst);
        }
        fn on_progress(&self, progress: IndexProgressEvent) {
            if progress.state == "idle" {
                *self.reached_idle.lock().unwrap() = true;
            }
        }
    }

    #[test]
    fn worker_queue_extracts_images_svg_and_xmp_preset_and_emits_idle() {
        let dir = TempDir::new().unwrap();
        let src = dir.path().join("Media");
        fs::create_dir_all(&src).unwrap();

        let img = RgbaImage::from_pixel(64, 64, image::Rgba([64, 88, 129, 255]));
        img.save(src.join("one.png")).unwrap();
        fs::write(
            src.join("two.svg"),
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#0F766E"/></svg>"##,
        )
        .unwrap();
        fs::write(
            src.join("warm.xmp"),
            r#"<x:xmpmeta><rdf:RDF><rdf:Description crs:Exposure2012="+0.3" crs:Contrast2012="+15"/></rdf:RDF></x:xmpmeta>"#,
        )
        .unwrap();

        let db = Database::open(dir.path().join("q.db")).unwrap();
        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let folder = db.add_watched_folder(src.to_str().unwrap(), None).unwrap();
        scan_watched_folder(&db, folder.id).unwrap();
        let pending = db.list_pending_asset_ids(Some(folder.id)).unwrap();
        assert_eq!(pending.len(), 3);

        let updated = Arc::new(AtomicUsize::new(0));
        let reached_idle = Arc::new(Mutex::new(false));
        let listener = Arc::new(CountingListener {
            updated: Arc::clone(&updated),
            reached_idle: Arc::clone(&reached_idle),
        });

        let bank = LutSampleBank::build(&AppSettings::default()).unwrap();
        let queue = MediaWorkerQueue::start(
            db.clone(),
            cache.clone(),
            Arc::new(RwLock::new(FfmpegStatus::default())),
            Arc::new(RwLock::new(bank)),
            listener,
            Some(2),
        );
        queue.enqueue_background(&pending, Some("Media".to_string()));

        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline {
            if *reached_idle.lock().unwrap() && updated.load(Ordering::SeqCst) >= 3 {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }

        queue.shutdown();
        assert_eq!(updated.load(Ordering::SeqCst), 3);
        assert!(*reached_idle.lock().unwrap());

        for id in pending {
            let d = db.get_asset_detail(id).unwrap();
            assert_eq!(d.asset.index_status, IndexStatus::Ready);
            assert!(d.asset.thumb_key.is_some());
        }
    }
}
