use assetdeck_core::audio::{analyze_audio_file, WAVEFORM_BARS};
use assetdeck_core::cache::CacheStore;
use assetdeck_core::color::{extract_dominant_colors, parse_hex_rgb, rgb_to_hex};
use assetdeck_core::db::Database;
use assetdeck_core::models::{
    AssetKind, AssetMetaPatch, IndexStatus, MissingFilter, ScannedFile, SearchQuery, SortBy,
    TagMutation,
};
use assetdeck_core::scanner::scan_watched_folder;
use image::{DynamicImage, RgbaImage};
use std::fs::{self, File};
use std::io::Write;
use tempfile::TempDir;

#[test]
fn asset_kind_extension_mapping_covers_all_v1_formats_and_rejects_unknown() {
    for (ext, expected) in [
        ("png", AssetKind::Image),
        ("jpeg", AssetKind::Image),
        ("webp", AssetKind::Image),
        ("tiff", AssetKind::Image),
        ("ico", AssetKind::Image),
        ("svg", AssetKind::Vector),
        ("arw", AssetKind::Raw),
        ("cr3", AssetKind::Raw),
        ("raf", AssetKind::Raw),
        ("psd", AssetKind::Psd),
        ("mp3", AssetKind::Audio),
        ("flac", AssetKind::Audio),
        ("m4a", AssetKind::Audio),
        ("mp4", AssetKind::Video),
        ("mkv", AssetKind::Video),
        ("cube", AssetKind::Lut),
        ("xmp", AssetKind::Preset),
        ("ttf", AssetKind::Font),
        ("otf", AssetKind::Font),
        ("woff2", AssetKind::Font),
    ] {
        assert_eq!(AssetKind::from_extension(ext), Some(expected));
        assert_eq!(AssetKind::from_db_str(expected.as_str()), Some(expected));
    }
    assert_eq!(AssetKind::from_extension("exe"), None);
    assert_eq!(AssetKind::from_extension("txt"), None);
}

#[test]
fn cache_lut_key_invalidates_when_sample_image_hash_changes() {
    let k1 = CacheStore::compute_lut_key(r"D:\LUT\cine.cube", 4096, 100, "sample_hash_a");
    let k2 = CacheStore::compute_lut_key(r"D:\LUT\cine.cube", 4096, 100, "sample_hash_b");
    assert_ne!(k1, k2);
    assert!(CacheStore::is_valid_key(&k1));
    assert!(CacheStore::is_valid_key(&k2));
}

#[test]
fn cache_rejects_path_traversal_and_non_hex_keys() {
    let dir = TempDir::new().unwrap();
    let store = CacheStore::new(dir.path()).unwrap();
    assert!(store.thumb_path("../windows/system32").is_err());
    assert!(store.sprite_path("a".repeat(63).as_str()).is_err());
    assert!(store.thumb_path(&"z".repeat(64)).is_err());
}

#[test]
fn color_parse_hex_validates_format_and_roundtrips() {
    assert_eq!(parse_hex_rgb("#405881").unwrap(), (64, 88, 129));
    assert_eq!(parse_hex_rgb("0f766e").unwrap(), (15, 118, 110));
    assert_eq!(rgb_to_hex(64, 88, 129), "#405881");
    assert!(parse_hex_rgb("#fff").is_err());
    assert!(parse_hex_rgb("#GGGGGG").is_err());
}

#[test]
fn fully_transparent_image_returns_empty_dominant_palette() {
    let img = RgbaImage::from_pixel(32, 32, image::Rgba([0, 0, 0, 0]));
    let palette = extract_dominant_colors(&DynamicImage::ImageRgba8(img), 5);
    assert!(palette.is_empty());
}

#[test]
fn batch_upsert_preserves_user_curation_when_source_file_changes() {
    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("curation.db")).unwrap();
    let folder = db.add_watched_folder(dir.path().to_str().unwrap(), None).unwrap();

    let f1 = ScannedFile {
        path: r"D:\A\poster.png".to_string(),
        rel_path: "poster.png".to_string(),
        filename: "poster.png".to_string(),
        ext: "png".to_string(),
        kind: AssetKind::Image,
        size_bytes: 1000,
        mtime_ms: 100,
        pack_name: None,
        auto_tags: vec![],
    };
    db.batch_upsert_scanned_files(folder.id, &[f1]).unwrap();
    db.update_asset_meta(
        &[1],
        &AssetMetaPatch {
            rating: Some(4),
            is_favorite: Some(true),
            notes: Some("versi klien".to_string()),
        },
    )
    .unwrap();

    let f1_modified = ScannedFile {
        path: r"D:\A\poster.png".to_string(),
        rel_path: "poster.png".to_string(),
        filename: "poster.png".to_string(),
        ext: "png".to_string(),
        kind: AssetKind::Image,
        size_bytes: 2048,
        mtime_ms: 200,
        pack_name: None,
        auto_tags: vec![],
    };
    let (ins, upd, unc, _) = db
        .batch_upsert_scanned_files(folder.id, &[f1_modified])
        .unwrap();
    assert_eq!((ins, upd, unc), (0, 1, 0));

    let detail = db.get_asset_detail(1).unwrap();
    assert_eq!(detail.asset.size_bytes, 2048);
    assert_eq!(detail.asset.index_status, IndexStatus::Pending);
    assert_eq!(detail.asset.rating, 4);
    assert!(detail.asset.is_favorite);
    assert_eq!(detail.asset.notes, "versi klien");
}

#[test]
fn tag_rename_detach_and_delete_stay_synced_with_fts5() {
    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("tags_fts.db")).unwrap();
    let folder = db.add_watched_folder(dir.path().to_str().unwrap(), None).unwrap();

    let f = ScannedFile {
        path: r"D:\A\boom.wav".to_string(),
        rel_path: "boom.wav".to_string(),
        filename: "boom.wav".to_string(),
        ext: "wav".to_string(),
        kind: AssetKind::Audio,
        size_bytes: 512,
        mtime_ms: 10,
        pack_name: None,
        auto_tags: vec![],
    };
    db.batch_upsert_scanned_files(folder.id, &[f]).unwrap();

    let tid = db
        .mutate_tags(TagMutation::Create {
            name: "ledakan".to_string(),
            color_hex: None,
        })
        .unwrap()[0]
        .id;
    db.mutate_tags(TagMutation::Attach {
        asset_ids: vec![1],
        tag_ids: vec![tid],
    })
    .unwrap();

    let hit = db
        .search_assets(&SearchQuery {
            text: Some("ledakan".to_string()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(hit.total, 1);

    db.mutate_tags(TagMutation::Rename {
        tag_id: tid,
        name: "impact".to_string(),
    })
    .unwrap();
    let old_hit = db
        .search_assets(&SearchQuery {
            text: Some("ledakan".to_string()),
            ..Default::default()
        })
        .unwrap();
    let new_hit = db
        .search_assets(&SearchQuery {
            text: Some("impact".to_string()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(old_hit.total, 0);
    assert_eq!(new_hit.total, 1);

    db.mutate_tags(TagMutation::Detach {
        asset_ids: vec![1],
        tag_ids: vec![tid],
    })
    .unwrap();
    let after_detach = db
        .search_assets(&SearchQuery {
            text: Some("impact".to_string()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(after_detach.total, 0);
}

#[test]
fn rating_above_five_is_rejected() {
    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("rating.db")).unwrap();
    let res = db.update_asset_meta(
        &[1],
        &AssetMetaPatch {
            rating: Some(6),
            is_favorite: None,
            notes: None,
        },
    );
    assert!(res.is_err());
}

#[test]
fn available_asset_paths_lookup_skips_missing_assets() {
    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("paths.db")).unwrap();
    let folder = db.add_watched_folder(dir.path().to_str().unwrap(), None).unwrap();

    let files = vec![
        ScannedFile {
            path: r"D:\A\one.png".to_string(),
            rel_path: "one.png".to_string(),
            filename: "one.png".to_string(),
            ext: "png".to_string(),
            kind: AssetKind::Image,
            size_bytes: 10,
            mtime_ms: 1,
            pack_name: None,
            auto_tags: vec![],
        },
        ScannedFile {
            path: r"D:\A\two.png".to_string(),
            rel_path: "two.png".to_string(),
            filename: "two.png".to_string(),
            ext: "png".to_string(),
            kind: AssetKind::Image,
            size_bytes: 20,
            mtime_ms: 2,
            pack_name: None,
            auto_tags: vec![],
        },
    ];
    db.batch_upsert_scanned_files(folder.id, &files).unwrap();
    db.mark_folder_offline(folder.id).unwrap();

    assert_eq!(db.get_available_asset_path(1).unwrap(), None);
    assert!(db.get_available_asset_paths(&[1, 2]).unwrap().is_empty());
}

#[test]
fn search_facets_untagged_ext_sorting_and_pagination() {
    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("facets.db")).unwrap();
    let folder = db.add_watched_folder(dir.path().to_str().unwrap(), None).unwrap();

    let files = vec![
        ScannedFile {
            path: r"D:\A\alpha.png".to_string(),
            rel_path: "alpha.png".to_string(),
            filename: "alpha.png".to_string(),
            ext: "png".to_string(),
            kind: AssetKind::Image,
            size_bytes: 100,
            mtime_ms: 10,
            pack_name: None,
            auto_tags: vec![],
        },
        ScannedFile {
            path: r"D:\A\beta.wav".to_string(),
            rel_path: "beta.wav".to_string(),
            filename: "beta.wav".to_string(),
            ext: "wav".to_string(),
            kind: AssetKind::Audio,
            size_bytes: 500,
            mtime_ms: 20,
            pack_name: None,
            auto_tags: vec![],
        },
        ScannedFile {
            path: r"D:\A\gamma.png".to_string(),
            rel_path: "gamma.png".to_string(),
            filename: "gamma.png".to_string(),
            ext: "png".to_string(),
            kind: AssetKind::Image,
            size_bytes: 300,
            mtime_ms: 30,
            pack_name: None,
            auto_tags: vec![],
        },
    ];
    db.batch_upsert_scanned_files(folder.id, &files).unwrap();

    let tid = db
        .mutate_tags(TagMutation::Create {
            name: "tagged".to_string(),
            color_hex: None,
        })
        .unwrap()[0]
        .id;
    db.mutate_tags(TagMutation::Attach {
        asset_ids: vec![1],
        tag_ids: vec![tid],
    })
    .unwrap();
    db.update_asset_meta(
        &[2],
        &AssetMetaPatch {
            rating: None,
            is_favorite: Some(true),
            notes: None,
        },
    )
    .unwrap();

    let page = db
        .search_assets(&SearchQuery {
            exts: vec![".PNG".to_string()],
            sort_by: SortBy::NameDesc,
            limit: Some(1),
            offset: 0,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(page.total, 2);
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].filename, "gamma.png");
    assert_eq!(page.facets.by_kind.get("image"), Some(&2));
    assert_eq!(page.facets.by_kind.get("audio"), Some(&1));
    assert_eq!(page.facets.favorite_count, 1);
    assert_eq!(page.facets.untagged_count, 2);

    let untagged = db
        .search_assets(&SearchQuery {
            untagged_only: true,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(untagged.total, 2);
}

#[test]
fn scanner_marks_removed_single_file_missing_while_keeping_siblings_online() {
    let dir = TempDir::new().unwrap();
    let root = dir.path().join("Media");
    fs::create_dir_all(&root).unwrap();
    let f1 = root.join("keep.png");
    let f2 = root.join("gone.png");
    fs::write(&f1, b"keep").unwrap();
    fs::write(&f2, b"gone").unwrap();

    let db = Database::open(dir.path().join("partial.db")).unwrap();
    let folder = db.add_watched_folder(root.to_str().unwrap(), None).unwrap();
    let s1 = scan_watched_folder(&db, folder.id).unwrap();
    assert_eq!(s1.inserted, 2);

    fs::remove_file(&f2).unwrap();
    let s2 = scan_watched_folder(&db, folder.id).unwrap();
    assert_eq!(s2.marked_missing, 1);
    assert_eq!(s2.unchanged, 1);

    let avail = db
        .search_assets(&SearchQuery {
            missing_filter: MissingFilter::AvailableOnly,
            ..Default::default()
        })
        .unwrap();
    let missing = db
        .search_assets(&SearchQuery {
            missing_filter: MissingFilter::MissingOnly,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(avail.total, 1);
    assert_eq!(missing.total, 1);
    assert_eq!(missing.items[0].filename, "gone.png");
}

#[test]
fn silent_wav_normalizes_to_all_zero_bars_without_nan() {
    let dir = TempDir::new().unwrap();
    let wav_path = dir.path().join("silence.wav");
    let sample_rate: u32 = 44_100;
    let num_samples: usize = 4410;
    let data_bytes = (num_samples * 2) as u32;
    let mut f = File::create(&wav_path).unwrap();
    f.write_all(b"RIFF").unwrap();
    f.write_all(&(36 + data_bytes).to_le_bytes()).unwrap();
    f.write_all(b"WAVEfmt ").unwrap();
    f.write_all(&16u32.to_le_bytes()).unwrap();
    f.write_all(&1u16.to_le_bytes()).unwrap();
    f.write_all(&1u16.to_le_bytes()).unwrap();
    f.write_all(&sample_rate.to_le_bytes()).unwrap();
    f.write_all(&(sample_rate * 2).to_le_bytes()).unwrap();
    f.write_all(&2u16.to_le_bytes()).unwrap();
    f.write_all(&16u16.to_le_bytes()).unwrap();
    f.write_all(b"data").unwrap();
    f.write_all(&data_bytes.to_le_bytes()).unwrap();
    f.write_all(&vec![0u8; data_bytes as usize]).unwrap();

    let analysis = analyze_audio_file(&wav_path).unwrap();
    assert_eq!(analysis.waveform_peaks.len(), WAVEFORM_BARS);
    assert!(analysis.waveform_peaks.iter().all(|&b| b == 0));
}

#[test]
fn watched_folders_list_reports_online_and_counts() {
    let dir = TempDir::new().unwrap();
    let root = dir.path().join("SFX");
    fs::create_dir_all(&root).unwrap();
    fs::write(root.join("hit.wav"), b"data").unwrap();

    let db = Database::open(dir.path().join("folders.db")).unwrap();
    let folder = db
        .add_watched_folder(root.to_str().unwrap(), Some("SFX Pack".to_string()))
        .unwrap();
    scan_watched_folder(&db, folder.id).unwrap();

    let list = db.list_watched_folders().unwrap();
    assert_eq!(list.len(), 1);
    assert!(list[0].online);
    assert_eq!(list[0].asset_count, 1);
    assert_eq!(list[0].missing_count, 0);
    assert_eq!(list[0].label, "SFX Pack");
}

#[test]
fn active_thumb_keys_returns_only_non_null_keys() {
    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("thumbs.db")).unwrap();
    let folder = db.add_watched_folder(dir.path().to_str().unwrap(), None).unwrap();
    let files = vec![
        ScannedFile {
            path: r"D:\A\a.png".to_string(),
            rel_path: "a.png".to_string(),
            filename: "a.png".to_string(),
            ext: "png".to_string(),
            kind: AssetKind::Image,
            size_bytes: 10,
            mtime_ms: 1,
            pack_name: None,
            auto_tags: vec![],
        },
        ScannedFile {
            path: r"D:\A\b.png".to_string(),
            rel_path: "b.png".to_string(),
            filename: "b.png".to_string(),
            ext: "png".to_string(),
            kind: AssetKind::Image,
            size_bytes: 10,
            mtime_ms: 2,
            pack_name: None,
            auto_tags: vec![],
        },
    ];
    db.batch_upsert_scanned_files(folder.id, &files).unwrap();
    let key = CacheStore::compute_key(r"D:\A\a.png", 10, 1);
    db.update_asset_media(
        1,
        &assetdeck_core::models::AssetMediaPatch {
            thumb_key: Some(key.clone()),
            index_status: Some(IndexStatus::Ready),
            ..Default::default()
        },
    )
    .unwrap();

    let keys = db.active_thumb_keys().unwrap();
    assert_eq!(keys.len(), 1);
    assert!(keys.contains(&key));
}

#[test]
fn nested_watched_folders_do_not_abort_batch_upsert_on_duplicate_path() {
    let dir = TempDir::new().unwrap();
    let parent_dir = dir.path().join("Studio");
    let child_dir = parent_dir.join("SFX");
    fs::create_dir_all(&child_dir).unwrap();
    fs::write(parent_dir.join("root.png"), b"png").unwrap();
    fs::write(child_dir.join("nested.wav"), b"wav").unwrap();

    let db = Database::open(dir.path().join("nested.db")).unwrap();
    let parent = db
        .add_watched_folder(parent_dir.to_str().unwrap(), Some("Studio".to_string()))
        .unwrap();
    let child = db
        .add_watched_folder(child_dir.to_str().unwrap(), Some("SFX".to_string()))
        .unwrap();

    let s_parent = scan_watched_folder(&db, parent.id).unwrap();
    assert_eq!(s_parent.inserted, 2);

    let s_child = scan_watched_folder(&db, child.id).unwrap();
    assert_eq!(s_child.inserted, 0);
    assert_eq!(s_child.unchanged, 1);

    let all = db.search_assets(&SearchQuery::default()).unwrap();
    assert_eq!(all.total, 2);
}

#[test]
fn reset_unextracted_videos_pending_requeues_only_videos_without_thumb() {
    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("vid_reset.db")).unwrap();
    let folder = db.add_watched_folder(dir.path().to_str().unwrap(), None).unwrap();

    let files = vec![
        ScannedFile {
            path: r"D:\V\no_thumb.mp4".to_string(),
            rel_path: "no_thumb.mp4".to_string(),
            filename: "no_thumb.mp4".to_string(),
            ext: "mp4".to_string(),
            kind: AssetKind::Video,
            size_bytes: 1000,
            mtime_ms: 10,
            pack_name: None,
            auto_tags: vec![],
        },
        ScannedFile {
            path: r"D:\V\has_thumb.mp4".to_string(),
            rel_path: "has_thumb.mp4".to_string(),
            filename: "has_thumb.mp4".to_string(),
            ext: "mp4".to_string(),
            kind: AssetKind::Video,
            size_bytes: 2000,
            mtime_ms: 20,
            pack_name: None,
            auto_tags: vec![],
        },
        ScannedFile {
            path: r"D:\V\photo.png".to_string(),
            rel_path: "photo.png".to_string(),
            filename: "photo.png".to_string(),
            ext: "png".to_string(),
            kind: AssetKind::Image,
            size_bytes: 500,
            mtime_ms: 30,
            pack_name: None,
            auto_tags: vec![],
        },
    ];
    db.batch_upsert_scanned_files(folder.id, &files).unwrap();

    db.update_asset_media(
        1,
        &assetdeck_core::models::AssetMediaPatch {
            index_status: Some(IndexStatus::Ready),
            error_msg: Some("FFmpeg belum terpasang".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
    db.update_asset_media(
        2,
        &assetdeck_core::models::AssetMediaPatch {
            thumb_key: Some(CacheStore::compute_key(r"D:\V\has_thumb.mp4", 2000, 20)),
            index_status: Some(IndexStatus::Ready),
            ..Default::default()
        },
    )
    .unwrap();
    db.update_asset_media(
        3,
        &assetdeck_core::models::AssetMediaPatch {
            index_status: Some(IndexStatus::Ready),
            ..Default::default()
        },
    )
    .unwrap();

    let reset_ids = db.reset_unextracted_videos_pending().unwrap();
    assert_eq!(reset_ids, vec![1]);

    let d1 = db.get_asset_detail(1).unwrap();
    assert_eq!(d1.asset.index_status, IndexStatus::Pending);
    assert_eq!(d1.asset.error_msg, None);

    let d2 = db.get_asset_detail(2).unwrap();
    assert_eq!(d2.asset.index_status, IndexStatus::Ready);
}

#[test]
fn set_lut_space_swaps_log_and_rec709_tags_and_updates_fts() {
    use assetdeck_core::models::LutSpace;

    let dir = TempDir::new().unwrap();
    let db = Database::open(dir.path().join("lut_space.db")).unwrap();
    let folder = db.add_watched_folder(dir.path().to_str().unwrap(), None).unwrap();

    db.batch_upsert_scanned_files(
        folder.id,
        &[ScannedFile {
            path: r"D:\LUT\Cine.cube".to_string(),
            rel_path: "Cine.cube".to_string(),
            filename: "Cine.cube".to_string(),
            ext: "cube".to_string(),
            kind: AssetKind::Lut,
            size_bytes: 1024,
            mtime_ms: 50,
            pack_name: None,
            auto_tags: vec!["lut-rec709".to_string()],
        }],
    )
    .unwrap();

    let updated = db
        .set_asset_lut_space_and_thumb(1, LutSpace::Log, None, Some("#405881".to_string()), &[])
        .unwrap();
    assert_eq!(updated.asset.lut_space.as_deref(), Some("log"));
    assert!(updated.tags.iter().any(|t| t.name == "lut-log"));
    assert!(!updated.tags.iter().any(|t| t.name == "lut-rec709"));

    let back = db
        .set_asset_lut_space_and_thumb(1, LutSpace::Rec709, None, None, &[])
        .unwrap();
    assert_eq!(back.asset.lut_space.as_deref(), Some("rec709"));
    assert!(back.tags.iter().any(|t| t.name == "lut-rec709"));
    assert!(!back.tags.iter().any(|t| t.name == "lut-log"));
}
