use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AssetKind {
    Image,
    Vector,
    Raw,
    Psd,
    Audio,
    Video,
    Lut,
    Preset,
    Font,
}

impl AssetKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Vector => "vector",
            Self::Raw => "raw",
            Self::Psd => "psd",
            Self::Audio => "audio",
            Self::Video => "video",
            Self::Lut => "lut",
            Self::Preset => "preset",
            Self::Font => "font",
        }
    }

    pub fn from_db_str(s: &str) -> Option<Self> {
        match s {
            "image" => Some(Self::Image),
            "vector" => Some(Self::Vector),
            "raw" => Some(Self::Raw),
            "psd" => Some(Self::Psd),
            "audio" => Some(Self::Audio),
            "video" => Some(Self::Video),
            "lut" => Some(Self::Lut),
            "preset" => Some(Self::Preset),
            "font" => Some(Self::Font),
            _ => None,
        }
    }

    pub fn from_extension(ext_lower: &str) -> Option<Self> {
        match ext_lower {
            "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "tif" | "tiff" | "ico" => {
                Some(Self::Image)
            }
            "svg" => Some(Self::Vector),
            "arw" | "cr2" | "cr3" | "nef" | "dng" | "raf" => Some(Self::Raw),
            "psd" => Some(Self::Psd),
            "mp3" | "wav" | "flac" | "ogg" | "m4a" | "aac" => Some(Self::Audio),
            "mp4" | "mov" | "webm" | "mkv" => Some(Self::Video),
            "cube" => Some(Self::Lut),
            "xmp" => Some(Self::Preset),
            "ttf" | "otf" | "woff2" => Some(Self::Font),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LutSpace {
    Log,
    #[default]
    Rec709,
}

impl LutSpace {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Log => "log",
            Self::Rec709 => "rec709",
        }
    }

    pub fn tag_name(&self) -> &'static str {
        match self {
            Self::Log => "lut-log",
            Self::Rec709 => "lut-rec709",
        }
    }

    pub fn opposite_tag_name(&self) -> &'static str {
        match self {
            Self::Log => "lut-rec709",
            Self::Rec709 => "lut-log",
        }
    }

    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "log" => Some(Self::Log),
            "rec709" | "rec.709" | "709" => Some(Self::Rec709),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IndexStatus {
    Pending,
    Ready,
    Error,
}

impl IndexStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Ready => "ready",
            Self::Error => "error",
        }
    }

    pub fn from_db_str(s: &str) -> Self {
        match s {
            "ready" => Self::Ready,
            "error" => Self::Error,
            _ => Self::Pending,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchedFolder {
    pub id: i64,
    pub path: String,
    pub label: String,
    pub enabled: bool,
    pub last_scan_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchedFolderSummary {
    pub id: i64,
    pub path: String,
    pub label: String,
    pub enabled: bool,
    pub asset_count: i64,
    pub missing_count: i64,
    pub online: bool,
    pub last_scan_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoveSummary {
    pub folder_id: i64,
    pub removed_assets: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Asset {
    pub id: i64,
    pub folder_id: i64,
    pub path: String,
    pub rel_path: String,
    pub filename: String,
    pub ext: String,
    pub kind: AssetKind,
    pub size_bytes: i64,
    pub mtime_ms: i64,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub duration_ms: Option<i64>,
    pub sample_rate: Option<i64>,
    pub channels: Option<i64>,
    pub font_family: Option<String>,
    pub font_style: Option<String>,
    pub lut_size: Option<i64>,
    pub lut_space: Option<String>,
    pub pack_name: Option<String>,
    pub audio_bpm: Option<f64>,
    pub content_hash: Option<String>,
    pub has_alpha: bool,
    pub dominant_hex: Option<String>,
    pub thumb_key: Option<String>,
    pub sprite_frames: i64,
    pub waveform_peaks: Option<Vec<u8>>,
    pub rating: u8,
    pub is_favorite: bool,
    pub notes: String,
    pub is_missing: bool,
    pub index_status: IndexStatus,
    pub error_msg: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetColor {
    pub rank: u8,
    pub hex: String,
    pub lab_l: f64,
    pub lab_a: f64,
    pub lab_b: f64,
    pub ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tag {
    pub id: i64,
    pub name: String,
    pub color_hex: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TagSummary {
    pub id: i64,
    pub name: String,
    pub color_hex: Option<String>,
    pub asset_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub is_smart: bool,
    pub query_json: Option<String>,
    pub sort_order: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CollectionSummary {
    pub id: i64,
    pub name: String,
    pub is_smart: bool,
    pub query_json: Option<String>,
    pub sort_order: i64,
    pub asset_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetDetail {
    pub asset: Asset,
    pub colors: Vec<AssetColor>,
    pub tags: Vec<Tag>,
    pub collections: Vec<Collection>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannedFile {
    pub path: String,
    pub rel_path: String,
    pub filename: String,
    pub ext: String,
    pub kind: AssetKind,
    pub size_bytes: i64,
    pub mtime_ms: i64,
    #[serde(default)]
    pub pack_name: Option<String>,
    #[serde(default)]
    pub auto_tags: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ScanSummary {
    pub folder_id: i64,
    pub scanned_total: usize,
    pub inserted: usize,
    pub updated: usize,
    pub unchanged: usize,
    pub marked_missing: usize,
    pub restored: usize,
    pub offline: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AssetMediaPatch {
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub duration_ms: Option<i64>,
    pub sample_rate: Option<i64>,
    pub channels: Option<i64>,
    pub font_family: Option<String>,
    pub font_style: Option<String>,
    pub lut_size: Option<i64>,
    pub lut_space: Option<String>,
    pub audio_bpm: Option<f64>,
    pub has_alpha: Option<bool>,
    pub dominant_hex: Option<String>,
    pub thumb_key: Option<String>,
    pub sprite_frames: Option<i64>,
    pub waveform_peaks: Option<Vec<u8>>,
    pub colors: Vec<AssetColor>,
    pub auto_tags: Vec<String>,
    pub index_status: Option<IndexStatus>,
    pub error_msg: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AssetMetaPatch {
    pub rating: Option<u8>,
    pub is_favorite: Option<bool>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TagMatchMode {
    #[default]
    And,
    Or,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrientationFilter {
    Landscape,
    Portrait,
    Square,
    FourK,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MissingFilter {
    #[default]
    AvailableOnly,
    MissingOnly,
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortBy {
    #[default]
    MtimeDesc,
    MtimeAsc,
    NameAsc,
    NameDesc,
    SizeDesc,
    RatingDesc,
    DurationDesc,
    Relevance,
    ColorDistance,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SearchQuery {
    pub text: Option<String>,
    #[serde(default)]
    pub kinds: Vec<AssetKind>,
    #[serde(default)]
    pub exts: Vec<String>,
    #[serde(default)]
    pub tag_ids: Vec<i64>,
    #[serde(default)]
    pub tag_mode: TagMatchMode,
    pub collection_id: Option<i64>,
    #[serde(default)]
    pub favorites_only: bool,
    #[serde(default)]
    pub untagged_only: bool,
    pub min_rating: Option<u8>,
    pub color_hex: Option<String>,
    pub color_tolerance: Option<f64>,
    pub duration_min_ms: Option<i64>,
    pub duration_max_ms: Option<i64>,
    pub orientation: Option<OrientationFilter>,
    #[serde(default)]
    pub missing_filter: MissingFilter,
    pub folder_id: Option<i64>,
    #[serde(default)]
    pub rel_path_prefix: Option<String>,
    #[serde(default)]
    pub exact_dir_only: bool,
    #[serde(default)]
    pub pack_name: Option<String>,
    #[serde(default)]
    pub sort_by: SortBy,
    #[serde(default)]
    pub offset: u64,
    pub limit: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SearchFacets {
    pub by_kind: BTreeMap<String, i64>,
    pub untagged_count: i64,
    pub favorite_count: i64,
    pub missing_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchPage {
    pub items: Vec<Asset>,
    pub total: i64,
    pub facets: SearchFacets,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum TagMutation {
    Create { name: String, color_hex: Option<String> },
    Rename { tag_id: i64, name: String },
    Delete { tag_id: i64 },
    Attach { asset_ids: Vec<i64>, tag_ids: Vec<i64> },
    Detach { asset_ids: Vec<i64>, tag_ids: Vec<i64> },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum CollectionMutation {
    Create {
        name: String,
        is_smart: bool,
        query_json: Option<String>,
    },
    Rename {
        collection_id: i64,
        name: String,
    },
    UpdateSmartQuery {
        collection_id: i64,
        query_json: String,
    },
    Delete {
        collection_id: i64,
    },
    AddAssets {
        collection_id: i64,
        asset_ids: Vec<i64>,
    },
    RemoveAssets {
        collection_id: i64,
        asset_ids: Vec<i64>,
    },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CacheStats {
    pub thumb_count: usize,
    pub sprite_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PurgeResult {
    pub removed_files: usize,
    pub freed_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubfolderNode {
    pub name: String,
    pub rel_path_prefix: String,
    pub asset_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackSummary {
    pub name: String,
    pub asset_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CategoryBranch {
    pub key: String,
    pub kinds: Vec<AssetKind>,
    pub asset_count: i64,
    pub subfolders: Vec<SubfolderNode>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CategoryTree {
    pub branches: Vec<CategoryBranch>,
    pub packs: Vec<PackSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderPreviewNode {
    pub name: String,
    pub rel_path_prefix: String,
    pub folder_id: Option<i64>,
    pub abs_path: Option<String>,
    pub asset_count: i64,
    pub direct_asset_count: i64,
    pub subfolder_count: i64,
    pub total_bytes: u64,
    pub kind_counts: BTreeMap<String, i64>,
    pub preview_assets: Vec<Asset>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FolderListing {
    pub parent_prefix: String,
    pub current_abs_path: Option<String>,
    pub current_folder_id: Option<i64>,
    pub direct_asset_count: i64,
    pub total_asset_count: i64,
    pub children: Vec<FolderPreviewNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScaffoldResult {
    pub root_path: String,
    pub folder: WatchedFolder,
    pub created_dirs: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OrganizeMode {
    #[default]
    Copy,
    Move,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizePlanRequest {
    pub source_dir: String,
    pub target_root: String,
    #[serde(default)]
    pub mode: OrganizeMode,
    #[serde(default = "default_true")]
    pub standardize_names: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizePlanItem {
    pub source_path: String,
    pub target_path: String,
    pub target_subfolder: String,
    pub new_filename: String,
    pub kind: AssetKind,
    pub classification: String,
    pub size_bytes: i64,
    pub pack_name: Option<String>,
    pub collision_renamed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizePlan {
    pub source_dir: String,
    pub target_root: String,
    pub mode: OrganizeMode,
    pub standardize_names: bool,
    pub items: Vec<OrganizePlanItem>,
    pub total_files: usize,
    pub total_bytes: u64,
    pub skipped_unsupported: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizeExecuteRequest {
    pub source_dir: String,
    pub target_root: String,
    #[serde(default)]
    pub mode: OrganizeMode,
    #[serde(default = "default_true")]
    pub standardize_names: bool,
    pub items: Vec<OrganizePlanItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizeExecutionResult {
    pub batch_id: String,
    pub mode: OrganizeMode,
    pub succeeded: usize,
    pub failed: usize,
    pub errors: Vec<String>,
    pub target_folder_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UndoBatchSummary {
    pub batch_id: String,
    pub created_at: i64,
    pub mode: OrganizeMode,
    pub source_dir: String,
    pub target_root: String,
    pub item_count: usize,
    pub reverted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UndoExecutionResult {
    pub batch_id: String,
    pub reverted_count: usize,
    pub failed_count: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioTrimResult {
    pub path: String,
    pub duration_ms: i64,
    pub sample_rate: i64,
    pub channels: i64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DuplicateGroup {
    pub content_hash: String,
    pub size_bytes: i64,
    pub reclaimable_bytes: u64,
    pub assets: Vec<Asset>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DuplicateReport {
    pub groups: Vec<DuplicateGroup>,
    pub total_groups: usize,
    pub total_duplicate_files: usize,
    pub total_reclaimable_bytes: u64,
    pub hashed_files: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TrashDuplicatesResult {
    pub trashed_count: usize,
    pub freed_bytes: u64,
    pub skipped_ids: Vec<i64>,
    pub errors: Vec<String>,
}
