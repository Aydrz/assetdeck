import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  PREVIEW_LUT_BEFORE_SVG,
  PREVIEW_MEDIA,
  previewBackend,
} from "./previewFixtures";
import type {
  AppSettings,
  AppSettingsResponse,
  Asset,
  AssetDetail,
  AssetMetaPatch,
  AssetUpdatedEvent,
  CacheStats,
  CollectionMutation,
  CollectionSummary,
  DragResult,
  ExternalDropEvent,
  IndexProgressEvent,
  PurgeResult,
  RemoveSummary,
  ScanSummary,
  SearchPage,
  SearchQuery,
  TagMutation,
  TagSummary,
  WatchedFolder,
  WatchedFolderSummary,
  WatcherDeltaEvent,
} from "./types";

export * from "./types";

export const SEARCH_PAGE_LIMIT = 500;

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// Windows WebView2 serves custom Tauri schemes via http://<scheme>.localhost/.
export function buildThumbUrl(thumbKey: string): string {
  return `http://admedia.localhost/thumb/${thumbKey}`;
}

export function buildSpriteUrl(thumbKey: string): string {
  return `http://admedia.localhost/sprite/${thumbKey}`;
}

export function buildFileUrl(assetId: number): string {
  return `http://admedia.localhost/file/${assetId}`;
}

export function buildLutSampleUrl(version?: number): string {
  return version !== undefined
    ? `http://admedia.localhost/lut-sample?v=${version}`
    : "http://admedia.localhost/lut-sample";
}

export function buildMediaUrl(
  route: "thumb" | "sprite" | "file",
  keyOrId: string | number
): string {
  return `http://admedia.localhost/${route}/${keyOrId}`;
}

export function resolveThumbSrc(asset: Asset): string | null {
  if (!asset.thumb_key) return null;
  if (isTauriRuntime()) {
    return buildThumbUrl(asset.thumb_key);
  }
  return PREVIEW_MEDIA.thumbs[asset.thumb_key] ?? null;
}

export function resolveSpriteSrc(asset: Asset): string | null {
  if (!asset.thumb_key || asset.sprite_frames <= 0) return null;
  if (isTauriRuntime()) {
    return buildSpriteUrl(asset.thumb_key);
  }
  return PREVIEW_MEDIA.sprites[asset.thumb_key] ?? null;
}

export function resolveFileSrc(asset: Asset): string {
  if (isTauriRuntime()) {
    return buildFileUrl(asset.id);
  }
  if (asset.kind === "font") {
    return asset.filename.toLowerCase().includes("mono")
      ? "/fonts/GeistMono-Variable.ttf"
      : "/fonts/Geist-Variable.ttf";
  }
  if (PREVIEW_MEDIA.files[asset.id]) {
    return PREVIEW_MEDIA.files[asset.id];
  }
  if (asset.thumb_key && PREVIEW_MEDIA.thumbs[asset.thumb_key]) {
    return PREVIEW_MEDIA.thumbs[asset.thumb_key];
  }
  return buildFileUrl(asset.id);
}

export function resolveLutSampleSrc(version?: number): string {
  if (isTauriRuntime()) {
    return buildLutSampleUrl(version);
  }
  return PREVIEW_LUT_BEFORE_SVG;
}

export async function listenIndexProgress(
  handler: (payload: IndexProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<IndexProgressEvent>("index:progress", (event) => {
    handler(event.payload);
  });
}

export async function listenAssetUpdated(
  handler: (payload: AssetUpdatedEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<AssetUpdatedEvent>("asset:updated", (event) => {
    handler(event.payload);
  });
}

export async function listenWatcherDelta(
  handler: (payload: WatcherDeltaEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<WatcherDeltaEvent>("watcher:delta", (event) => {
    handler(event.payload);
  });
}

export async function listenExternalFolderDrop(
  handler: (event: ExternalDropEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  try {
    return await getCurrentWebview().onDragDropEvent((ev) => {
      if (ev.payload.type === "enter") {
        handler({ type: "enter", paths: ev.payload.paths });
      } else if (ev.payload.type === "drop") {
        handler({ type: "drop", paths: ev.payload.paths });
      } else if (ev.payload.type === "leave") {
        handler({ type: "leave" });
      }
    });
  } catch {
    return () => {};
  }
}

export async function addWatchedFolder(
  path: string,
  label?: string | null
): Promise<WatchedFolder> {
  if (!isTauriRuntime()) {
    return previewBackend.addWatchedFolder(path, label);
  }
  return invoke<WatchedFolder>("add_watched_folder", {
    path,
    label: label ?? null,
  });
}

export async function removeWatchedFolder(
  folderId: number
): Promise<RemoveSummary> {
  if (!isTauriRuntime()) {
    return previewBackend.removeWatchedFolder(folderId);
  }
  return invoke<RemoveSummary>("remove_watched_folder", { folderId });
}

export async function listWatchedFolders(): Promise<WatchedFolderSummary[]> {
  if (!isTauriRuntime()) {
    return previewBackend.listWatchedFolders();
  }
  return invoke<WatchedFolderSummary[]>("list_watched_folders");
}

export async function triggerRescan(
  folderId?: number | null
): Promise<ScanSummary[]> {
  if (!isTauriRuntime()) {
    return previewBackend.triggerRescan(folderId);
  }
  return invoke<ScanSummary[]>("trigger_rescan", {
    folderId: folderId ?? null,
  });
}

export async function searchAssets(query: SearchQuery): Promise<SearchPage> {
  if (!isTauriRuntime()) {
    return previewBackend.searchAssets(query);
  }
  return invoke<SearchPage>("search_assets", { query });
}

export async function getAssetDetail(assetId: number): Promise<AssetDetail> {
  if (!isTauriRuntime()) {
    return previewBackend.getAssetDetail(assetId);
  }
  return invoke<AssetDetail>("get_asset_detail", { assetId });
}

export async function prioritizeThumbnails(assetIds: number[]): Promise<void> {
  if (assetIds.length === 0 || !isTauriRuntime()) {
    return;
  }
  await invoke<null>("prioritize_thumbnails", { assetIds });
}

export async function reextractAsset(assetId: number): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke<null>("reextract_asset", { assetId });
}

export async function previewLut(
  assetId: number,
  samplePath: string | null,
  intensity: number
): Promise<ArrayBuffer> {
  const clamped = Math.min(1, Math.max(0, intensity));
  if (!isTauriRuntime()) {
    return new ArrayBuffer(0);
  }
  return invoke<ArrayBuffer>("preview_lut", {
    assetId,
    samplePath: samplePath ?? null,
    intensity: clamped,
  });
}

export async function previewLutImageUrl(
  assetId: number,
  samplePath: string | null,
  intensity: number
): Promise<{ url: string; revoke: () => void }> {
  if (!isTauriRuntime()) {
    return {
      url: previewBackend.previewLutDataUrl(assetId, intensity),
      revoke: () => {},
    };
  }
  const raw: unknown = await previewLut(assetId, samplePath, intensity);
  let bytes: Uint8Array<ArrayBuffer>;
  if (raw instanceof ArrayBuffer) {
    bytes = new Uint8Array(raw);
  } else if (ArrayBuffer.isView(raw)) {
    const view = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    const copy = new ArrayBuffer(view.byteLength);
    bytes = new Uint8Array(copy);
    bytes.set(view);
  } else if (Array.isArray(raw)) {
    const copy = new ArrayBuffer(raw.length);
    bytes = new Uint8Array(copy);
    bytes.set(raw as number[]);
  } else {
    bytes = new Uint8Array(new ArrayBuffer(0));
  }
  const blob = new Blob([bytes], { type: "image/jpeg" });
  const objectUrl = URL.createObjectURL(blob);
  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
  };
}

export async function listTags(): Promise<TagSummary[]> {
  if (!isTauriRuntime()) {
    return previewBackend.listTags();
  }
  return invoke<TagSummary[]>("list_tags");
}

export async function mutateTags(req: TagMutation): Promise<TagSummary[]> {
  if (!isTauriRuntime()) {
    return previewBackend.mutateTags(req);
  }
  return invoke<TagSummary[]>("mutate_tags", { req });
}

export async function listCollections(): Promise<CollectionSummary[]> {
  if (!isTauriRuntime()) {
    return previewBackend.listCollections();
  }
  return invoke<CollectionSummary[]>("list_collections");
}

export async function mutateCollections(
  req: CollectionMutation
): Promise<CollectionSummary[]> {
  if (!isTauriRuntime()) {
    return previewBackend.mutateCollections(req);
  }
  return invoke<CollectionSummary[]>("mutate_collections", { req });
}

export async function updateAssetMeta(
  assetIds: number[],
  patch: AssetMetaPatch
): Promise<number> {
  if (!isTauriRuntime()) {
    return previewBackend.updateAssetMeta(assetIds, patch);
  }
  return invoke<number>("update_asset_meta", { assetIds, patch });
}

export async function startNativeDrag(assetIds: number[]): Promise<DragResult> {
  if (!isTauriRuntime()) {
    return previewBackend.startNativeDrag(assetIds);
  }
  return invoke<DragResult>("start_native_drag", { assetIds });
}

export async function copyAssetsToClipboard(
  assetIds: number[]
): Promise<number> {
  if (!isTauriRuntime()) {
    return previewBackend.copyAssetsToClipboard(assetIds);
  }
  return invoke<number>("copy_assets_to_clipboard", { assetIds });
}

export async function revealInExplorer(assetId: number): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke<null>("reveal_in_explorer", { assetId });
}

export async function openDefaultApp(assetId: number): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke<null>("open_default_app", { assetId });
}

export async function getCacheStats(): Promise<CacheStats> {
  if (!isTauriRuntime()) {
    return previewBackend.getCacheStats();
  }
  return invoke<CacheStats>("get_cache_stats");
}

export async function purgeOrphanCache(): Promise<PurgeResult> {
  if (!isTauriRuntime()) {
    return previewBackend.purgeOrphanCache();
  }
  return invoke<PurgeResult>("purge_orphan_cache");
}

export async function getSettings(): Promise<AppSettingsResponse> {
  if (!isTauriRuntime()) {
    return previewBackend.getSettings();
  }
  return invoke<AppSettingsResponse>("get_settings");
}

export async function saveSettings(
  settings: AppSettings
): Promise<AppSettingsResponse> {
  if (!isTauriRuntime()) {
    return previewBackend.saveSettings(settings);
  }
  return invoke<AppSettingsResponse>("save_settings", { settings });
}

export async function pickFolderDialog(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("pick_folder_dialog");
}

export async function pickFileDialog(
  title?: string | null,
  extensions?: string[] | null
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("pick_file_dialog", {
    title: title ?? null,
    extensions: extensions ?? null,
  });
}
