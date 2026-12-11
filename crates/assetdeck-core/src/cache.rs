use crate::models::{CacheStats, PurgeResult};
use crate::{CoreError, CoreResult};
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone)]
pub struct CacheStore {
    root: PathBuf,
}

impl CacheStore {
    pub fn new(root: impl Into<PathBuf>) -> CoreResult<Self> {
        let root = root.into();
        fs::create_dir_all(root.join("thumbs"))?;
        fs::create_dir_all(root.join("sprites"))?;
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn thumbs_dir(&self) -> PathBuf {
        self.root.join("thumbs")
    }

    pub fn sprites_dir(&self) -> PathBuf {
        self.root.join("sprites")
    }

    /// Computes a deterministic 64-char hex BLAKE3 key from normalized path, size, and mtime.
    pub fn compute_key(normalized_path: &str, size_bytes: i64, mtime_ms: i64) -> String {
        let mut hasher = blake3::Hasher::new();
        hasher.update(normalized_path.as_bytes());
        hasher.update(b"\0");
        hasher.update(&size_bytes.to_le_bytes());
        hasher.update(&mtime_ms.to_le_bytes());
        hasher.finalize().to_hex().to_string()
    }

    /// Variant for LUT thumbnails that invalidates automatically when the sample image changes.
    pub fn compute_lut_key(
        normalized_path: &str,
        size_bytes: i64,
        mtime_ms: i64,
        sample_hash: &str,
    ) -> String {
        let mut hasher = blake3::Hasher::new();
        hasher.update(normalized_path.as_bytes());
        hasher.update(b"\0");
        hasher.update(&size_bytes.to_le_bytes());
        hasher.update(&mtime_ms.to_le_bytes());
        hasher.update(b"\0");
        hasher.update(sample_hash.as_bytes());
        hasher.finalize().to_hex().to_string()
    }

    pub fn is_valid_key(key: &str) -> bool {
        key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit())
    }

    pub fn thumb_path(&self, key: &str) -> CoreResult<PathBuf> {
        if !Self::is_valid_key(key) {
            return Err(CoreError::InvalidInput(format!("invalid cache key: {key}")));
        }
        Ok(self.thumbs_dir().join(format!("{key}.webp")))
    }

    pub fn sprite_path(&self, key: &str) -> CoreResult<PathBuf> {
        if !Self::is_valid_key(key) {
            return Err(CoreError::InvalidInput(format!("invalid cache key: {key}")));
        }
        Ok(self.sprites_dir().join(format!("{key}.webp")))
    }

    pub fn write_thumb_atomic(&self, key: &str, bytes: &[u8]) -> CoreResult<PathBuf> {
        let target = self.thumb_path(key)?;
        write_bytes_atomic(&target, bytes)?;
        Ok(target)
    }

    pub fn write_sprite_atomic(&self, key: &str, bytes: &[u8]) -> CoreResult<PathBuf> {
        let target = self.sprite_path(key)?;
        write_bytes_atomic(&target, bytes)?;
        Ok(target)
    }

    pub fn stats(&self) -> CoreResult<CacheStats> {
        let (thumb_count, thumb_bytes) = dir_stats(&self.thumbs_dir())?;
        let (sprite_count, sprite_bytes) = dir_stats(&self.sprites_dir())?;
        Ok(CacheStats {
            thumb_count,
            sprite_count,
            total_bytes: thumb_bytes + sprite_bytes,
        })
    }

    /// Removes cache files (and stale .assetdeck.tmp files) whose key is not in `active_keys`.
    pub fn purge_orphans(&self, active_keys: &HashSet<String>) -> CoreResult<PurgeResult> {
        let mut removed_files = 0usize;
        let mut freed_bytes = 0u64;

        for dir in [self.thumbs_dir(), self.sprites_dir()] {
            if !dir.is_dir() {
                continue;
            }
            for entry in fs::read_dir(&dir)? {
                let entry = entry?;
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let fname = match path.file_name().and_then(|n| n.to_str()) {
                    Some(n) => n,
                    None => continue,
                };
                let is_orphan = if fname.ends_with(".assetdeck.tmp") {
                    true
                } else if let Some(stem) = fname.strip_suffix(".webp") {
                    !active_keys.contains(stem)
                } else {
                    false
                };
                if is_orphan {
                    let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                    if fs::remove_file(&path).is_ok() {
                        removed_files += 1;
                        freed_bytes += size;
                    }
                }
            }
        }

        Ok(PurgeResult {
            removed_files,
            freed_bytes,
        })
    }
}

/// Atomic file write via unique `.assetdeck.tmp` followed by rename (replace on Windows).
pub fn write_bytes_atomic(target: &Path, bytes: &[u8]) -> CoreResult<()> {
    let parent = target.parent().ok_or_else(|| {
        CoreError::InvalidInput(format!("target path has no parent: {}", target.display()))
    })?;
    fs::create_dir_all(parent)?;

    let pid = std::process::id();
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let stem = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let tmp_path = parent.join(format!("{stem}.{pid}.{seq}.assetdeck.tmp"));

    let write_res = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp_path)?;
        f.write_all(bytes)?;
        f.sync_data()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err.into());
    }

    if let Err(err) = fs::rename(&tmp_path, target) {
        if target.exists() {
            let _ = fs::remove_file(target);
            if let Err(err2) = fs::rename(&tmp_path, target) {
                let _ = fs::remove_file(&tmp_path);
                return Err(err2.into());
            }
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(err.into());
        }
    }
    Ok(())
}

fn dir_stats(dir: &Path) -> CoreResult<(usize, u64)> {
    if !dir.is_dir() {
        return Ok((0, 0));
    }
    let mut count = 0usize;
    let mut bytes = 0u64;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_file() {
            count += 1;
            bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
        }
    }
    Ok((count, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn compute_key_is_deterministic_and_64_hex() {
        let k1 = CacheStore::compute_key(r"D:\Aset\logo.png", 1024, 1700000000000);
        let k2 = CacheStore::compute_key(r"D:\Aset\logo.png", 1024, 1700000000000);
        let k3 = CacheStore::compute_key(r"D:\Aset\logo.png", 1025, 1700000000000);
        assert_eq!(k1, k2);
        assert_ne!(k1, k3);
        assert!(CacheStore::is_valid_key(&k1));
        assert!(!CacheStore::is_valid_key("../secret"));
        assert!(!CacheStore::is_valid_key("deadbeef"));
    }

    #[test]
    fn atomic_write_stats_and_orphan_purge() {
        let dir = TempDir::new().unwrap();
        let store = CacheStore::new(dir.path()).unwrap();

        let keep_key = CacheStore::compute_key("keep.png", 10, 100);
        let orphan_key = CacheStore::compute_key("orphan.png", 20, 200);

        store.write_thumb_atomic(&keep_key, b"webp-keep").unwrap();
        store.write_thumb_atomic(&orphan_key, b"webp-orphan-bytes").unwrap();
        store.write_sprite_atomic(&orphan_key, b"sprite-orphan").unwrap();
        fs::write(store.thumbs_dir().join("leftover.assetdeck.tmp"), b"stale").unwrap();

        let before = store.stats().unwrap();
        assert_eq!(before.thumb_count, 3);
        assert_eq!(before.sprite_count, 1);

        let mut active = HashSet::new();
        active.insert(keep_key.clone());
        let purged = store.purge_orphans(&active).unwrap();
        assert_eq!(purged.removed_files, 3);
        assert!(purged.freed_bytes >= 35);

        let after = store.stats().unwrap();
        assert_eq!(after.thumb_count, 1);
        assert_eq!(after.sprite_count, 0);
        assert!(store.thumb_path(&keep_key).unwrap().is_file());
    }
}
