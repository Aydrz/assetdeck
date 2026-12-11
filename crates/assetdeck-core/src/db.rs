use crate::models::{
    Asset, AssetColor, AssetDetail, AssetKind, AssetMediaPatch, AssetMetaPatch, Collection,
    CollectionMutation, CollectionSummary, IndexStatus, RemoveSummary, ScannedFile, Tag,
    TagMutation, TagSummary, WatchedFolder, WatchedFolderSummary,
};
use crate::path_util::normalize_path_str;
use crate::{CoreError, CoreResult};
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, Row, Transaction};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS watched_folders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    path         TEXT NOT NULL UNIQUE,
    label        TEXT NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 1,
    last_scan_at INTEGER,
    created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    folder_id      INTEGER NOT NULL REFERENCES watched_folders(id) ON DELETE CASCADE,
    path           TEXT NOT NULL UNIQUE,
    rel_path       TEXT NOT NULL,
    filename       TEXT NOT NULL,
    ext            TEXT NOT NULL,
    kind           TEXT NOT NULL CHECK (kind IN ('image','vector','raw','psd','audio','video','lut','font')),
    size_bytes     INTEGER NOT NULL,
    mtime_ms       INTEGER NOT NULL,
    width          INTEGER,
    height         INTEGER,
    duration_ms    INTEGER,
    sample_rate    INTEGER,
    channels       INTEGER,
    font_family    TEXT,
    font_style     TEXT,
    lut_size       INTEGER,
    dominant_hex   TEXT,
    thumb_key      TEXT,
    sprite_frames  INTEGER DEFAULT 0,
    waveform_peaks TEXT,
    rating         INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
    is_favorite    INTEGER NOT NULL DEFAULT 0,
    notes          TEXT NOT NULL DEFAULT '',
    is_missing     INTEGER NOT NULL DEFAULT 0,
    index_status   TEXT NOT NULL DEFAULT 'pending' CHECK (index_status IN ('pending','ready','error')),
    error_msg      TEXT,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assets_kind_missing ON assets(kind, is_missing);
CREATE INDEX IF NOT EXISTS idx_assets_folder ON assets(folder_id);
CREATE INDEX IF NOT EXISTS idx_assets_mtime ON assets(mtime_ms DESC);
CREATE INDEX IF NOT EXISTS idx_assets_duration ON assets(duration_ms);
CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(index_status);

CREATE TABLE IF NOT EXISTS asset_colors (
    asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    rank     INTEGER NOT NULL CHECK (rank BETWEEN 0 AND 4),
    hex      TEXT NOT NULL,
    lab_l    REAL NOT NULL,
    lab_a    REAL NOT NULL,
    lab_b    REAL NOT NULL,
    ratio    REAL NOT NULL,
    PRIMARY KEY (asset_id, rank)
);

CREATE INDEX IF NOT EXISTS idx_asset_colors_lab ON asset_colors(lab_l, lab_a, lab_b);

CREATE TABLE IF NOT EXISTS tags (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color_hex TEXT
);

CREATE TABLE IF NOT EXISTS asset_tags (
    asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    tag_id   INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (asset_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_asset_tags_tag ON asset_tags(tag_id);

CREATE TABLE IF NOT EXISTS collections (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    is_smart   INTEGER NOT NULL DEFAULT 0,
    query_json TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_assets (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    asset_id      INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    PRIMARY KEY (collection_id, asset_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS assets_fts USING fts5(
    filename,
    rel_path,
    tags_text,
    font_family,
    notes,
    tokenize = 'unicode61 remove_diacritics 2',
    prefix = '2 3'
);
"#;

#[derive(Clone)]
pub struct Database {
    path: PathBuf,
    writer: Arc<Mutex<Connection>>,
    readers: Pool<SqliteConnectionManager>,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> CoreResult<Self> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }

        let writer = Connection::open(&path)?;
        writer.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;
             PRAGMA temp_store = MEMORY;
             PRAGMA cache_size = -32000;",
        )?;
        writer.execute_batch(SCHEMA_SQL)?;

        let manager = SqliteConnectionManager::file(&path)
            .with_flags(OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
            .with_init(|conn| {
                conn.execute_batch(
                    "PRAGMA query_only = ON;
                     PRAGMA busy_timeout = 5000;
                     PRAGMA temp_store = MEMORY;
                     PRAGMA cache_size = -16000;",
                )
            });

        let readers = Pool::builder().max_size(4).build(manager)?;

        Ok(Self {
            path,
            writer: Arc::new(Mutex::new(writer)),
            readers,
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub(crate) fn read_conn(&self) -> CoreResult<r2d2::PooledConnection<SqliteConnectionManager>> {
        Ok(self.readers.get()?)
    }

    fn lock_writer(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.writer.lock().expect("database writer mutex poisoned")
    }

    pub fn add_watched_folder(
        &self,
        raw_path: &str,
        label: Option<String>,
    ) -> CoreResult<WatchedFolder> {
        let normalized = normalize_path_str(raw_path);
        if normalized.trim().is_empty() {
            return Err(CoreError::InvalidInput("folder path is empty".to_string()));
        }
        let derived_label = label
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .unwrap_or_else(|| {
                Path::new(&normalized)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| normalized.clone())
            });
        let now = now_ms();
        let conn = self.lock_writer();
        conn.execute(
            "INSERT INTO watched_folders(path, label, enabled, created_at)
             VALUES (?1, ?2, 1, ?3)
             ON CONFLICT(path) DO UPDATE SET label = excluded.label, enabled = 1",
            params![normalized, derived_label, now],
        )?;
        let folder = conn.query_row(
            "SELECT id, path, label, enabled, last_scan_at, created_at
             FROM watched_folders WHERE path = ?1",
            params![normalized],
            |row| {
                Ok(WatchedFolder {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    label: row.get(2)?,
                    enabled: row.get::<_, i64>(3)? != 0,
                    last_scan_at: row.get(4)?,
                    created_at: row.get(5)?,
                })
            },
        )?;
        Ok(folder)
    }

    pub fn get_watched_folder(&self, folder_id: i64) -> CoreResult<WatchedFolder> {
        let conn = self.read_conn()?;
        conn.query_row(
            "SELECT id, path, label, enabled, last_scan_at, created_at
             FROM watched_folders WHERE id = ?1",
            params![folder_id],
            |row| {
                Ok(WatchedFolder {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    label: row.get(2)?,
                    enabled: row.get::<_, i64>(3)? != 0,
                    last_scan_at: row.get(4)?,
                    created_at: row.get(5)?,
                })
            },
        )
        .optional()?
        .ok_or_else(|| CoreError::NotFound(format!("watched folder {folder_id}")))
    }

    pub fn list_watched_folders(&self) -> CoreResult<Vec<WatchedFolderSummary>> {
        let conn = self.read_conn()?;
        let mut stmt = conn.prepare(
            "SELECT wf.id, wf.path, wf.label, wf.enabled, wf.last_scan_at,
                    COUNT(a.id) AS asset_count,
                    COALESCE(SUM(CASE WHEN a.is_missing = 1 THEN 1 ELSE 0 END), 0) AS missing_count
             FROM watched_folders wf
             LEFT JOIN assets a ON a.folder_id = wf.id
             GROUP BY wf.id
             ORDER BY wf.created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            let path: String = row.get(1)?;
            Ok(WatchedFolderSummary {
                id: row.get(0)?,
                online: Path::new(&path).is_dir(),
                path,
                label: row.get(2)?,
                enabled: row.get::<_, i64>(3)? != 0,
                last_scan_at: row.get(4)?,
                asset_count: row.get(5)?,
                missing_count: row.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    /// Removes folder metadata and its FTS5 index entries in one atomic transaction.
    /// Source files on disk are NEVER modified or deleted.
    pub fn remove_watched_folder(&self, folder_id: i64) -> CoreResult<RemoveSummary> {
        let mut conn = self.lock_writer();
        let tx = conn.transaction()?;
        let removed_assets: u64 = tx.query_row(
            "SELECT COUNT(*) FROM assets WHERE folder_id = ?1",
            params![folder_id],
            |r| r.get::<_, i64>(0),
        )? as u64;

        tx.execute(
            "DELETE FROM assets_fts WHERE rowid IN (SELECT id FROM assets WHERE folder_id = ?1)",
            params![folder_id],
        )?;
        tx.execute("DELETE FROM watched_folders WHERE id = ?1", params![folder_id])?;
        tx.commit()?;

        Ok(RemoveSummary {
            folder_id,
            removed_assets,
        })
    }

    pub fn set_folder_last_scan_at(&self, folder_id: i64, timestamp_ms: i64) -> CoreResult<()> {
        let conn = self.lock_writer();
        conn.execute(
            "UPDATE watched_folders SET last_scan_at = ?1 WHERE id = ?2",
            params![timestamp_ms, folder_id],
        )?;
        Ok(())
    }

    /// Upserts scanned files in chunks of 1,000 rows per transaction,
    /// preserving curation metadata and skipping unchanged `(size_bytes, mtime_ms)` files.
    pub fn batch_upsert_scanned_files(
        &self,
        folder_id: i64,
        files: &[ScannedFile],
    ) -> CoreResult<(usize, usize, usize, usize)> {
        let mut conn = self.lock_writer();

        let mut existing: HashMap<String, (i64, i64, i64, bool)> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, path, size_bytes, mtime_ms, is_missing
                 FROM assets WHERE folder_id = ?1",
            )?;
            let rows = stmt.query_map(params![folder_id], |row| {
                Ok((
                    row.get::<_, String>(1)?,
                    (
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)? != 0,
                    ),
                ))
            })?;
            for r in rows {
                let (p, info) = r?;
                existing.insert(p, info);
            }
        }

        let now = now_ms();
        let mut inserted = 0usize;
        let mut updated = 0usize;
        let mut unchanged = 0usize;
        let mut restored = 0usize;

        for chunk in files.chunks(1000) {
            let tx = conn.transaction()?;
            {
                let mut insert_stmt = tx.prepare_cached(
                    "INSERT OR IGNORE INTO assets(
                        folder_id, path, rel_path, filename, ext, kind,
                        size_bytes, mtime_ms, is_missing, index_status, created_at, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, 'pending', ?9, ?9)",
                )?;
                let mut update_changed_stmt = tx.prepare_cached(
                    "UPDATE assets
                     SET rel_path = ?1, filename = ?2, ext = ?3, kind = ?4,
                         size_bytes = ?5, mtime_ms = ?6, is_missing = 0,
                         index_status = 'pending', error_msg = NULL, updated_at = ?7
                     WHERE id = ?8",
                )?;
                let mut restore_stmt = tx.prepare_cached(
                    "UPDATE assets SET is_missing = 0, updated_at = ?1 WHERE id = ?2",
                )?;

                for file in chunk {
                    if let Some(&(id, old_size, old_mtime, was_missing)) = existing.get(&file.path) {
                        if old_size == file.size_bytes && old_mtime == file.mtime_ms {
                            if was_missing {
                                restore_stmt.execute(params![now, id])?;
                                restored += 1;
                            } else {
                                unchanged += 1;
                            }
                        } else {
                            update_changed_stmt.execute(params![
                                file.rel_path,
                                file.filename,
                                file.ext,
                                file.kind.as_str(),
                                file.size_bytes,
                                file.mtime_ms,
                                now,
                                id
                            ])?;
                            sync_fts_row_tx(&tx, id)?;
                            updated += 1;
                            if was_missing {
                                restored += 1;
                            }
                        }
                    } else {
                        let rows_changed = insert_stmt.execute(params![
                            folder_id,
                            file.path,
                            file.rel_path,
                            file.filename,
                            file.ext,
                            file.kind.as_str(),
                            file.size_bytes,
                            file.mtime_ms,
                            now
                        ])?;
                        if rows_changed > 0 {
                            let new_id = tx.last_insert_rowid();
                            sync_fts_row_tx(&tx, new_id)?;
                            inserted += 1;
                        } else {
                            // Path already indexed under another overlapping watched folder.
                            unchanged += 1;
                        }
                    }
                }
            }
            tx.commit()?;
        }

        Ok((inserted, updated, unchanged, restored))
    }

    pub fn mark_folder_offline(&self, folder_id: i64) -> CoreResult<usize> {
        let conn = self.lock_writer();
        let now = now_ms();
        let affected = conn.execute(
            "UPDATE assets SET is_missing = 1, updated_at = ?1
             WHERE folder_id = ?2 AND is_missing = 0",
            params![now, folder_id],
        )?;
        Ok(affected)
    }

    pub fn mark_unseen_as_missing(
        &self,
        folder_id: i64,
        seen_paths: &HashSet<String>,
    ) -> CoreResult<usize> {
        let mut conn = self.lock_writer();
        let to_mark: Vec<i64> = {
            let mut stmt = conn.prepare(
                "SELECT id, path FROM assets WHERE folder_id = ?1 AND is_missing = 0",
            )?;
            let rows = stmt.query_map(params![folder_id], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })?;
            let mut ids = Vec::new();
            for r in rows {
                let (id, p) = r?;
                if !seen_paths.contains(&p) {
                    ids.push(id);
                }
            }
            ids
        };

        if to_mark.is_empty() {
            return Ok(0);
        }

        let now = now_ms();
        let tx = conn.transaction()?;
        {
            let mut stmt =
                tx.prepare_cached("UPDATE assets SET is_missing = 1, updated_at = ?1 WHERE id = ?2")?;
            for &id in &to_mark {
                stmt.execute(params![now, id])?;
            }
        }
        tx.commit()?;
        Ok(to_mark.len())
    }

    pub fn update_asset_media(&self, asset_id: i64, patch: &AssetMediaPatch) -> CoreResult<()> {
        let mut conn = self.lock_writer();
        let tx = conn.transaction()?;
        let now = now_ms();

        let waveform_json = patch
            .waveform_peaks
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;

        tx.execute(
            "UPDATE assets SET
                width = COALESCE(?1, width),
                height = COALESCE(?2, height),
                duration_ms = COALESCE(?3, duration_ms),
                sample_rate = COALESCE(?4, sample_rate),
                channels = COALESCE(?5, channels),
                font_family = COALESCE(?6, font_family),
                font_style = COALESCE(?7, font_style),
                lut_size = COALESCE(?8, lut_size),
                dominant_hex = COALESCE(?9, dominant_hex),
                thumb_key = COALESCE(?10, thumb_key),
                sprite_frames = COALESCE(?11, sprite_frames),
                waveform_peaks = COALESCE(?12, waveform_peaks),
                index_status = COALESCE(?13, index_status),
                error_msg = ?14,
                updated_at = ?15
             WHERE id = ?16",
            params![
                patch.width,
                patch.height,
                patch.duration_ms,
                patch.sample_rate,
                patch.channels,
                patch.font_family,
                patch.font_style,
                patch.lut_size,
                patch.dominant_hex,
                patch.thumb_key,
                patch.sprite_frames,
                waveform_json,
                patch.index_status.map(|s| s.as_str()),
                patch.error_msg,
                now,
                asset_id
            ],
        )?;

        if !patch.colors.is_empty() {
            tx.execute("DELETE FROM asset_colors WHERE asset_id = ?1", params![asset_id])?;
            let mut cstmt = tx.prepare_cached(
                "INSERT INTO asset_colors(asset_id, rank, hex, lab_l, lab_a, lab_b, ratio)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            for c in &patch.colors {
                cstmt.execute(params![
                    asset_id,
                    c.rank as i64,
                    c.hex,
                    c.lab_l,
                    c.lab_a,
                    c.lab_b,
                    c.ratio
                ])?;
            }
        }

        if patch.font_family.is_some() {
            sync_fts_row_tx(&tx, asset_id)?;
        }

        tx.commit()?;
        Ok(())
    }

    pub fn update_asset_meta(&self, asset_ids: &[i64], patch: &AssetMetaPatch) -> CoreResult<u64> {
        if asset_ids.is_empty() {
            return Ok(0);
        }
        if let Some(r) = patch.rating {
            if r > 5 {
                return Err(CoreError::InvalidInput("rating must be 0..=5".to_string()));
            }
        }
        let mut conn = self.lock_writer();
        let tx = conn.transaction()?;
        let now = now_ms();
        let mut updated = 0u64;

        for &id in asset_ids {
            let rows = tx.execute(
                "UPDATE assets SET
                    rating = COALESCE(?1, rating),
                    is_favorite = COALESCE(?2, is_favorite),
                    notes = COALESCE(?3, notes),
                    updated_at = ?4
                 WHERE id = ?5",
                params![
                    patch.rating.map(|r| r as i64),
                    patch.is_favorite.map(|f| if f { 1i64 } else { 0i64 }),
                    patch.notes,
                    now,
                    id
                ],
            )?;
            if rows > 0 {
                updated += rows as u64;
                if patch.notes.is_some() {
                    sync_fts_row_tx(&tx, id)?;
                }
            }
        }
        tx.commit()?;
        Ok(updated)
    }

    pub fn get_asset_detail(&self, asset_id: i64) -> CoreResult<AssetDetail> {
        let conn = self.read_conn()?;
        let asset = conn
            .query_row(
                "SELECT id, folder_id, path, rel_path, filename, ext, kind, size_bytes, mtime_ms,
                        width, height, duration_ms, sample_rate, channels, font_family, font_style,
                        lut_size, dominant_hex, thumb_key, sprite_frames, waveform_peaks,
                        rating, is_favorite, notes, is_missing, index_status, error_msg,
                        created_at, updated_at
                 FROM assets WHERE id = ?1",
                params![asset_id],
                row_to_asset,
            )
            .optional()?
            .ok_or_else(|| CoreError::NotFound(format!("asset {asset_id}")))?;

        let mut cstmt = conn.prepare(
            "SELECT rank, hex, lab_l, lab_a, lab_b, ratio
             FROM asset_colors WHERE asset_id = ?1 ORDER BY rank ASC",
        )?;
        let colors = cstmt
            .query_map(params![asset_id], |r| {
                Ok(AssetColor {
                    rank: r.get::<_, i64>(0)? as u8,
                    hex: r.get(1)?,
                    lab_l: r.get(2)?,
                    lab_a: r.get(3)?,
                    lab_b: r.get(4)?,
                    ratio: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut tstmt = conn.prepare(
            "SELECT t.id, t.name, t.color_hex
             FROM tags t
             JOIN asset_tags at ON at.tag_id = t.id
             WHERE at.asset_id = ?1
             ORDER BY t.name ASC",
        )?;
        let tags = tstmt
            .query_map(params![asset_id], |r| {
                Ok(Tag {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color_hex: r.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut col_stmt = conn.prepare(
            "SELECT c.id, c.name, c.is_smart, c.query_json, c.sort_order, c.created_at
             FROM collections c
             JOIN collection_assets ca ON ca.collection_id = c.id
             WHERE ca.asset_id = ?1
             ORDER BY c.sort_order ASC, c.name ASC",
        )?;
        let collections = col_stmt
            .query_map(params![asset_id], |r| {
                Ok(Collection {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    is_smart: r.get::<_, i64>(2)? != 0,
                    query_json: r.get(3)?,
                    sort_order: r.get(4)?,
                    created_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(AssetDetail {
            asset,
            colors,
            tags,
            collections,
        })
    }

    /// Strict allowlist lookup for `admedia://file/<asset_id>` and drag-out validation.
    pub fn get_available_asset_path(&self, asset_id: i64) -> CoreResult<Option<String>> {
        let conn = self.read_conn()?;
        let path: Option<String> = conn
            .query_row(
                "SELECT path FROM assets WHERE id = ?1 AND is_missing = 0",
                params![asset_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(path)
    }

    pub fn get_available_asset_paths(&self, asset_ids: &[i64]) -> CoreResult<Vec<(i64, String)>> {
        let conn = self.read_conn()?;
        let mut out = Vec::with_capacity(asset_ids.len());
        let mut stmt = conn.prepare("SELECT path FROM assets WHERE id = ?1 AND is_missing = 0")?;
        for &id in asset_ids {
            if let Some(p) = stmt.query_row(params![id], |r| r.get::<_, String>(0)).optional()? {
                out.push((id, p));
            }
        }
        Ok(out)
    }

    pub fn list_pending_asset_ids(&self, folder_id: Option<i64>) -> CoreResult<Vec<i64>> {
        let conn = self.read_conn()?;
        let mut out = Vec::new();
        if let Some(fid) = folder_id {
            let mut stmt = conn.prepare(
                "SELECT id FROM assets
                 WHERE folder_id = ?1 AND is_missing = 0 AND index_status = 'pending'
                 ORDER BY mtime_ms DESC",
            )?;
            for r in stmt.query_map(params![fid], |r| r.get::<_, i64>(0))? {
                out.push(r?);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id FROM assets
                 WHERE is_missing = 0 AND index_status = 'pending'
                 ORDER BY mtime_ms DESC",
            )?;
            for r in stmt.query_map([], |r| r.get::<_, i64>(0))? {
                out.push(r?);
            }
        }
        Ok(out)
    }

    pub fn get_asset_by_id(&self, asset_id: i64) -> CoreResult<Option<Asset>> {
        let conn = self.read_conn()?;
        let asset = conn
            .query_row(
                "SELECT id, folder_id, path, rel_path, filename, ext, kind, size_bytes, mtime_ms,
                        width, height, duration_ms, sample_rate, channels, font_family, font_style,
                        lut_size, dominant_hex, thumb_key, sprite_frames, waveform_peaks,
                        rating, is_favorite, notes, is_missing, index_status, error_msg,
                        created_at, updated_at
                 FROM assets WHERE id = ?1",
                params![asset_id],
                row_to_asset,
            )
            .optional()?;
        Ok(asset)
    }

    pub fn reset_asset_pending(&self, asset_id: i64) -> CoreResult<bool> {
        let conn = self.lock_writer();
        let now = now_ms();
        let rows = conn.execute(
            "UPDATE assets SET index_status = 'pending', error_msg = NULL, updated_at = ?1
             WHERE id = ?2 AND is_missing = 0",
            params![now, asset_id],
        )?;
        Ok(rows > 0)
    }

    pub fn reset_lut_assets_pending(&self) -> CoreResult<Vec<i64>> {
        let mut conn = self.lock_writer();
        let tx = conn.transaction()?;
        let now = now_ms();
        tx.execute(
            "UPDATE assets SET index_status = 'pending', thumb_key = NULL, error_msg = NULL, updated_at = ?1
             WHERE kind = 'lut' AND is_missing = 0",
            params![now],
        )?;
        let ids: Vec<i64> = {
            let mut stmt = tx.prepare(
                "SELECT id FROM assets WHERE kind = 'lut' AND is_missing = 0 ORDER BY mtime_ms DESC",
            )?;
            let rows = stmt.query_map([], |r| r.get::<_, i64>(0))?;
            let mut v = Vec::new();
            for r in rows {
                v.push(r?);
            }
            v
        };
        tx.commit()?;
        Ok(ids)
    }

    pub fn reset_unextracted_videos_pending(&self) -> CoreResult<Vec<i64>> {
        let mut conn = self.lock_writer();
        let tx = conn.transaction()?;
        let now = now_ms();
        let ids: Vec<i64> = {
            let mut stmt = tx.prepare(
                "SELECT id FROM assets
                 WHERE kind = 'video' AND thumb_key IS NULL AND is_missing = 0
                 ORDER BY mtime_ms DESC",
            )?;
            let rows = stmt.query_map([], |r| r.get::<_, i64>(0))?;
            let mut v = Vec::new();
            for r in rows {
                v.push(r?);
            }
            v
        };
        if !ids.is_empty() {
            tx.execute(
                "UPDATE assets SET index_status = 'pending', error_msg = NULL, updated_at = ?1
                 WHERE kind = 'video' AND thumb_key IS NULL AND is_missing = 0",
                params![now],
            )?;
        }
        tx.commit()?;
        Ok(ids)
    }

    pub fn active_thumb_keys(&self) -> CoreResult<HashSet<String>> {
        let conn = self.read_conn()?;
        let mut stmt = conn.prepare("SELECT thumb_key FROM assets WHERE thumb_key IS NOT NULL")?;
        let mut keys = HashSet::new();
        for r in stmt.query_map([], |r| r.get::<_, String>(0))? {
            keys.insert(r?);
        }
        Ok(keys)
    }

    pub fn list_tags(&self) -> CoreResult<Vec<TagSummary>> {
        let conn = self.read_conn()?;
        let mut stmt = conn.prepare(
            "SELECT t.id, t.name, t.color_hex, COUNT(at.asset_id) AS cnt
             FROM tags t
             LEFT JOIN asset_tags at ON at.tag_id = t.id
             GROUP BY t.id
             ORDER BY cnt DESC, t.name ASC",
        )?;
        let out = stmt
            .query_map([], |r| {
                Ok(TagSummary {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color_hex: r.get(2)?,
                    asset_count: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(out)
    }

    pub fn mutate_tags(&self, req: TagMutation) -> CoreResult<Vec<TagSummary>> {
        {
            let mut conn = self.lock_writer();
            let tx = conn.transaction()?;
            match req {
                TagMutation::Create { name, color_hex } => {
                    let clean = name.trim();
                    if clean.is_empty() {
                        return Err(CoreError::InvalidInput("tag name is empty".to_string()));
                    }
                    tx.execute(
                        "INSERT INTO tags(name, color_hex) VALUES (?1, ?2)
                         ON CONFLICT(name) DO UPDATE SET color_hex = COALESCE(excluded.color_hex, tags.color_hex)",
                        params![clean, color_hex],
                    )?;
                }
                TagMutation::Rename { tag_id, name } => {
                    let clean = name.trim();
                    if clean.is_empty() {
                        return Err(CoreError::InvalidInput("tag name is empty".to_string()));
                    }
                    tx.execute(
                        "UPDATE tags SET name = ?1 WHERE id = ?2",
                        params![clean, tag_id],
                    )?;
                    let affected_assets: Vec<i64> = {
                        let mut s =
                            tx.prepare("SELECT asset_id FROM asset_tags WHERE tag_id = ?1")?;
                        let rows = s.query_map(params![tag_id], |r| r.get(0))?;
                        let mut ids = Vec::new();
                        for r in rows {
                            ids.push(r?);
                        }
                        ids
                    };
                    for aid in affected_assets {
                        sync_fts_row_tx(&tx, aid)?;
                    }
                }
                TagMutation::Delete { tag_id } => {
                    let affected_assets: Vec<i64> = {
                        let mut s =
                            tx.prepare("SELECT asset_id FROM asset_tags WHERE tag_id = ?1")?;
                        let rows = s.query_map(params![tag_id], |r| r.get(0))?;
                        let mut ids = Vec::new();
                        for r in rows {
                            ids.push(r?);
                        }
                        ids
                    };
                    tx.execute("DELETE FROM tags WHERE id = ?1", params![tag_id])?;
                    for aid in affected_assets {
                        sync_fts_row_tx(&tx, aid)?;
                    }
                }
                TagMutation::Attach { asset_ids, tag_ids } => {
                    {
                        let mut s = tx.prepare_cached(
                            "INSERT OR IGNORE INTO asset_tags(asset_id, tag_id) VALUES (?1, ?2)",
                        )?;
                        for &aid in &asset_ids {
                            for &tid in &tag_ids {
                                s.execute(params![aid, tid])?;
                            }
                        }
                    }
                    for &aid in &asset_ids {
                        sync_fts_row_tx(&tx, aid)?;
                    }
                }
                TagMutation::Detach { asset_ids, tag_ids } => {
                    {
                        let mut s = tx.prepare_cached(
                            "DELETE FROM asset_tags WHERE asset_id = ?1 AND tag_id = ?2",
                        )?;
                        for &aid in &asset_ids {
                            for &tid in &tag_ids {
                                s.execute(params![aid, tid])?;
                            }
                        }
                    }
                    for &aid in &asset_ids {
                        sync_fts_row_tx(&tx, aid)?;
                    }
                }
            }
            tx.commit()?;
        }
        self.list_tags()
    }

    pub fn list_collections(&self) -> CoreResult<Vec<CollectionSummary>> {
        let conn = self.read_conn()?;
        let mut stmt = conn.prepare(
            "SELECT c.id, c.name, c.is_smart, c.query_json, c.sort_order, COUNT(ca.asset_id) AS cnt
             FROM collections c
             LEFT JOIN collection_assets ca ON ca.collection_id = c.id
             GROUP BY c.id
             ORDER BY c.sort_order ASC, c.created_at ASC",
        )?;
        let out = stmt
            .query_map([], |r| {
                Ok(CollectionSummary {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    is_smart: r.get::<_, i64>(2)? != 0,
                    query_json: r.get(3)?,
                    sort_order: r.get(4)?,
                    asset_count: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(out)
    }

    pub fn get_collection(&self, collection_id: i64) -> CoreResult<Collection> {
        let conn = self.read_conn()?;
        conn.query_row(
            "SELECT id, name, is_smart, query_json, sort_order, created_at
             FROM collections WHERE id = ?1",
            params![collection_id],
            |r| {
                Ok(Collection {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    is_smart: r.get::<_, i64>(2)? != 0,
                    query_json: r.get(3)?,
                    sort_order: r.get(4)?,
                    created_at: r.get(5)?,
                })
            },
        )
        .optional()?
        .ok_or_else(|| CoreError::NotFound(format!("collection {collection_id}")))
    }

    pub fn mutate_collections(&self, req: CollectionMutation) -> CoreResult<Vec<CollectionSummary>> {
        {
            let mut conn = self.lock_writer();
            let tx = conn.transaction()?;
            let now = now_ms();
            match req {
                CollectionMutation::Create {
                    name,
                    is_smart,
                    query_json,
                } => {
                    let clean = name.trim();
                    if clean.is_empty() {
                        return Err(CoreError::InvalidInput(
                            "collection name is empty".to_string(),
                        ));
                    }
                    tx.execute(
                        "INSERT INTO collections(name, is_smart, query_json, sort_order, created_at)
                         VALUES (?1, ?2, ?3, 0, ?4)",
                        params![clean, if is_smart { 1i64 } else { 0i64 }, query_json, now],
                    )?;
                }
                CollectionMutation::Rename {
                    collection_id,
                    name,
                } => {
                    let clean = name.trim();
                    if clean.is_empty() {
                        return Err(CoreError::InvalidInput(
                            "collection name is empty".to_string(),
                        ));
                    }
                    tx.execute(
                        "UPDATE collections SET name = ?1 WHERE id = ?2",
                        params![clean, collection_id],
                    )?;
                }
                CollectionMutation::UpdateSmartQuery {
                    collection_id,
                    query_json,
                } => {
                    tx.execute(
                        "UPDATE collections SET query_json = ?1 WHERE id = ?2 AND is_smart = 1",
                        params![query_json, collection_id],
                    )?;
                }
                CollectionMutation::Delete { collection_id } => {
                    tx.execute(
                        "DELETE FROM collections WHERE id = ?1",
                        params![collection_id],
                    )?;
                }
                CollectionMutation::AddAssets {
                    collection_id,
                    asset_ids,
                } => {
                    let mut s = tx.prepare_cached(
                        "INSERT OR IGNORE INTO collection_assets(collection_id, asset_id)
                         VALUES (?1, ?2)",
                    )?;
                    for &aid in &asset_ids {
                        s.execute(params![collection_id, aid])?;
                    }
                }
                CollectionMutation::RemoveAssets {
                    collection_id,
                    asset_ids,
                } => {
                    let mut s = tx.prepare_cached(
                        "DELETE FROM collection_assets WHERE collection_id = ?1 AND asset_id = ?2",
                    )?;
                    for &aid in &asset_ids {
                        s.execute(params![collection_id, aid])?;
                    }
                }
            }
            tx.commit()?;
        }
        self.list_collections()
    }
}

pub(crate) fn sync_fts_row_tx(tx: &Transaction<'_>, asset_id: i64) -> CoreResult<()> {
    tx.execute("DELETE FROM assets_fts WHERE rowid = ?1", params![asset_id])?;
    let row: Option<(String, String, Option<String>, String)> = tx
        .query_row(
            "SELECT filename, rel_path, font_family, notes FROM assets WHERE id = ?1",
            params![asset_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;

    if let Some((filename, rel_path, font_family, notes)) = row {
        let tags_text: String = tx.query_row(
            "SELECT COALESCE(GROUP_CONCAT(t.name, ' '), '')
             FROM asset_tags at JOIN tags t ON t.id = at.tag_id
             WHERE at.asset_id = ?1",
            params![asset_id],
            |r| r.get(0),
        )?;
        tx.execute(
            "INSERT INTO assets_fts(rowid, filename, rel_path, tags_text, font_family, notes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                asset_id,
                filename,
                rel_path,
                tags_text,
                font_family.unwrap_or_default(),
                notes
            ],
        )?;
    }
    Ok(())
}

pub(crate) fn row_to_asset(row: &Row<'_>) -> rusqlite::Result<Asset> {
    let kind_str: String = row.get(6)?;
    let waveform_raw: Option<String> = row.get(20)?;
    let waveform_peaks = waveform_raw
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<u8>>(s).ok());
    let status_str: String = row.get(25)?;

    Ok(Asset {
        id: row.get(0)?,
        folder_id: row.get(1)?,
        path: row.get(2)?,
        rel_path: row.get(3)?,
        filename: row.get(4)?,
        ext: row.get(5)?,
        kind: AssetKind::from_db_str(&kind_str).unwrap_or(AssetKind::Image),
        size_bytes: row.get(7)?,
        mtime_ms: row.get(8)?,
        width: row.get(9)?,
        height: row.get(10)?,
        duration_ms: row.get(11)?,
        sample_rate: row.get(12)?,
        channels: row.get(13)?,
        font_family: row.get(14)?,
        font_style: row.get(15)?,
        lut_size: row.get(16)?,
        dominant_hex: row.get(17)?,
        thumb_key: row.get(18)?,
        sprite_frames: row.get::<_, Option<i64>>(19)?.unwrap_or(0),
        waveform_peaks,
        rating: row.get::<_, i64>(21)?.clamp(0, 5) as u8,
        is_favorite: row.get::<_, i64>(22)? != 0,
        notes: row.get(23)?,
        is_missing: row.get::<_, i64>(24)? != 0,
        index_status: IndexStatus::from_db_str(&status_str),
        error_msg: row.get(26)?,
        created_at: row.get(27)?,
        updated_at: row.get(28)?,
    })
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn crud_tags_collections_meta_and_folder_fts_cleanup() {
        let dir = TempDir::new().unwrap();
        let db = Database::open(dir.path().join("library.db")).unwrap();

        let folder = db
            .add_watched_folder(dir.path().to_str().unwrap(), Some("Aset SFX".to_string()))
            .unwrap();
        let files = vec![ScannedFile {
            path: dir.path().join("whoosh.wav").to_string_lossy().to_string(),
            rel_path: "whoosh.wav".to_string(),
            filename: "whoosh.wav".to_string(),
            ext: "wav".to_string(),
            kind: AssetKind::Audio,
            size_bytes: 2048,
            mtime_ms: 1000,
        }];
        let (ins, upd, unc, res) = db.batch_upsert_scanned_files(folder.id, &files).unwrap();
        assert_eq!((ins, upd, unc, res), (1, 0, 0, 0));

        let tags = db
            .mutate_tags(TagMutation::Create {
                name: "transisi".to_string(),
                color_hex: Some("#405881".to_string()),
            })
            .unwrap();
        assert_eq!(tags.len(), 1);

        let tags = db
            .mutate_tags(TagMutation::Attach {
                asset_ids: vec![1],
                tag_ids: vec![tags[0].id],
            })
            .unwrap();
        assert_eq!(tags[0].asset_count, 1);

        let cols = db
            .mutate_collections(CollectionMutation::Create {
                name: "Promo Klien".to_string(),
                is_smart: false,
                query_json: None,
            })
            .unwrap();
        let cols = db
            .mutate_collections(CollectionMutation::AddAssets {
                collection_id: cols[0].id,
                asset_ids: vec![1],
            })
            .unwrap();
        assert_eq!(cols[0].asset_count, 1);

        let updated = db
            .update_asset_meta(
                &[1],
                &AssetMetaPatch {
                    rating: Some(5),
                    is_favorite: Some(true),
                    notes: Some("dipakai untuk intro".to_string()),
                },
            )
            .unwrap();
        assert_eq!(updated, 1);

        let detail = db.get_asset_detail(1).unwrap();
        assert_eq!(detail.asset.rating, 5);
        assert!(detail.asset.is_favorite);
        assert_eq!(detail.tags.len(), 1);
        assert_eq!(detail.collections.len(), 1);

        let removed = db.remove_watched_folder(folder.id).unwrap();
        assert_eq!(removed.removed_assets, 1);

        let conn = db.read_conn().unwrap();
        let fts_left: i64 = conn
            .query_row("SELECT COUNT(*) FROM assets_fts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fts_left, 0);
    }
}
