use crate::color::hex_to_lab;
use crate::db::{row_to_asset, Database, ASSET_SELECT_COLS_ALIASED};
use crate::models::{
    MissingFilter, OrientationFilter, SearchFacets, SearchPage, SearchQuery, SortBy, TagMatchMode,
};
use crate::CoreResult;
use rusqlite::types::Value;
use std::collections::BTreeMap;

/// Sanitizes user input into safe FTS5 prefix-phrase syntax so punctuation and
/// boolean keywords (`OR`, `NOT`, `NEAR`) never trigger SQLite syntax errors.
pub fn sanitize_fts_query(raw: &str) -> Option<String> {
    let mut positive_terms: Vec<String> = Vec::new();
    let mut negative_terms: Vec<String> = Vec::new();

    for token in raw.split_whitespace() {
        let (is_neg, body) = if let Some(rest) = token.strip_prefix('-') {
            (true, rest)
        } else {
            (false, token)
        };

        let cleaned: String = body
            .chars()
            .filter(|c| !c.is_control())
            .collect::<String>()
            .trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '#' && c != '+')
            .to_string();

        if cleaned.is_empty() || !cleaned.chars().any(|c| c.is_alphanumeric()) {
            continue;
        }

        let escaped = cleaned.replace('"', "\"\"");
        let phrase = format!("\"{escaped}\"*");
        if is_neg {
            negative_terms.push(phrase);
        } else {
            positive_terms.push(phrase);
        }
    }

    if positive_terms.is_empty() {
        return None;
    }

    let mut expr = positive_terms.join(" ");
    for neg in negative_terms {
        expr.push_str(" NOT ");
        expr.push_str(&neg);
    }
    Some(expr)
}

impl Database {
    pub fn search_assets(&self, input_query: &SearchQuery) -> CoreResult<SearchPage> {
        let mut effective = input_query.clone();
        let mut manual_collection_id: Option<i64> = None;

        if let Some(cid) = input_query.collection_id {
            let col = self.get_collection(cid)?;
            if col.is_smart {
                if let Some(qjson) = col.query_json {
                    let mut smart: SearchQuery = serde_json::from_str(&qjson)?;
                    smart.offset = input_query.offset;
                    smart.limit = input_query.limit;
                    if input_query
                        .text
                        .as_deref()
                        .map(|t| !t.trim().is_empty())
                        .unwrap_or(false)
                    {
                        smart.text = input_query.text.clone();
                    }
                    smart.collection_id = None;
                    effective = smart;
                }
            } else {
                manual_collection_id = Some(cid);
            }
        }

        let conn = self.read_conn()?;
        let mut joins = String::new();
        let mut conditions: Vec<String> = Vec::new();
        let mut bind_values: Vec<Value> = Vec::new();

        let mut has_fts = false;
        if let Some(raw_text) = effective.text.as_deref() {
            if let Some(fts_expr) = sanitize_fts_query(raw_text) {
                has_fts = true;
                bind_values.push(Value::Text(fts_expr));
                conditions.push(format!("assets_fts MATCH ?{}", bind_values.len()));
            }
        }

        if let Some(cid) = manual_collection_id {
            joins.push_str(" JOIN collection_assets ca ON ca.asset_id = a.id");
            bind_values.push(Value::Integer(cid));
            conditions.push(format!("ca.collection_id = ?{}", bind_values.len()));
        }

        let mut has_color = false;
        if let Some(hex) = effective.color_hex.as_deref().filter(|s| !s.trim().is_empty()) {
            let target = hex_to_lab(hex)?;
            let tol = effective.color_tolerance.unwrap_or(25.0).clamp(1.0, 150.0);
            let tol_sq = tol * tol;
            has_color = true;

            bind_values.push(Value::Real(target.l));
            let p_l = bind_values.len();
            bind_values.push(Value::Real(target.a));
            let p_a = bind_values.len();
            bind_values.push(Value::Real(target.b));
            let p_b = bind_values.len();
            bind_values.push(Value::Real(target.l - tol));
            let p_lmin = bind_values.len();
            bind_values.push(Value::Real(target.l + tol));
            let p_lmax = bind_values.len();
            bind_values.push(Value::Real(target.a - tol));
            let p_amin = bind_values.len();
            bind_values.push(Value::Real(target.a + tol));
            let p_amax = bind_values.len();
            bind_values.push(Value::Real(target.b - tol));
            let p_bmin = bind_values.len();
            bind_values.push(Value::Real(target.b + tol));
            let p_bmax = bind_values.len();
            bind_values.push(Value::Real(tol_sq));
            let p_tolsq = bind_values.len();

            joins.push_str(&format!(
                " JOIN (
                    SELECT asset_id,
                           MIN((lab_l - ?{p_l})*(lab_l - ?{p_l})
                             + (lab_a - ?{p_a})*(lab_a - ?{p_a})
                             + (lab_b - ?{p_b})*(lab_b - ?{p_b})) AS color_dist_sq
                    FROM asset_colors
                    WHERE lab_l BETWEEN ?{p_lmin} AND ?{p_lmax}
                      AND lab_a BETWEEN ?{p_amin} AND ?{p_amax}
                      AND lab_b BETWEEN ?{p_bmin} AND ?{p_bmax}
                    GROUP BY asset_id
                    HAVING color_dist_sq <= ?{p_tolsq}
                ) cm ON cm.asset_id = a.id"
            ));
        }

        if !effective.kinds.is_empty() {
            let mut ph = Vec::with_capacity(effective.kinds.len());
            for k in &effective.kinds {
                bind_values.push(Value::Text(k.as_str().to_string()));
                ph.push(format!("?{}", bind_values.len()));
            }
            conditions.push(format!("a.kind IN ({})", ph.join(", ")));
        }

        if !effective.exts.is_empty() {
            let mut ph = Vec::with_capacity(effective.exts.len());
            for ext in &effective.exts {
                let clean = ext.trim().trim_start_matches('.').to_ascii_lowercase();
                bind_values.push(Value::Text(clean));
                ph.push(format!("?{}", bind_values.len()));
            }
            conditions.push(format!("a.ext IN ({})", ph.join(", ")));
        }

        if !effective.tag_ids.is_empty() {
            match effective.tag_mode {
                TagMatchMode::Or => {
                    let mut ph = Vec::with_capacity(effective.tag_ids.len());
                    for &tid in &effective.tag_ids {
                        bind_values.push(Value::Integer(tid));
                        ph.push(format!("?{}", bind_values.len()));
                    }
                    conditions.push(format!(
                        "EXISTS (SELECT 1 FROM asset_tags at WHERE at.asset_id = a.id AND at.tag_id IN ({}))",
                        ph.join(", ")
                    ));
                }
                TagMatchMode::And => {
                    let mut ph = Vec::with_capacity(effective.tag_ids.len());
                    for &tid in &effective.tag_ids {
                        bind_values.push(Value::Integer(tid));
                        ph.push(format!("?{}", bind_values.len()));
                    }
                    let count = effective.tag_ids.len() as i64;
                    bind_values.push(Value::Integer(count));
                    let p_cnt = bind_values.len();
                    conditions.push(format!(
                        "(SELECT COUNT(DISTINCT at.tag_id) FROM asset_tags at WHERE at.asset_id = a.id AND at.tag_id IN ({})) = ?{p_cnt}",
                        ph.join(", ")
                    ));
                }
            }
        }

        if effective.favorites_only {
            conditions.push("a.is_favorite = 1".to_string());
        }

        if effective.untagged_only {
            conditions.push(
                "NOT EXISTS (SELECT 1 FROM asset_tags at WHERE at.asset_id = a.id)".to_string(),
            );
        }

        if let Some(min_r) = effective.min_rating {
            bind_values.push(Value::Integer(min_r as i64));
            conditions.push(format!("a.rating >= ?{}", bind_values.len()));
        }

        if let Some(dmin) = effective.duration_min_ms {
            bind_values.push(Value::Integer(dmin));
            conditions.push(format!("a.duration_ms >= ?{}", bind_values.len()));
        }
        if let Some(dmax) = effective.duration_max_ms {
            bind_values.push(Value::Integer(dmax));
            conditions.push(format!("a.duration_ms <= ?{}", bind_values.len()));
        }

        if let Some(orient) = effective.orientation {
            match orient {
                OrientationFilter::Landscape => {
                    conditions.push("a.width IS NOT NULL AND a.height IS NOT NULL AND a.width > a.height".to_string());
                }
                OrientationFilter::Portrait => {
                    conditions.push("a.width IS NOT NULL AND a.height IS NOT NULL AND a.height > a.width".to_string());
                }
                OrientationFilter::Square => {
                    conditions.push("a.width IS NOT NULL AND a.height IS NOT NULL AND a.width = a.height".to_string());
                }
                OrientationFilter::FourK => {
                    conditions.push("a.width IS NOT NULL AND a.height IS NOT NULL AND (a.width >= 3840 OR a.height >= 2160)".to_string());
                }
            }
        }

        match effective.missing_filter {
            MissingFilter::AvailableOnly => conditions.push("a.is_missing = 0".to_string()),
            MissingFilter::MissingOnly => conditions.push("a.is_missing = 1".to_string()),
            MissingFilter::All => {}
        }

        if let Some(fid) = effective.folder_id {
            bind_values.push(Value::Integer(fid));
            conditions.push(format!("a.folder_id = ?{}", bind_values.len()));
        }

        if let Some(raw_prefix) = effective
            .rel_path_prefix
            .as_deref()
            .map(|s| s.replace('\\', "/"))
            .map(|s| s.trim_matches('/').to_string())
            .filter(|s| !s.is_empty())
        {
            if effective.exact_dir_only {
                bind_values.push(Value::Text(raw_prefix.clone()));
                let p_eq = bind_values.len();
                bind_values.push(Value::Text(format!("{raw_prefix}/%")));
                let p_like = bind_values.len();
                conditions.push(format!(
                    "(LOWER(REPLACE(a.rel_path, '\\', '/')) LIKE LOWER(?{p_like}) \
                      AND INSTR(SUBSTR(REPLACE(a.rel_path, '\\', '/'), LENGTH(?{p_eq}) + 2), '/') = 0)"
                ));
            } else {
                bind_values.push(Value::Text(raw_prefix.clone()));
                let p_eq = bind_values.len();
                bind_values.push(Value::Text(format!("{raw_prefix}/%")));
                let p_like = bind_values.len();
                conditions.push(format!(
                    "(LOWER(a.rel_path) = LOWER(?{p_eq}) OR LOWER(a.rel_path) LIKE LOWER(?{p_like}))"
                ));
            }
        } else if effective.exact_dir_only {
            conditions.push(
                "(a.rel_path NOT LIKE '%/%' AND a.rel_path NOT LIKE '%\\%')".to_string(),
            );
        }

        if let Some(pack) = effective
            .pack_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            bind_values.push(Value::Text(pack.to_string()));
            conditions.push(format!("LOWER(a.pack_name) = LOWER(?{})", bind_values.len()));
        }

        let where_clause = if conditions.is_empty() {
            String::new()
        } else {
            format!(" WHERE {}", conditions.join(" AND "))
        };

        let order_clause = match effective.sort_by {
            SortBy::Relevance if has_fts => " ORDER BY bm25(assets_fts) ASC, a.mtime_ms DESC",
            SortBy::ColorDistance if has_color => " ORDER BY cm.color_dist_sq ASC, a.mtime_ms DESC",
            SortBy::MtimeAsc => " ORDER BY a.mtime_ms ASC, a.id ASC",
            SortBy::NameAsc => " ORDER BY a.filename COLLATE NOCASE ASC, a.id ASC",
            SortBy::NameDesc => " ORDER BY a.filename COLLATE NOCASE DESC, a.id DESC",
            SortBy::SizeDesc => " ORDER BY a.size_bytes DESC, a.id DESC",
            SortBy::RatingDesc => " ORDER BY a.rating DESC, a.mtime_ms DESC",
            SortBy::DurationDesc => " ORDER BY COALESCE(a.duration_ms, -1) DESC, a.mtime_ms DESC",
            _ if has_color => " ORDER BY cm.color_dist_sq ASC, a.mtime_ms DESC",
            _ if has_fts => " ORDER BY bm25(assets_fts) ASC, a.mtime_ms DESC",
            _ => " ORDER BY a.mtime_ms DESC, a.id DESC",
        };

        // Force SQLite to drive the outer loop from assets_fts when FTS5 MATCH is present
        // so it evaluates the FTS5 index once instead of probing it per row of `assets`.
        let from_clause = if has_fts {
            format!("FROM assets_fts CROSS JOIN assets a ON a.id = assets_fts.rowid{joins}")
        } else {
            format!("FROM assets a{joins}")
        };

        let count_sql = format!("SELECT COUNT(*) {from_clause}{where_clause}");
        let total: i64 = conn.query_row(
            &count_sql,
            rusqlite::params_from_iter(bind_values.iter()),
            |r| r.get(0),
        )?;

        let limit = effective.limit.unwrap_or(100).clamp(1, 500) as i64;
        let offset = effective.offset as i64;
        let mut page_binds = bind_values.clone();
        page_binds.push(Value::Integer(limit));
        let p_limit = page_binds.len();
        page_binds.push(Value::Integer(offset));
        let p_offset = page_binds.len();

        let select_sql = format!(
            "SELECT {ASSET_SELECT_COLS_ALIASED}
             {from_clause}{where_clause}{order_clause}
             LIMIT ?{p_limit} OFFSET ?{p_offset}"
        );

        let mut stmt = conn.prepare(&select_sql)?;
        let items = stmt
            .query_map(rusqlite::params_from_iter(page_binds.iter()), row_to_asset)?
            .collect::<Result<Vec<_>, _>>()?;

        let facets = compute_global_facets(&conn)?;

        Ok(SearchPage {
            items,
            total,
            facets,
        })
    }
}

fn compute_global_facets(conn: &rusqlite::Connection) -> CoreResult<SearchFacets> {
    let mut by_kind = BTreeMap::new();
    let mut stmt = conn.prepare(
        "SELECT kind, COUNT(*) FROM assets WHERE is_missing = 0 GROUP BY kind",
    )?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (k, cnt) = row?;
        by_kind.insert(k, cnt);
    }

    let (favorite_count, missing_count): (i64, i64) = conn.query_row(
        "SELECT
            COALESCE(SUM(CASE WHEN is_favorite = 1 AND is_missing = 0 THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN is_missing = 1 THEN 1 ELSE 0 END), 0)
         FROM assets",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;

    let total_available: i64 = by_kind.values().sum();
    let tagged_available: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT at.asset_id)
         FROM asset_tags at
         JOIN assets a ON a.id = at.asset_id
         WHERE a.is_missing = 0",
        [],
        |r| r.get(0),
    )?;
    let untagged_count = (total_available - tagged_available).max(0);

    Ok(SearchFacets {
        by_kind,
        untagged_count,
        favorite_count,
        missing_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::rgb_to_lab;
    use crate::models::{
        AssetColor, AssetKind, AssetMediaPatch, AssetMetaPatch, CollectionMutation, IndexStatus,
        ScannedFile, TagMutation,
    };
    use std::time::Instant;
    use tempfile::TempDir;

    #[test]
    fn sanitize_fts_query_handles_punctuation_quotes_and_operators() {
        assert_eq!(
            sanitize_fts_query("SFX-Whoosh_01 (Final).wav"),
            Some("\"SFX-Whoosh_01\"* \"Final).wav\"*".to_string())
        );
        assert_eq!(
            sanitize_fts_query("cinematic -noise"),
            Some("\"cinematic\"* NOT \"noise\"*".to_string())
        );
        assert_eq!(sanitize_fts_query("   \"\"\" --- ...  "), None);
        assert_eq!(
            sanitize_fts_query("OR NOT NEAR"),
            Some("\"OR\"* \"NOT\"* \"NEAR\"*".to_string())
        );
    }

    #[test]
    fn fts5_search_on_10000_rows_stays_under_30ms_and_filters_accurately() {
        let dir = TempDir::new().unwrap();
        let db = Database::open(dir.path().join("bench.db")).unwrap();
        let folder = db
            .add_watched_folder(dir.path().to_str().unwrap(), Some("Studio".to_string()))
            .unwrap();

        let mut files = Vec::with_capacity(10_000);
        for i in 0..10_000 {
            let (kind, ext, prefix) = match i % 5 {
                0 => (AssetKind::Audio, "wav", "SFX_Whoosh_Transition"),
                1 => (AssetKind::Video, "mp4", "BRoll_Jakarta_Night"),
                2 => (AssetKind::Image, "png", "Overlay_Dust_Grain"),
                3 => (AssetKind::Lut, "cube", "Sony_SLog3_Cine"),
                _ => (AssetKind::Font, "woff2", "Geist_Display"),
            };
            let filename = format!("{prefix}_{i:05}.{ext}");
            files.push(ScannedFile {
                path: format!(r"D:\Studio\{filename}"),
                rel_path: format!("pack/{filename}"),
                filename,
                ext: ext.to_string(),
                kind,
                size_bytes: 1024 * ((i as i64 % 50) + 1),
                mtime_ms: 1_700_000_000_000 + i as i64,
                pack_name: None,
                auto_tags: vec![],
            });
        }

        let (inserted, _, _, _) = db.batch_upsert_scanned_files(folder.id, &files).unwrap();
        assert_eq!(inserted, 10_000);

        let query = SearchQuery {
            text: Some("SFX_Whoosh 042".to_string()),
            kinds: vec![AssetKind::Audio],
            limit: Some(50),
            ..Default::default()
        };
        let _ = db.search_assets(&query).unwrap();

        let mut timings = Vec::new();
        let mut last_total = 0;
        for _ in 0..5 {
            let t0 = Instant::now();
            let page = db.search_assets(&query).unwrap();
            timings.push(t0.elapsed().as_secs_f64() * 1000.0);
            last_total = page.total;
        }
        timings.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let p95 = timings[4];
        println!("FTS5 10k query latency samples (ms): {:?}, p95={:.2} ms, matches={}", timings, p95, last_total);
        assert!(last_total > 0);
        assert!(p95 < 30.0, "expected FTS5 10k query < 30ms, got {p95:.2}ms");

        let tricky = SearchQuery {
            text: Some("SFX-Whoosh (v2) \"\"\" OR *".to_string()),
            ..Default::default()
        };
        assert!(db.search_assets(&tricky).is_ok());
    }

    #[test]
    fn cie_lab_color_search_deduplicates_asset_and_ranks_nearest_first() {
        let dir = TempDir::new().unwrap();
        let db = Database::open(dir.path().join("color.db")).unwrap();
        let folder = db
            .add_watched_folder(dir.path().to_str().unwrap(), None)
            .unwrap();

        let files = vec![
            ScannedFile {
                path: r"D:\A\slate.png".to_string(),
                rel_path: "slate.png".to_string(),
                filename: "slate.png".to_string(),
                ext: "png".to_string(),
                kind: AssetKind::Image,
                size_bytes: 500,
                mtime_ms: 100,
                pack_name: None,
                auto_tags: vec![],
            },
            ScannedFile {
                path: r"D:\A\red.png".to_string(),
                rel_path: "red.png".to_string(),
                filename: "red.png".to_string(),
                ext: "png".to_string(),
                kind: AssetKind::Image,
                size_bytes: 500,
                mtime_ms: 200,
                pack_name: None,
                auto_tags: vec![],
            },
        ];
        db.batch_upsert_scanned_files(folder.id, &files).unwrap();

        let lab1 = rgb_to_lab(64, 88, 129);
        let lab2 = rgb_to_lab(70, 94, 136);
        let lab_red = rgb_to_lab(200, 30, 43);

        db.update_asset_media(
            1,
            &AssetMediaPatch {
                dominant_hex: Some("#405881".to_string()),
                colors: vec![
                    AssetColor {
                        rank: 0,
                        hex: "#405881".to_string(),
                        lab_l: lab1.l,
                        lab_a: lab1.a,
                        lab_b: lab1.b,
                        ratio: 0.6,
                    },
                    AssetColor {
                        rank: 1,
                        hex: "#465E88".to_string(),
                        lab_l: lab2.l,
                        lab_a: lab2.a,
                        lab_b: lab2.b,
                        ratio: 0.4,
                    },
                ],
                index_status: Some(IndexStatus::Ready),
                ..Default::default()
            },
        )
        .unwrap();

        db.update_asset_media(
            2,
            &AssetMediaPatch {
                dominant_hex: Some("#C81E2B".to_string()),
                colors: vec![AssetColor {
                    rank: 0,
                    hex: "#C81E2B".to_string(),
                    lab_l: lab_red.l,
                    lab_a: lab_red.a,
                    lab_b: lab_red.b,
                    ratio: 1.0,
                }],
                index_status: Some(IndexStatus::Ready),
                ..Default::default()
            },
        )
        .unwrap();

        let page = db
            .search_assets(&SearchQuery {
                color_hex: Some("#405881".to_string()),
                color_tolerance: Some(15.0),
                sort_by: SortBy::ColorDistance,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items.len(), 1);
        assert_eq!(page.items[0].id, 1);
    }

    #[test]
    fn filters_by_tags_and_or_smart_collection_duration_and_orientation() {
        let dir = TempDir::new().unwrap();
        let db = Database::open(dir.path().join("filters.db")).unwrap();
        let folder = db
            .add_watched_folder(dir.path().to_str().unwrap(), None)
            .unwrap();

        let files = vec![
            ScannedFile {
                path: r"D:\F\clip4k.mp4".to_string(),
                rel_path: "clip4k.mp4".to_string(),
                filename: "clip4k.mp4".to_string(),
                ext: "mp4".to_string(),
                kind: AssetKind::Video,
                size_bytes: 10_000,
                mtime_ms: 100,
                pack_name: Some("Cinema Pack".to_string()),
                auto_tags: vec![],
            },
            ScannedFile {
                path: r"D:\F\vertical.mp4".to_string(),
                rel_path: "02. Video/B-Roll/vertical.mp4".to_string(),
                filename: "vertical.mp4".to_string(),
                ext: "mp4".to_string(),
                kind: AssetKind::Video,
                size_bytes: 5_000,
                mtime_ms: 200,
                pack_name: None,
                auto_tags: vec![],
            },
        ];
        db.batch_upsert_scanned_files(folder.id, &files).unwrap();

        db.update_asset_media(
            1,
            &AssetMediaPatch {
                width: Some(3840),
                height: Some(2160),
                duration_ms: Some(12_000),
                index_status: Some(IndexStatus::Ready),
                ..Default::default()
            },
        )
        .unwrap();
        db.update_asset_media(
            2,
            &AssetMediaPatch {
                width: Some(1080),
                height: Some(1920),
                duration_ms: Some(3_000),
                index_status: Some(IndexStatus::Ready),
                ..Default::default()
            },
        )
        .unwrap();

        let t1 = db
            .mutate_tags(TagMutation::Create {
                name: "broll".to_string(),
                color_hex: None,
            })
            .unwrap()[0]
            .id;
        let t2 = db
            .mutate_tags(TagMutation::Create {
                name: "4k".to_string(),
                color_hex: None,
            })
            .unwrap()
            .into_iter()
            .find(|t| t.name == "4k")
            .unwrap()
            .id;

        db.mutate_tags(TagMutation::Attach {
            asset_ids: vec![1],
            tag_ids: vec![t1, t2],
        })
        .unwrap();
        db.mutate_tags(TagMutation::Attach {
            asset_ids: vec![2],
            tag_ids: vec![t1],
        })
        .unwrap();
        db.update_asset_meta(
            &[1],
            &AssetMetaPatch {
                rating: Some(4),
                is_favorite: Some(true),
                notes: None,
            },
        )
        .unwrap();

        let and_res = db
            .search_assets(&SearchQuery {
                tag_ids: vec![t1, t2],
                tag_mode: TagMatchMode::And,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(and_res.total, 1);
        assert_eq!(and_res.items[0].id, 1);

        let or_res = db
            .search_assets(&SearchQuery {
                tag_ids: vec![t1, t2],
                tag_mode: TagMatchMode::Or,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(or_res.total, 2);

        let four_k = db
            .search_assets(&SearchQuery {
                orientation: Some(OrientationFilter::FourK),
                duration_min_ms: Some(5_000),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(four_k.total, 1);

        let smart_q = serde_json::to_string(&SearchQuery {
            favorites_only: true,
            min_rating: Some(4),
            ..Default::default()
        })
        .unwrap();
        let cols = db
            .mutate_collections(CollectionMutation::Create {
                name: "Top Picks".to_string(),
                is_smart: true,
                query_json: Some(smart_q),
            })
            .unwrap();
        let smart_page = db
            .search_assets(&SearchQuery {
                collection_id: Some(cols[0].id),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(smart_page.total, 1);
        assert_eq!(smart_page.items[0].id, 1);

        let prefix_page = db
            .search_assets(&SearchQuery {
                rel_path_prefix: Some("02. Video/B-Roll".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(prefix_page.total, 1);
        assert_eq!(prefix_page.items[0].id, 2);

        let pack_page = db
            .search_assets(&SearchQuery {
                pack_name: Some("cinema pack".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(pack_page.total, 1);
        assert_eq!(pack_page.items[0].id, 1);
    }
}
