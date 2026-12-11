use crate::models::{
    Asset, AssetColor, AssetDetail, AssetKind, AssetMediaPatch, AssetMetaPatch, CategoryBranch,
    CategoryTree, Collection, CollectionMutation, CollectionSummary, FolderListing,
    FolderPreviewNode, IndexStatus, LutSpace, PackSummary, RemoveSummary, ScannedFile,
    SubfolderNode, Tag, TagMutation, TagSummary, WatchedFolder, WatchedFolderSummary,
};
use crate::path_util::{is_excluded_dir_name, normalize_path_str, normalize_windows_path};
use crate::{CoreError, CoreResult};
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::types::Value;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, Row, Transaction};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) const ASSET_SELECT_COLS_ALIASED: &str = "\
    a.id, a.folder_id, a.path, a.rel_path, a.filename, a.ext, a.kind, a.size_bytes, a.mtime_ms, \
    a.width, a.height, a.duration_ms, a.sample_rate, a.channels, a.font_family, a.font_style, \
    a.lut_size, a.lut_space, a.pack_name, a.audio_bpm, a.content_hash, a.has_alpha, \
    a.dominant_hex, a.thumb_key, a.sprite_frames, a.waveform_peaks, \
    a.rating, a.is_favorite, a.notes, a.is_missing, a.index_status, a.error_msg, \
    a.created_at, a.updated_at";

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
    kind           TEXT NOT NULL CHECK (kind IN ('image','vector','raw','psd','audio','video','lut','preset','font')),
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
    lut_space      TEXT,
    pack_name      TEXT,
    audio_bpm      REAL,
    content_hash   TEXT,
    has_alpha      INTEGER NOT NULL DEFAULT 0,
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

const EXTRA_INDEXES_SQL: &str = r#"
CREATE INDEX IF NOT EXISTS idx_assets_kind_missing ON assets(kind, is_missing);
CREATE INDEX IF NOT EXISTS idx_assets_folder ON assets(folder_id);
CREATE INDEX IF NOT EXISTS idx_assets_mtime ON assets(mtime_ms DESC);
CREATE INDEX IF NOT EXISTS idx_assets_duration ON assets(duration_ms);
CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(index_status);
CREATE INDEX IF NOT EXISTS idx_assets_size_missing ON assets(size_bytes, is_missing);
CREATE INDEX IF NOT EXISTS idx_assets_pack ON assets(pack_name);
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

        let mut writer = Connection::open(&path)?;
        writer.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;
             PRAGMA temp_store = MEMORY;
             PRAGMA cache_size = -32000;",
        )?;
        writer.execute_batch(SCHEMA_SQL)?;
        migrate_schema(&mut writer)?;
        writer.execute_batch(EXTRA_INDEXES_SQL)?;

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
        tx.execute(
            "DELETE FROM watched_folders WHERE id = ?1",
            params![folder_id],
        )?;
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
    /// preserving curation metadata, attaching subfolder auto-tags, and skipping unchanged files.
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
                        size_bytes, mtime_ms, pack_name, is_missing, index_status, created_at, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, 'pending', ?10, ?10)",
                )?;
                let mut update_changed_stmt = tx.prepare_cached(
                    "UPDATE assets
                     SET rel_path = ?1, filename = ?2, ext = ?3, kind = ?4,
                         size_bytes = ?5, mtime_ms = ?6, pack_name = ?7, content_hash = NULL,
                         is_missing = 0, index_status = 'pending', error_msg = NULL, updated_at = ?8
                     WHERE id = ?9",
                )?;
                let mut restore_stmt = tx.prepare_cached(
                    "UPDATE assets SET is_missing = 0, pack_name = COALESCE(?1, pack_name), updated_at = ?2 WHERE id = ?3",
                )?;

                for file in chunk {
                    if let Some(&(id, old_size, old_mtime, was_missing)) = existing.get(&file.path) {
                        if old_size == file.size_bytes && old_mtime == file.mtime_ms {
                            if was_missing {
                                restore_stmt.execute(params![file.pack_name, now, id])?;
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
                                file.pack_name,
                                now,
                                id
                            ])?;
                            if !file.auto_tags.is_empty() {
                                attach_tags_by_name_tx(&tx, id, &file.auto_tags)?;
                            }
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
                            file.pack_name,
                            now
                        ])?;
                        if rows_changed > 0 {
                            let new_id = tx.last_insert_rowid();
                            if !file.auto_tags.is_empty() {
                                attach_tags_by_name_tx(&tx, new_id, &file.auto_tags)?;
                            }
                            sync_fts_row_tx(&tx, new_id)?;
                            inserted += 1;
                        } else {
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
            let mut stmt = tx.prepare_cached(
                "UPDATE assets SET is_missing = 1, updated_at = ?1 WHERE id = ?2",
            )?;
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
        let has_alpha_int = patch.has_alpha.map(|v| if v { 1i64 } else { 0i64 });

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
                lut_space = COALESCE(?9, lut_space),
                audio_bpm = COALESCE(?10, audio_bpm),
                has_alpha = COALESCE(?11, has_alpha),
                dominant_hex = COALESCE(?12, dominant_hex),
                thumb_key = COALESCE(?13, thumb_key),
                sprite_frames = COALESCE(?14, sprite_frames),
                waveform_peaks = COALESCE(?15, waveform_peaks),
                index_status = COALESCE(?16, index_status),
                error_msg = ?17,
                updated_at = ?18
             WHERE id = ?19",
            params![
                patch.width,
                patch.height,
                patch.duration_ms,
                patch.sample_rate,
                patch.channels,
                patch.font_family,
                patch.font_style,
                patch.lut_size,
                patch.lut_space,
                patch.audio_bpm,
                has_alpha_int,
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
            tx.execute(
                "DELETE FROM asset_colors WHERE asset_id = ?1",
                params![asset_id],
            )?;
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

        let mut fts_dirty = patch.font_family.is_some();
        if !patch.auto_tags.is_empty() {
            attach_tags_by_name_tx(&tx, asset_id, &patch.auto_tags)?;
            fts_dirty = true;
        }
        if fts_dirty {
            sync_fts_row_tx(&tx, asset_id)?;
        }

        tx.commit()?;
        Ok(())
    }

    /// Updates a `.cube` LUT's color space, swaps `lut-log` <-> `lut-rec709` tags,
    /// saves its newly rendered thumbnail + colors, and returns the fresh `AssetDetail`.
    pub fn set_asset_lut_space_and_thumb(
        &self,
        asset_id: i64,
        lut_space: LutSpace,
        thumb_key: Option<String>,
        dominant_hex: Option<String>,
        colors: &[AssetColor],
    ) -> CoreResult<AssetDetail> {
        {
            let mut conn = self.lock_writer();
            let tx = conn.transaction()?;
            let now = now_ms();

            tx.execute(
                "UPDATE assets SET
                    lut_space = ?1,
                    thumb_key = COALESCE(?2, thumb_key),
                    dominant_hex = COALESCE(?3, dominant_hex),
                    index_status = 'ready',
                    error_msg = NULL,
                    updated_at = ?4
                 WHERE id = ?5",
                params![lut_space.as_str(), thumb_key, dominant_hex, now, asset_id],
            )?;

            if !colors.is_empty() {
                tx.execute(
                    "DELETE FROM asset_colors WHERE asset_id = ?1",
                    params![asset_id],
                )?;
                let mut cstmt = tx.prepare_cached(
                    "INSERT INTO asset_colors(asset_id, rank, hex, lab_l, lab_a, lab_b, ratio)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                )?;
                for c in colors {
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

            // Detach opposite space tag and attach target space tag.
            tx.execute(
                "DELETE FROM asset_tags
                 WHERE asset_id = ?1
                   AND tag_id IN (SELECT id FROM tags WHERE LOWER(name) = LOWER(?2))",
                params![asset_id, lut_space.opposite_tag_name()],
            )?;
            attach_tags_by_name_tx(&tx, asset_id, &[lut_space.tag_name().to_string()])?;
            sync_fts_row_tx(&tx, asset_id)?;
            tx.commit()?;
        }
        self.get_asset_detail(asset_id)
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
        let sql = format!("SELECT {ASSET_SELECT_COLS_ALIASED} FROM assets a WHERE a.id = ?1");
        let asset = conn
            .query_row(&sql, params![asset_id], row_to_asset)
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
        let mut stmt =
            conn.prepare("SELECT path FROM assets WHERE id = ?1 AND is_missing = 0")?;
        for &id in asset_ids {
            if let Some(p) = stmt
                .query_row(params![id], |r| r.get::<_, String>(0))
                .optional()?
            {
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
        let sql = format!("SELECT {ASSET_SELECT_COLS_ALIASED} FROM assets a WHERE a.id = ?1");
        let asset = conn
            .query_row(&sql, params![asset_id], row_to_asset)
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
             WHERE kind IN ('lut', 'preset') AND is_missing = 0",
            params![now],
        )?;
        let ids: Vec<i64> = {
            let mut stmt = tx.prepare(
                "SELECT id FROM assets WHERE kind IN ('lut', 'preset') AND is_missing = 0 ORDER BY mtime_ms DESC",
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

    /// Returns hierarchical Category -> Subfolder counts and Pack summaries across available assets.
    pub fn get_category_tree(&self) -> CoreResult<CategoryTree> {
        let conn = self.read_conn()?;

        let mut stmt = conn.prepare(
            "SELECT kind, rel_path FROM assets WHERE is_missing = 0",
        )?;

        let branch_defs: [(&str, &[AssetKind]); 5] = [
            ("audio", &[AssetKind::Audio]),
            ("video", &[AssetKind::Video]),
            ("lut_preset", &[AssetKind::Lut, AssetKind::Preset]),
            ("font", &[AssetKind::Font]),
            (
                "image_design",
                &[
                    AssetKind::Image,
                    AssetKind::Vector,
                    AssetKind::Raw,
                    AssetKind::Psd,
                ],
            ),
        ];

        let mut branch_counts: HashMap<&'static str, i64> = HashMap::new();
        let mut branch_subfolders: HashMap<&'static str, BTreeMap<String, (String, i64)>> =
            HashMap::new();

        for row in stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })? {
            let (kind_str, rel_path) = row?;
            let kind = AssetKind::from_db_str(&kind_str).unwrap_or(AssetKind::Image);
            let branch_key = match kind {
                AssetKind::Audio => "audio",
                AssetKind::Video => "video",
                AssetKind::Lut | AssetKind::Preset => "lut_preset",
                AssetKind::Font => "font",
                AssetKind::Image | AssetKind::Vector | AssetKind::Raw | AssetKind::Psd => {
                    "image_design"
                }
            };

            *branch_counts.entry(branch_key).or_insert(0) += 1;

            let norm = rel_path.replace('\\', "/");
            let parts: Vec<&str> = norm.split('/').filter(|s| !s.is_empty()).collect();
            if parts.len() >= 2 {
                let dirs = &parts[..parts.len() - 1];
                // For structured "01. Audio/SFX/..." use the 2-level prefix; otherwise 1-level dir.
                let (prefix, label) = if dirs.len() >= 2
                    && dirs[0].chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false)
                {
                    (format!("{}/{}", dirs[0], dirs[1]), dirs[1].to_string())
                } else {
                    (dirs[0].to_string(), dirs[0].to_string())
                };
                let entry = branch_subfolders
                    .entry(branch_key)
                    .or_default()
                    .entry(prefix.clone())
                    .or_insert_with(|| (label, 0));
                entry.1 += 1;
            }
        }

        let branches = branch_defs
            .iter()
            .map(|(key, kinds)| {
                let subfolders = branch_subfolders
                    .remove(key)
                    .unwrap_or_default()
                    .into_iter()
                    .map(|(rel_path_prefix, (name, asset_count))| SubfolderNode {
                        name,
                        rel_path_prefix,
                        asset_count,
                    })
                    .collect();
                CategoryBranch {
                    key: (*key).to_string(),
                    kinds: kinds.to_vec(),
                    asset_count: *branch_counts.get(key).unwrap_or(&0),
                    subfolders,
                }
            })
            .collect();

        let mut pack_stmt = conn.prepare(
            "SELECT pack_name, COUNT(*) AS cnt
             FROM assets
             WHERE is_missing = 0 AND pack_name IS NOT NULL AND TRIM(pack_name) != ''
             GROUP BY pack_name
             ORDER BY cnt DESC, pack_name COLLATE NOCASE ASC
             LIMIT 64",
        )?;
        let packs = pack_stmt
            .query_map([], |r| {
                Ok(PackSummary {
                    name: r.get(0)?,
                    asset_count: r.get(1)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(CategoryTree { branches, packs })
    }

    /// Lists immediate child folders under `parent_prefix` with stats and up to 4
    /// representative assets per folder so the UI can preview each folder's contents.
    pub fn list_folder_children(
        &self,
        folder_id: Option<i64>,
        parent_prefix: Option<&str>,
        kinds: &[AssetKind],
        include_missing: bool,
    ) -> CoreResult<FolderListing> {
        let parent = parent_prefix
            .unwrap_or("")
            .replace('\\', "/")
            .trim_matches('/')
            .to_string();
        let parent_segs: Vec<&str> = parent.split('/').filter(|s| !s.is_empty()).collect();

        let watched = self.list_watched_folders()?;
        let target_folders: Vec<&WatchedFolderSummary> = match folder_id {
            Some(fid) => watched.iter().filter(|f| f.id == fid).collect(),
            None => watched.iter().filter(|f| f.enabled).collect(),
        };

        let mut current_abs_path: Option<String> = None;
        let mut current_folder_id: Option<i64> = folder_id;
        if !parent.is_empty() {
            let rel_win = parent.replace('/', r"\");
            for wf in &target_folders {
                let cand = Path::new(&wf.path).join(&rel_win);
                if cand.is_dir() {
                    current_abs_path = Some(normalize_windows_path(&cand));
                    if current_folder_id.is_none() {
                        current_folder_id = Some(wf.id);
                    }
                    break;
                }
            }
        } else if target_folders.len() == 1 {
            let wf = target_folders[0];
            if Path::new(&wf.path).is_dir() {
                current_abs_path = Some(normalize_windows_path(Path::new(&wf.path)));
            }
            current_folder_id = Some(wf.id);
        }

        struct ChildBucket {
            name: String,
            rel_path_prefix: String,
            folder_id: Option<i64>,
            abs_path: Option<String>,
            asset_count: i64,
            direct_asset_count: i64,
            sub_dirs: HashSet<String>,
            total_bytes: u64,
            kind_counts: BTreeMap<String, i64>,
            candidates: Vec<(u8, String, i64)>,
        }

        let mut buckets: HashMap<String, ChildBucket> = HashMap::new();

        // Discover empty/populated immediate subdirectories directly on disk when not filtered by kind.
        if kinds.is_empty() {
            let rel_win = parent.replace('/', r"\");
            for wf in &target_folders {
                let base_dir = if parent.is_empty() {
                    PathBuf::from(&wf.path)
                } else {
                    Path::new(&wf.path).join(&rel_win)
                };
                let Ok(rd) = std::fs::read_dir(&base_dir) else {
                    continue;
                };
                for entry in rd.flatten() {
                    let Ok(ft) = entry.file_type() else {
                        continue;
                    };
                    if !ft.is_dir() {
                        continue;
                    }
                    let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                        continue;
                    };
                    if is_excluded_dir_name(&name) || name.eq_ignore_ascii_case("__MACOSX") {
                        continue;
                    }
                    let child_prefix = if parent.is_empty() {
                        name.clone()
                    } else {
                        format!("{parent}/{name}")
                    };
                    let key = child_prefix.to_lowercase();
                    buckets.entry(key).or_insert_with(|| ChildBucket {
                        name,
                        rel_path_prefix: child_prefix,
                        folder_id: Some(wf.id),
                        abs_path: Some(normalize_windows_path(&entry.path())),
                        asset_count: 0,
                        direct_asset_count: 0,
                        sub_dirs: HashSet::new(),
                        total_bytes: 0,
                        kind_counts: BTreeMap::new(),
                        candidates: Vec::new(),
                    });
                }
            }
        }

        let conn = self.read_conn()?;
        let mut conditions: Vec<String> = Vec::new();
        let mut binds: Vec<Value> = Vec::new();

        if !include_missing {
            conditions.push("a.is_missing = 0".to_string());
        }
        if let Some(fid) = folder_id {
            binds.push(Value::Integer(fid));
            conditions.push(format!("a.folder_id = ?{}", binds.len()));
        }
        if !kinds.is_empty() {
            let placeholders: Vec<String> = kinds
                .iter()
                .map(|k| {
                    binds.push(Value::Text(k.as_str().to_string()));
                    format!("?{}", binds.len())
                })
                .collect();
            conditions.push(format!("a.kind IN ({})", placeholders.join(",")));
        }
        if !parent.is_empty() {
            binds.push(Value::Text(format!("{parent}/%")));
            conditions.push(format!(
                "LOWER(REPLACE(a.rel_path, '\\', '/')) LIKE LOWER(?{})",
                binds.len()
            ));
        }

        let where_sql = if conditions.is_empty() {
            String::new()
        } else {
            format!(" WHERE {}", conditions.join(" AND "))
        };
        let sql = format!(
            "SELECT a.id, a.folder_id, a.rel_path, a.kind, a.size_bytes, a.thumb_key, a.index_status, a.waveform_peaks
             FROM assets a{where_sql}"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(binds.iter()), |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, Option<String>>(7)?,
            ))
        })?;

        let mut direct_asset_count: i64 = 0;
        let mut total_asset_count: i64 = 0;

        for row in rows {
            let (id, row_fid, rel_path, kind_str, size_bytes, thumb_key, index_status, wave) = row?;
            let norm = rel_path.replace('\\', "/");
            let r_segs: Vec<&str> = norm.split('/').filter(|s| !s.is_empty()).collect();
            if r_segs.len() <= parent_segs.len() {
                continue;
            }
            if !parent_segs
                .iter()
                .zip(r_segs.iter())
                .all(|(p, r)| p.eq_ignore_ascii_case(r) || p.to_lowercase() == r.to_lowercase())
            {
                continue;
            }

            let rest = &r_segs[parent_segs.len()..];
            total_asset_count += 1;

            if rest.len() == 1 {
                direct_asset_count += 1;
                continue;
            }

            let child_name = rest[0];
            let child_prefix = if parent.is_empty() {
                child_name.to_string()
            } else {
                format!("{parent}/{child_name}")
            };
            let key = child_prefix.to_lowercase();
            let bucket = buckets.entry(key).or_insert_with(|| ChildBucket {
                name: child_name.to_string(),
                rel_path_prefix: child_prefix.clone(),
                folder_id: Some(row_fid),
                abs_path: None,
                asset_count: 0,
                direct_asset_count: 0,
                sub_dirs: HashSet::new(),
                total_bytes: 0,
                kind_counts: BTreeMap::new(),
                candidates: Vec::new(),
            });

            if bucket.folder_id.is_none() {
                bucket.folder_id = Some(row_fid);
            }
            bucket.asset_count += 1;
            bucket.total_bytes = bucket.total_bytes.saturating_add(size_bytes.max(0) as u64);
            *bucket.kind_counts.entry(kind_str.clone()).or_insert(0) += 1;
            if rest.len() == 2 {
                bucket.direct_asset_count += 1;
            } else {
                bucket.sub_dirs.insert(rest[1].to_lowercase());
            }

            let score = folder_preview_score(
                &kind_str,
                &index_status,
                thumb_key.is_some(),
                wave.is_some(),
            );
            bucket.candidates.push((score, kind_str, id));
        }

        let mut chosen_ids: Vec<i64> = Vec::new();
        let mut bucket_preview_ids: HashMap<String, Vec<i64>> = HashMap::with_capacity(buckets.len());

        for (key, bucket) in &mut buckets {
            bucket
                .candidates
                .sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.2.cmp(&b.2)));
            let mut picked: Vec<i64> = Vec::with_capacity(4);
            let mut seen_kinds: HashSet<String> = HashSet::new();
            for (_, k, id) in &bucket.candidates {
                if picked.len() >= 4 {
                    break;
                }
                if seen_kinds.insert(k.clone()) {
                    picked.push(*id);
                }
            }
            if picked.len() < 4 {
                for (_, _, id) in &bucket.candidates {
                    if picked.len() >= 4 {
                        break;
                    }
                    if !picked.contains(id) {
                        picked.push(*id);
                    }
                }
            }
            chosen_ids.extend_from_slice(&picked);
            bucket_preview_ids.insert(key.clone(), picked);
        }

        chosen_ids.sort_unstable();
        chosen_ids.dedup();
        let mut asset_map: HashMap<i64, Asset> = HashMap::with_capacity(chosen_ids.len());
        for chunk in chosen_ids.chunks(500) {
            let placeholders: Vec<String> =
                (1..=chunk.len()).map(|i| format!("?{i}")).collect();
            let q = format!(
                "SELECT {ASSET_SELECT_COLS_ALIASED} FROM assets a WHERE a.id IN ({})",
                placeholders.join(",")
            );
            let mut astmt = conn.prepare(&q)?;
            let params_iter = chunk.iter().map(|id| Value::Integer(*id));
            let arows = astmt.query_map(rusqlite::params_from_iter(params_iter), row_to_asset)?;
            for item in arows {
                let asset = item?;
                asset_map.insert(asset.id, asset);
            }
        }

        let folder_path_map: HashMap<i64, &str> =
            watched.iter().map(|f| (f.id, f.path.as_str())).collect();

        let mut children: Vec<FolderPreviewNode> = buckets
            .into_iter()
            .map(|(key, bucket)| {
                let abs_path = bucket.abs_path.or_else(|| {
                    bucket.folder_id.and_then(|fid| {
                        folder_path_map.get(&fid).and_then(|root| {
                            let cand = Path::new(root)
                                .join(bucket.rel_path_prefix.replace('/', r"\"));
                            if cand.is_dir() {
                                Some(normalize_windows_path(&cand))
                            } else {
                                None
                            }
                        })
                    })
                });
                let preview_assets = bucket_preview_ids
                    .get(&key)
                    .map(|ids| {
                        ids.iter()
                            .filter_map(|id| asset_map.get(id).cloned())
                            .collect()
                    })
                    .unwrap_or_default();

                FolderPreviewNode {
                    name: bucket.name,
                    rel_path_prefix: bucket.rel_path_prefix,
                    folder_id: bucket.folder_id,
                    abs_path,
                    asset_count: bucket.asset_count,
                    direct_asset_count: bucket.direct_asset_count,
                    subfolder_count: bucket.sub_dirs.len() as i64,
                    total_bytes: bucket.total_bytes,
                    kind_counts: bucket.kind_counts,
                    preview_assets,
                }
            })
            .collect();

        children.sort_by(|a, b| natural_name_cmp(&a.name, &b.name));

        Ok(FolderListing {
            parent_prefix: parent,
            current_abs_path,
            current_folder_id,
            direct_asset_count,
            total_asset_count,
            children,
        })
    }

    pub fn list_size_collision_candidates(&self) -> CoreResult<Vec<Asset>> {
        let conn = self.read_conn()?;
        let sql = format!(
            "SELECT {ASSET_SELECT_COLS_ALIASED}
             FROM assets a
             WHERE a.is_missing = 0
               AND a.size_bytes > 0
               AND a.size_bytes IN (
                   SELECT size_bytes FROM assets
                   WHERE is_missing = 0 AND size_bytes > 0
                   GROUP BY size_bytes
                   HAVING COUNT(*) > 1
               )
             ORDER BY a.size_bytes DESC, a.id ASC"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt
            .query_map([], row_to_asset)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn update_content_hashes(&self, updates: &[(i64, String)]) -> CoreResult<()> {
        if updates.is_empty() {
            return Ok(());
        }
        let mut conn = self.lock_writer();
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached("UPDATE assets SET content_hash = ?1 WHERE id = ?2")?;
            for (id, hash) in updates {
                stmt.execute(params![hash, id])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn delete_assets_by_ids(&self, asset_ids: &[i64]) -> CoreResult<usize> {
        if asset_ids.is_empty() {
            return Ok(0);
        }
        let mut conn = self.lock_writer();
        let tx = conn.transaction()?;
        let mut removed = 0usize;
        {
            let mut del_fts = tx.prepare_cached("DELETE FROM assets_fts WHERE rowid = ?1")?;
            let mut del_asset = tx.prepare_cached("DELETE FROM assets WHERE id = ?1")?;
            for &id in asset_ids {
                del_fts.execute(params![id])?;
                removed += del_asset.execute(params![id])?;
            }
        }
        tx.commit()?;
        Ok(removed)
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

/// Safely upgrades existing v0.1.0 databases to support `kind = 'preset'` and extended columns
/// without dropping or losing any existing rows, tags, colors, or collections.
fn migrate_schema(conn: &mut Connection) -> CoreResult<()> {
    let table_sql: String = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'assets'",
            [],
            |r| r.get(0),
        )
        .unwrap_or_default();

    let mut existing_cols: HashSet<String> = HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(assets)")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(1))?;
        for r in rows {
            existing_cols.insert(r?);
        }
    }

    if !table_sql.contains("'preset'") {
        conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
        let tx = conn.transaction()?;

        tx.execute_batch(
            r#"
            CREATE TABLE assets_v2 (
                id             INTEGER PRIMARY KEY AUTOINCREMENT,
                folder_id      INTEGER NOT NULL REFERENCES watched_folders(id) ON DELETE CASCADE,
                path           TEXT NOT NULL UNIQUE,
                rel_path       TEXT NOT NULL,
                filename       TEXT NOT NULL,
                ext            TEXT NOT NULL,
                kind           TEXT NOT NULL CHECK (kind IN ('image','vector','raw','psd','audio','video','lut','preset','font')),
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
                lut_space      TEXT,
                pack_name      TEXT,
                audio_bpm      REAL,
                content_hash   TEXT,
                has_alpha      INTEGER NOT NULL DEFAULT 0,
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
            "#,
        )?;

        let col_or_null = |name: &str, default_expr: &str| -> String {
            if existing_cols.contains(name) {
                name.to_string()
            } else {
                default_expr.to_string()
            }
        };

        let copy_sql = format!(
            "INSERT INTO assets_v2 (
                id, folder_id, path, rel_path, filename, ext, kind, size_bytes, mtime_ms,
                width, height, duration_ms, sample_rate, channels, font_family, font_style,
                lut_size, lut_space, pack_name, audio_bpm, content_hash, has_alpha,
                dominant_hex, thumb_key, sprite_frames, waveform_peaks,
                rating, is_favorite, notes, is_missing, index_status, error_msg,
                created_at, updated_at
             )
             SELECT
                id, folder_id, path, rel_path, filename, ext, kind, size_bytes, mtime_ms,
                width, height, duration_ms, sample_rate, channels, font_family, font_style,
                lut_size, {lut_space}, {pack_name}, {audio_bpm}, {content_hash}, {has_alpha},
                dominant_hex, thumb_key, sprite_frames, waveform_peaks,
                rating, is_favorite, notes, is_missing, index_status, error_msg,
                created_at, updated_at
             FROM assets",
            lut_space = col_or_null("lut_space", "NULL"),
            pack_name = col_or_null("pack_name", "NULL"),
            audio_bpm = col_or_null("audio_bpm", "NULL"),
            content_hash = col_or_null("content_hash", "NULL"),
            has_alpha = col_or_null("has_alpha", "0"),
        );

        tx.execute_batch(&copy_sql)?;
        tx.execute_batch("DROP TABLE assets; ALTER TABLE assets_v2 RENAME TO assets;")?;
        tx.commit()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    } else {
        let alter_cols = [
            ("lut_space", "TEXT"),
            ("pack_name", "TEXT"),
            ("audio_bpm", "REAL"),
            ("content_hash", "TEXT"),
            ("has_alpha", "INTEGER NOT NULL DEFAULT 0"),
        ];
        for (col, ty) in alter_cols {
            if !existing_cols.contains(col) {
                conn.execute(&format!("ALTER TABLE assets ADD COLUMN {col} {ty}"), [])?;
            }
        }
    }

    Ok(())
}

fn attach_tags_by_name_tx(
    tx: &Transaction<'_>,
    asset_id: i64,
    tag_names: &[String],
) -> CoreResult<()> {
    let mut ins_tag = tx.prepare_cached("INSERT OR IGNORE INTO tags(name) VALUES (?1)")?;
    let mut find_tag =
        tx.prepare_cached("SELECT id FROM tags WHERE LOWER(name) = LOWER(?1)")?;
    let mut link =
        tx.prepare_cached("INSERT OR IGNORE INTO asset_tags(asset_id, tag_id) VALUES (?1, ?2)")?;

    for raw in tag_names {
        let clean = raw.trim();
        if clean.is_empty() {
            continue;
        }
        ins_tag.execute(params![clean])?;
        if let Some(tag_id) = find_tag
            .query_row(params![clean], |r| r.get::<_, i64>(0))
            .optional()?
        {
            link.execute(params![asset_id, tag_id])?;
        }
    }
    Ok(())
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
    let waveform_raw: Option<String> = row.get(25)?;
    let waveform_peaks = waveform_raw
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<u8>>(s).ok());
    let status_str: String = row.get(30)?;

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
        lut_space: row.get(17)?,
        pack_name: row.get(18)?,
        audio_bpm: row.get(19)?,
        content_hash: row.get(20)?,
        has_alpha: row.get::<_, Option<i64>>(21)?.unwrap_or(0) != 0,
        dominant_hex: row.get(22)?,
        thumb_key: row.get(23)?,
        sprite_frames: row.get::<_, Option<i64>>(24)?.unwrap_or(0),
        waveform_peaks,
        rating: row.get::<_, i64>(26)?.clamp(0, 5) as u8,
        is_favorite: row.get::<_, i64>(27)? != 0,
        notes: row.get(28)?,
        is_missing: row.get::<_, i64>(29)? != 0,
        index_status: IndexStatus::from_db_str(&status_str),
        error_msg: row.get(31)?,
        created_at: row.get(32)?,
        updated_at: row.get(33)?,
    })
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn folder_preview_score(kind: &str, status: &str, has_thumb: bool, has_wave: bool) -> u8 {
    let is_ready = status == "ready";
    if is_ready && has_thumb && !matches!(kind, "lut" | "preset") {
        return 45;
    }
    if is_ready && has_thumb && matches!(kind, "lut" | "preset") {
        return 40;
    }
    if kind == "audio" && has_wave {
        return 32;
    }
    if kind == "font" {
        return 28;
    }
    if matches!(kind, "lut" | "preset") {
        return 20;
    }
    if is_ready {
        return 16;
    }
    10
}

fn natural_name_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let mut i = 0usize;
    let mut j = 0usize;
    while i < ab.len() && j < bb.len() {
        if ab[i].is_ascii_digit() && bb[j].is_ascii_digit() {
            let mut ei = i;
            while ei < ab.len() && ab[ei].is_ascii_digit() {
                ei += 1;
            }
            let mut ej = j;
            while ej < bb.len() && bb[ej].is_ascii_digit() {
                ej += 1;
            }
            let num_a: u64 = std::str::from_utf8(&ab[i..ei]).unwrap_or("0").parse().unwrap_or(0);
            let num_b: u64 = std::str::from_utf8(&bb[j..ej]).unwrap_or("0").parse().unwrap_or(0);
            if num_a != num_b {
                return num_a.cmp(&num_b);
            }
            i = ei;
            j = ej;
        } else {
            let ca = ab[i].to_ascii_lowercase();
            let cb = bb[j].to_ascii_lowercase();
            if ca != cb {
                return ca.cmp(&cb);
            }
            i += 1;
            j += 1;
        }
    }
    ab.len().cmp(&bb.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn migrates_legacy_v01_schema_preserving_assets_tags_and_allowing_preset() {
        let dir = TempDir::new().unwrap();
        let db_path = dir.path().join("legacy.db");

        // Build legacy v0.1.0 database without 'preset' kind or extended columns.
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                r#"
                CREATE TABLE watched_folders (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    path TEXT NOT NULL UNIQUE,
                    label TEXT NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    last_scan_at INTEGER,
                    created_at INTEGER NOT NULL
                );
                CREATE TABLE assets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    folder_id INTEGER NOT NULL REFERENCES watched_folders(id) ON DELETE CASCADE,
                    path TEXT NOT NULL UNIQUE,
                    rel_path TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    ext TEXT NOT NULL,
                    kind TEXT NOT NULL CHECK (kind IN ('image','vector','raw','psd','audio','video','lut','font')),
                    size_bytes INTEGER NOT NULL,
                    mtime_ms INTEGER NOT NULL,
                    width INTEGER, height INTEGER, duration_ms INTEGER, sample_rate INTEGER, channels INTEGER,
                    font_family TEXT, font_style TEXT, lut_size INTEGER, dominant_hex TEXT, thumb_key TEXT,
                    sprite_frames INTEGER DEFAULT 0, waveform_peaks TEXT,
                    rating INTEGER NOT NULL DEFAULT 0, is_favorite INTEGER NOT NULL DEFAULT 0,
                    notes TEXT NOT NULL DEFAULT '', is_missing INTEGER NOT NULL DEFAULT 0,
                    index_status TEXT NOT NULL DEFAULT 'pending', error_msg TEXT,
                    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
                );
                CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, color_hex TEXT);
                CREATE TABLE asset_tags (asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY (asset_id, tag_id));
                INSERT INTO watched_folders(path, label, created_at) VALUES ('D:\OldLib', 'OldLib', 100);
                INSERT INTO assets(folder_id, path, rel_path, filename, ext, kind, size_bytes, mtime_ms, rating, is_favorite, notes, created_at, updated_at)
                VALUES (1, 'D:\OldLib\cinematic.cube', 'cinematic.cube', 'cinematic.cube', 'cube', 'lut', 4096, 200, 5, 1, 'kept note', 100, 100);
                INSERT INTO tags(name) VALUES ('vintage');
                INSERT INTO asset_tags(asset_id, tag_id) VALUES (1, 1);
                "#,
            )
            .unwrap();
        }

        let db = Database::open(&db_path).unwrap();
        let preserved = db.get_asset_detail(1).unwrap();
        assert_eq!(preserved.asset.rating, 5);
        assert!(preserved.asset.is_favorite);
        assert_eq!(preserved.asset.notes, "kept note");
        assert_eq!(preserved.tags.len(), 1);
        assert_eq!(preserved.tags[0].name, "vintage");

        // Now inserting a `.xmp` Preset must succeed cleanly!
        let (ins, _, _, _) = db
            .batch_upsert_scanned_files(
                1,
                &[ScannedFile {
                    path: r"D:\OldLib\03. LUT & Preset\Preset Lightroom\Warm.xmp".to_string(),
                    rel_path: "03. LUT & Preset/Preset Lightroom/Warm.xmp".to_string(),
                    filename: "Warm.xmp".to_string(),
                    ext: "xmp".to_string(),
                    kind: AssetKind::Preset,
                    size_bytes: 512,
                    mtime_ms: 300,
                    pack_name: Some("Warm Pack".to_string()),
                    auto_tags: vec!["preset-xmp".to_string()],
                }],
            )
            .unwrap();
        assert_eq!(ins, 1);

        let tree = db.get_category_tree().unwrap();
        let lut_branch = tree
            .branches
            .iter()
            .find(|b| b.key == "lut_preset")
            .unwrap();
        assert_eq!(lut_branch.asset_count, 2);
        assert!(tree.packs.iter().any(|p| p.name == "Warm Pack"));
    }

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
            pack_name: None,
            auto_tags: vec![],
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

    #[test]
    fn list_folder_children_discovers_empty_dirs_aggregates_stats_and_exact_dir_filter() {
        let dir = TempDir::new().unwrap();
        std::fs::create_dir_all(dir.path().join("01. Audio").join("01. SFX")).unwrap();
        std::fs::create_dir_all(dir.path().join("01. Audio").join("02. BGM")).unwrap();
        std::fs::create_dir_all(dir.path().join("04. Font").join("01. Display")).unwrap();

        let db = Database::open(dir.path().join("folders.db")).unwrap();
        let folder = db
            .add_watched_folder(dir.path().to_str().unwrap(), None)
            .unwrap();

        let files = vec![
            ScannedFile {
                path: dir
                    .path()
                    .join("01. Audio")
                    .join("top_note.wav")
                    .to_string_lossy()
                    .to_string(),
                rel_path: "01. Audio/top_note.wav".to_string(),
                filename: "top_note.wav".to_string(),
                ext: "wav".to_string(),
                kind: AssetKind::Audio,
                size_bytes: 1000,
                mtime_ms: 100,
                pack_name: None,
                auto_tags: vec![],
            },
            ScannedFile {
                path: dir
                    .path()
                    .join("01. Audio")
                    .join("01. SFX")
                    .join("whoosh.wav")
                    .to_string_lossy()
                    .to_string(),
                rel_path: "01. Audio/01. SFX/whoosh.wav".to_string(),
                filename: "whoosh.wav".to_string(),
                ext: "wav".to_string(),
                kind: AssetKind::Audio,
                size_bytes: 2500,
                mtime_ms: 200,
                pack_name: Some("SFX".to_string()),
                auto_tags: vec![],
            },
        ];
        db.batch_upsert_scanned_files(folder.id, &files).unwrap();

        let root_listing = db.list_folder_children(None, None, &[], false).unwrap();
        assert_eq!(root_listing.children.len(), 2);
        assert_eq!(root_listing.children[0].name, "01. Audio");
        assert_eq!(root_listing.children[0].asset_count, 2);
        assert_eq!(root_listing.children[0].direct_asset_count, 1);
        assert_eq!(root_listing.children[0].subfolder_count, 1);
        assert_eq!(root_listing.children[0].total_bytes, 3500);
        assert_eq!(root_listing.children[0].preview_assets.len(), 2);
        assert_eq!(root_listing.children[1].name, "04. Font");
        assert_eq!(root_listing.children[1].asset_count, 0);

        let audio_listing = db
            .list_folder_children(None, Some("01. Audio"), &[], false)
            .unwrap();
        assert_eq!(audio_listing.direct_asset_count, 1);
        assert_eq!(audio_listing.children.len(), 2);
        assert_eq!(audio_listing.children[0].name, "01. SFX");
        assert_eq!(audio_listing.children[0].asset_count, 1);
        assert_eq!(audio_listing.children[1].name, "02. BGM");
        assert_eq!(audio_listing.children[1].asset_count, 0);

        let direct_page = db
            .search_assets(&crate::models::SearchQuery {
                rel_path_prefix: Some("01. Audio".to_string()),
                exact_dir_only: true,
                ..crate::models::SearchQuery::default()
            })
            .unwrap();
        assert_eq!(direct_page.total, 1);
        assert_eq!(direct_page.items[0].filename, "top_note.wav");
    }
}
