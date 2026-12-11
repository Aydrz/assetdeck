export type AssetKind =
  | "image"
  | "vector"
  | "raw"
  | "psd"
  | "audio"
  | "video"
  | "lut"
  | "font";

export type IndexStatus = "pending" | "ready" | "error";

export type TagMatchMode = "and" | "or";

export type OrientationFilter = "landscape" | "portrait" | "square" | "four_k";

export type MissingFilter = "available_only" | "missing_only" | "all";

export type SortBy =
  | "mtime_desc"
  | "mtime_asc"
  | "name_asc"
  | "name_desc"
  | "size_desc"
  | "rating_desc"
  | "duration_desc"
  | "relevance"
  | "color_distance";

export type ThemeMode = "dark" | "light";

export interface WatchedFolder {
  id: number;
  path: string;
  label: string;
  enabled: boolean;
  last_scan_at: number | null;
  created_at: number;
}

export interface WatchedFolderSummary {
  id: number;
  path: string;
  label: string;
  enabled: boolean;
  asset_count: number;
  missing_count: number;
  online: boolean;
  last_scan_at: number | null;
}

export interface RemoveSummary {
  folder_id: number;
  removed_assets: number;
}

export interface ScanSummary {
  folder_id: number;
  scanned_total: number;
  inserted: number;
  updated: number;
  unchanged: number;
  marked_missing: number;
  restored: number;
  offline: boolean;
}

export interface Asset {
  id: number;
  folder_id: number;
  path: string;
  rel_path: string;
  filename: string;
  ext: string;
  kind: AssetKind;
  size_bytes: number;
  mtime_ms: number;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  sample_rate: number | null;
  channels: number | null;
  font_family: string | null;
  font_style: string | null;
  lut_size: number | null;
  dominant_hex: string | null;
  thumb_key: string | null;
  sprite_frames: number;
  waveform_peaks: number[] | null;
  rating: number;
  is_favorite: boolean;
  notes: string;
  is_missing: boolean;
  index_status: IndexStatus;
  error_msg: string | null;
  created_at: number;
  updated_at: number;
}

export interface AssetColor {
  rank: number;
  hex: string;
  lab_l: number;
  lab_a: number;
  lab_b: number;
  ratio: number;
}

export interface Tag {
  id: number;
  name: string;
  color_hex: string | null;
}

export interface TagSummary {
  id: number;
  name: string;
  color_hex: string | null;
  asset_count: number;
}

export interface Collection {
  id: number;
  name: string;
  is_smart: boolean;
  query_json: string | null;
  sort_order: number;
  created_at: number;
}

export interface CollectionSummary {
  id: number;
  name: string;
  is_smart: boolean;
  query_json: string | null;
  sort_order: number;
  asset_count: number;
}

export interface AssetDetail {
  asset: Asset;
  colors: AssetColor[];
  tags: Tag[];
  collections: Collection[];
}

export interface AssetMetaPatch {
  rating?: number | null;
  is_favorite?: boolean | null;
  notes?: string | null;
}

export interface SearchQuery {
  text?: string | null;
  kinds?: AssetKind[];
  exts?: string[];
  tag_ids?: number[];
  tag_mode?: TagMatchMode;
  collection_id?: number | null;
  favorites_only?: boolean;
  untagged_only?: boolean;
  min_rating?: number | null;
  color_hex?: string | null;
  color_tolerance?: number | null;
  duration_min_ms?: number | null;
  duration_max_ms?: number | null;
  orientation?: OrientationFilter | null;
  missing_filter?: MissingFilter;
  folder_id?: number | null;
  sort_by?: SortBy;
  offset?: number;
  limit?: number | null;
}

export interface SearchFacets {
  by_kind: Record<string, number>;
  untagged_count: number;
  favorite_count: number;
  missing_count: number;
}

export interface SearchPage {
  items: Asset[];
  total: number;
  facets: SearchFacets;
}

export type TagMutation =
  | { action: "create"; name: string; color_hex: string | null }
  | { action: "rename"; tag_id: number; name: string }
  | { action: "delete"; tag_id: number }
  | { action: "attach"; asset_ids: number[]; tag_ids: number[] }
  | { action: "detach"; asset_ids: number[]; tag_ids: number[] };

export type CollectionMutation =
  | {
      action: "create";
      name: string;
      is_smart: boolean;
      query_json: string | null;
    }
  | { action: "rename"; collection_id: number; name: string }
  | { action: "update_smart_query"; collection_id: number; query_json: string }
  | { action: "delete"; collection_id: number }
  | { action: "add_assets"; collection_id: number; asset_ids: number[] }
  | { action: "remove_assets"; collection_id: number; asset_ids: number[] };

export interface DragResult {
  status: "dropped" | "cancelled" | "no_valid_files";
  dragged_count: number;
  skipped_missing: number;
}

export interface CacheStats {
  thumb_count: number;
  sprite_count: number;
  total_bytes: number;
}

export interface PurgeResult {
  removed_files: number;
  freed_bytes: number;
}

export interface AppSettings {
  theme: ThemeMode;
  ffmpeg_path: string | null;
  lut_sample_path: string | null;
  hover_audio: boolean;
  cache_limit_mb: number;
}

export interface FfmpegStatus {
  available: boolean;
  ffmpeg_path: string | null;
  ffprobe_path: string | null;
  version: string | null;
}

export interface AppSettingsResponse {
  settings: AppSettings;
  ffmpeg_status: FfmpegStatus;
}

export interface IndexProgressEvent {
  state: "idle" | "scanning" | "extracting";
  scanned: number;
  processed: number;
  total: number;
  currentFolder: string | null;
}

export interface AssetUpdatedEvent {
  assetIds: number[];
}

export interface WatcherDeltaEvent {
  added: number;
  modified: number;
  missing: number;
}

export type ExternalDropEvent =
  | { type: "enter"; paths: string[] }
  | { type: "drop"; paths: string[] }
  | { type: "leave" };

export type KindTabId = "all" | "audio" | "video" | "lut" | "font" | "visual";

export type LibraryScope = "all" | "untagged" | "favorites" | "missing";
