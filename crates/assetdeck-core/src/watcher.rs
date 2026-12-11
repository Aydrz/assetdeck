use crate::db::Database;
use crate::path_util::{is_excluded_dir_name, is_temp_file_name, normalize_windows_path};
use crate::queue::MediaWorkerQueue;
use crate::scanner::scan_watched_folder;
use crate::{CoreError, CoreResult};
use notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

pub const WATCHER_DEBOUNCE_MS: u64 = 500;
const OFFLINE_POLL_INTERVAL_MS: u64 = 1500;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatcherDeltaEvent {
    pub added: usize,
    pub modified: usize,
    pub missing: usize,
}

pub trait WatcherListener: Send + Sync + 'static {
    fn on_delta(&self, delta: WatcherDeltaEvent);
}

pub struct NoopWatcherListener;
impl WatcherListener for NoopWatcherListener {
    fn on_delta(&self, _delta: WatcherDeltaEvent) {}
}

struct WatchedEntry {
    path: PathBuf,
    norm_lower: String,
    label: String,
    online: bool,
}

/// Real-time filesystem watcher across all enabled watched folders with 500 ms debounce
/// and automatic offline/online detection for removable or network drives.
pub struct LibraryWatcher {
    db: Database,
    queue: Arc<MediaWorkerQueue>,
    listener: Arc<dyn WatcherListener>,
    debouncer: Arc<Mutex<Debouncer<RecommendedWatcher>>>,
    entries: Arc<Mutex<HashMap<i64, WatchedEntry>>>,
    stop_signal: Arc<(Mutex<bool>, Condvar)>,
    health_thread: Mutex<Option<JoinHandle<()>>>,
}

impl LibraryWatcher {
    pub fn start(
        db: Database,
        queue: Arc<MediaWorkerQueue>,
        listener: Arc<dyn WatcherListener>,
    ) -> CoreResult<Self> {
        let entries: Arc<Mutex<HashMap<i64, WatchedEntry>>> = Arc::new(Mutex::new(HashMap::new()));

        let cb_db = db.clone();
        let cb_queue = Arc::clone(&queue);
        let cb_listener = Arc::clone(&listener);
        let cb_entries = Arc::clone(&entries);

        let debouncer = new_debouncer(
            Duration::from_millis(WATCHER_DEBOUNCE_MS),
            move |result: DebounceEventResult| {
                let Ok(events) = result else { return };
                handle_debounced_events(&cb_db, &cb_queue, &cb_listener, &cb_entries, &events);
            },
        )
        .map_err(|e| CoreError::InvalidInput(format!("failed to start file watcher: {e}")))?;

        let debouncer = Arc::new(Mutex::new(debouncer));
        let stop_signal = Arc::new((Mutex::new(false), Condvar::new()));

        let watcher = Self {
            db,
            queue,
            listener,
            debouncer,
            entries,
            stop_signal,
            health_thread: Mutex::new(None),
        };

        watcher.sync_folders()?;
        watcher.spawn_health_monitor();
        Ok(watcher)
    }

    /// Reconciles active OS directory watches with the current `watched_folders` table.
    pub fn sync_folders(&self) -> CoreResult<()> {
        let folders = self.db.list_watched_folders()?;
        let desired_ids: HashSet<i64> = folders
            .iter()
            .filter(|f| f.enabled)
            .map(|f| f.id)
            .collect();

        let mut map = self.entries.lock().expect("watcher entries poisoned");
        let mut debouncer = self.debouncer.lock().expect("watcher debouncer poisoned");

        let to_remove: Vec<i64> = map
            .keys()
            .copied()
            .filter(|id| !desired_ids.contains(id))
            .collect();
        for id in to_remove {
            if let Some(old) = map.remove(&id) {
                if old.online {
                    let _ = debouncer.watcher().unwatch(&old.path);
                }
            }
        }

        for folder in folders.into_iter().filter(|f| f.enabled) {
            let root = PathBuf::from(&folder.path);
            let is_online = root.is_dir();
            let norm_lower = normalize_windows_path(&root).to_ascii_lowercase();

            if let Some(existing) = map.get_mut(&folder.id) {
                existing.label = folder.label;
                if is_online && !existing.online {
                    if debouncer
                        .watcher()
                        .watch(&root, RecursiveMode::Recursive)
                        .is_ok()
                    {
                        existing.online = true;
                    }
                } else if !is_online && existing.online {
                    let _ = debouncer.watcher().unwatch(&existing.path);
                    existing.online = false;
                }
            } else {
                let watched_ok = if is_online {
                    debouncer
                        .watcher()
                        .watch(&root, RecursiveMode::Recursive)
                        .is_ok()
                } else {
                    false
                };
                map.insert(
                    folder.id,
                    WatchedEntry {
                        path: root,
                        norm_lower,
                        label: folder.label,
                        online: watched_ok,
                    },
                );
            }
        }

        Ok(())
    }

    fn spawn_health_monitor(&self) {
        let db = self.db.clone();
        let queue = Arc::clone(&self.queue);
        let listener = Arc::clone(&self.listener);
        let debouncer = Arc::clone(&self.debouncer);
        let entries = Arc::clone(&self.entries);
        let stop_signal = Arc::clone(&self.stop_signal);

        let handle = thread::Builder::new()
            .name("assetdeck-drive-monitor".to_string())
            .spawn(move || {
                let (lock, cvar) = &*stop_signal;
                loop {
                    let stopped = {
                        let guard = lock.lock().expect("stop_signal poisoned");
                        if *guard {
                            true
                        } else {
                            let (g, _) = cvar
                                .wait_timeout(guard, Duration::from_millis(OFFLINE_POLL_INTERVAL_MS))
                                .expect("stop_signal cvar poisoned");
                            *g
                        }
                    };
                    if stopped {
                        return;
                    }
                    poll_drive_transitions(&db, &queue, &listener, &debouncer, &entries);
                }
            })
            .expect("failed to spawn drive monitor thread");

        *self.health_thread.lock().expect("health_thread poisoned") = Some(handle);
    }

    pub fn shutdown(&self) {
        let (lock, cvar) = &*self.stop_signal;
        {
            let mut stopped = lock.lock().expect("stop_signal poisoned");
            *stopped = true;
        }
        cvar.notify_all();

        if let Some(handle) = self
            .health_thread
            .lock()
            .expect("health_thread poisoned")
            .take()
        {
            let _ = handle.join();
        }
    }
}

impl Drop for LibraryWatcher {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn handle_debounced_events(
    db: &Database,
    queue: &Arc<MediaWorkerQueue>,
    listener: &Arc<dyn WatcherListener>,
    entries: &Arc<Mutex<HashMap<i64, WatchedEntry>>>,
    events: &[notify_debouncer_mini::DebouncedEvent],
) {
    let mut touched: HashMap<i64, String> = HashMap::new();
    {
        let map = entries.lock().expect("watcher entries poisoned");
        for ev in events {
            if should_ignore_event_path(&ev.path) {
                continue;
            }
            let ev_norm = normalize_windows_path(&ev.path).to_ascii_lowercase();
            for (&folder_id, entry) in map.iter() {
                if path_belongs_to_folder(&ev_norm, &entry.norm_lower) {
                    touched.entry(folder_id).or_insert_with(|| entry.label.clone());
                }
            }
        }
    }

    if touched.is_empty() {
        return;
    }

    let mut delta = WatcherDeltaEvent::default();
    for (folder_id, label) in touched {
        if let Ok(summary) = scan_watched_folder(db, folder_id) {
            delta.added += summary.inserted + summary.restored;
            delta.modified += summary.updated;
            delta.missing += summary.marked_missing;
            if let Ok(pending) = db.list_pending_asset_ids(Some(folder_id)) {
                queue.enqueue_background(&pending, Some(label));
            }
        }
    }

    if delta.added > 0 || delta.modified > 0 || delta.missing > 0 {
        listener.on_delta(delta);
    }
}

fn poll_drive_transitions(
    db: &Database,
    queue: &Arc<MediaWorkerQueue>,
    listener: &Arc<dyn WatcherListener>,
    debouncer: &Arc<Mutex<Debouncer<RecommendedWatcher>>>,
    entries: &Arc<Mutex<HashMap<i64, WatchedEntry>>>,
) {
    let mut went_offline: Vec<i64> = Vec::new();
    let mut came_online: Vec<(i64, String)> = Vec::new();

    {
        let mut map = entries.lock().expect("watcher entries poisoned");
        let mut deb = debouncer.lock().expect("watcher debouncer poisoned");
        for (&folder_id, entry) in map.iter_mut() {
            let now_online = entry.path.is_dir();
            if entry.online && !now_online {
                let _ = deb.watcher().unwatch(&entry.path);
                entry.online = false;
                went_offline.push(folder_id);
            } else if !entry.online && now_online {
                if deb
                    .watcher()
                    .watch(&entry.path, RecursiveMode::Recursive)
                    .is_ok()
                {
                    entry.online = true;
                    came_online.push((folder_id, entry.label.clone()));
                }
            }
        }
    }

    let mut delta = WatcherDeltaEvent::default();
    for fid in went_offline {
        if let Ok(marked) = db.mark_folder_offline(fid) {
            delta.missing += marked;
        }
    }
    for (fid, label) in came_online {
        if let Ok(summary) = scan_watched_folder(db, fid) {
            delta.added += summary.inserted + summary.restored;
            delta.modified += summary.updated;
            delta.missing += summary.marked_missing;
            if let Ok(pending) = db.list_pending_asset_ids(Some(fid)) {
                queue.enqueue_background(&pending, Some(label));
            }
        }
    }

    if delta.added > 0 || delta.modified > 0 || delta.missing > 0 {
        listener.on_delta(delta);
    }
}

fn path_belongs_to_folder(ev_norm_lower: &str, folder_norm_lower: &str) -> bool {
    if ev_norm_lower == folder_norm_lower {
        return true;
    }
    if let Some(rest) = ev_norm_lower.strip_prefix(folder_norm_lower) {
        return rest.starts_with('\\') || rest.starts_with('/');
    }
    false
}

fn should_ignore_event_path(path: &Path) -> bool {
    for comp in path.components() {
        if let Some(name) = comp.as_os_str().to_str() {
            if is_excluded_dir_name(name) {
                return true;
            }
        }
    }
    path.file_name()
        .and_then(|n| n.to_str())
        .map(is_temp_file_name)
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cache::CacheStore;
    use crate::lut::load_or_build_sample_cache;
    use crate::models::{MissingFilter, SearchQuery};
    use crate::queue::NoopQueueListener;
    use crate::settings::FfmpegStatus;
    use std::fs;
    use std::sync::{mpsc, RwLock};
    use tempfile::TempDir;

    struct ChannelListener(Mutex<mpsc::Sender<WatcherDeltaEvent>>);
    impl WatcherListener for ChannelListener {
        fn on_delta(&self, delta: WatcherDeltaEvent) {
            let _ = self.0.lock().unwrap().send(delta);
        }
    }

    #[test]
    fn watcher_detects_create_rename_and_delete_within_2_seconds() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("WatchPack");
        fs::create_dir_all(&root).unwrap();

        let db = Database::open(dir.path().join("watch.db")).unwrap();
        let cache = CacheStore::new(dir.path().join("cache")).unwrap();
        let sample = load_or_build_sample_cache(cache.root(), None).unwrap();
        let queue = Arc::new(MediaWorkerQueue::start(
            db.clone(),
            cache,
            Arc::new(RwLock::new(FfmpegStatus::default())),
            Arc::new(RwLock::new(sample)),
            Arc::new(NoopQueueListener),
            Some(1),
        ));

        let folder = db
            .add_watched_folder(root.to_str().unwrap(), Some("WatchPack".to_string()))
            .unwrap();
        scan_watched_folder(&db, folder.id).unwrap();

        let (tx, rx) = mpsc::channel();
        let watcher = LibraryWatcher::start(
            db.clone(),
            Arc::clone(&queue),
            Arc::new(ChannelListener(Mutex::new(tx))),
        )
        .unwrap();

        let file_a = root.join("whoosh.wav");
        fs::write(&file_a, b"RIFF-test-wav").unwrap();
        let d_add = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("expected watcher delta on create within 2s");
        assert!(d_add.added >= 1);

        let avail = db
            .search_assets(&SearchQuery {
                missing_filter: MissingFilter::AvailableOnly,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(avail.total, 1);
        assert_eq!(avail.items[0].filename, "whoosh.wav");

        let file_b = root.join("impact.wav");
        fs::rename(&file_a, &file_b).unwrap();
        let d_ren = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("expected watcher delta on rename within 2s");
        assert!(d_ren.added >= 1 || d_ren.missing >= 1);

        let after_ren = db
            .search_assets(&SearchQuery {
                missing_filter: MissingFilter::AvailableOnly,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(after_ren.total, 1);
        assert_eq!(after_ren.items[0].filename, "impact.wav");

        fs::remove_file(&file_b).unwrap();
        let d_del = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("expected watcher delta on delete within 2s");
        assert!(d_del.missing >= 1);

        let missing = db
            .search_assets(&SearchQuery {
                missing_filter: MissingFilter::MissingOnly,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(missing.total, 2);

        watcher.shutdown();
        queue.shutdown();
    }
}
