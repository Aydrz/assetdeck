import { useEffect, useRef, useState, type RefObject } from "react";
import {
  AlertCircle,
  Check,
  CloudOff,
  Columns2,
  Copy,
  ExternalLink,
  FolderOpen,
  FolderTree,
  ImagePlus,
  Layers,
  Palette,
  Plus,
  RefreshCw,
  Star,
  Tag as TagIcon,
  X,
} from "lucide-react";
import { startPointerDragGesture } from "../lib/dragGesture";
import {
  formatBpm,
  formatBytes,
  formatDimensions,
  formatDurationMs,
  formatSampleRate,
  hasTransparencyBg,
  kindLabel,
} from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  isTauriRuntime,
  previewLutImageUrl,
  resolveThumbSrc,
} from "../lib/ipc";
import type {
  Asset,
  AssetDetail,
  CollectionSummary,
  LutSamplePreset,
  LutSpace,
  TagSummary,
} from "../lib/types";

export interface InspectorPanelProps {
  selectedAssets: Asset[];
  detail: AssetDetail | null;
  loadingDetail: boolean;
  allTags: TagSummary[];
  allCollections: CollectionSummary[];
  lutSamplePreset: LutSamplePreset;
  lutSampleVersion: number;
  tagInputRef: RefObject<HTMLInputElement | null>;
  onOpenQuickLook: (asset: Asset) => void;
  onOpenLutCompare: () => void;
  onOpenDefaultApp: (assetId: number) => void;
  onRevealExplorer: (assetId: number) => void;
  onPreviewAssetFolder: (folderRelPath: string) => void;
  onCopyFiles: (assetIds: number[]) => void;
  onCopyPath: (path: string) => void;
  onReextractAsset: (assetId: number) => void;
  onSetLutSpace: (assetId: number, space: LutSpace) => void;
  onSetAssetAsLutSample: (assetId: number, space: LutSpace) => void;
  onStartNativeDrag: (assetIds: number[]) => void;
  onDragHint: () => void;
  onSetRating: (assetIds: number[], rating: number) => void;
  onToggleFavorite: (assetIds: number[], nextFavorite: boolean) => void;
  onSaveNotes: (assetId: number, notes: string) => void;
  onAttachTagByName: (assetIds: number[], tagName: string) => void;
  onDetachTag: (assetIds: number[], tagId: number) => void;
  onToggleAssetCollection: (
    collectionId: number,
    assetId: number,
    attached: boolean
  ) => void;
  onSearchSimilarColor: (hex: string) => void;
  onOpenBatchTagModal: () => void;
}

export function InspectorPanel({
  selectedAssets,
  detail,
  loadingDetail,
  allTags,
  allCollections,
  lutSamplePreset,
  lutSampleVersion,
  tagInputRef,
  onOpenQuickLook,
  onOpenLutCompare,
  onOpenDefaultApp,
  onRevealExplorer,
  onPreviewAssetFolder,
  onCopyFiles,
  onCopyPath,
  onReextractAsset,
  onSetLutSpace,
  onSetAssetAsLutSample,
  onStartNativeDrag,
  onDragHint,
  onSetRating,
  onToggleFavorite,
  onSaveNotes,
  onAttachTagByName,
  onDetachTag,
  onToggleAssetCollection,
  onSearchSimilarColor,
  onOpenBatchTagModal,
}: InspectorPanelProps) {
  const { lang, t } = useI18n();
  const [tagDraft, setTagDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [notesSaved, setNotesSaved] = useState(false);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [gradedPreviewUrl, setGradedPreviewUrl] = useState<string | null>(null);
  const notesTimerRef = useRef<number | null>(null);
  const lastAssetIdRef = useRef<number | null>(null);

  const singleAsset =
    selectedAssets.length === 1 ? (detail?.asset ?? selectedAssets[0]) : null;
  const singleFolderRel = singleAsset
    ? singleAsset.rel_path
        .replace(/\\/g, "/")
        .split("/")
        .slice(0, -1)
        .join("/")
    : "";

  useEffect(() => {
    if (singleAsset && lastAssetIdRef.current !== singleAsset.id) {
      lastAssetIdRef.current = singleAsset.id;
      setNotesDraft(singleAsset.notes ?? "");
      setNotesSaved(false);
    } else if (!singleAsset) {
      lastAssetIdRef.current = null;
      setNotesDraft("");
    }
  }, [singleAsset]);

  useEffect(() => {
    if (
      !singleAsset ||
      isTauriRuntime() ||
      (singleAsset.kind !== "lut" && singleAsset.kind !== "preset")
    ) {
      setGradedPreviewUrl(null);
      return;
    }
    let cancelled = false;
    const space = singleAsset.lut_space ?? "rec709";
    void previewLutImageUrl(
      singleAsset.id,
      null,
      1,
      lutSamplePreset,
      space
    ).then((res) => {
      if (!cancelled) setGradedPreviewUrl(res.url);
      else res.revoke();
    });
    return () => {
      cancelled = true;
    };
  }, [singleAsset, lutSamplePreset, lutSampleVersion]);

  useEffect(() => {
    return () => {
      if (notesTimerRef.current !== null) {
        window.clearTimeout(notesTimerRef.current);
      }
    };
  }, []);

  function handleNotesChange(value: string) {
    setNotesDraft(value);
    setNotesSaved(false);
    if (!singleAsset) return;
    if (notesTimerRef.current !== null) {
      window.clearTimeout(notesTimerRef.current);
    }
    const targetId = singleAsset.id;
    notesTimerRef.current = window.setTimeout(() => {
      onSaveNotes(targetId, value);
      setNotesSaved(true);
    }, 450);
  }

  function handleAddTagSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = tagDraft.trim();
    if (!clean || !singleAsset) return;
    onAttachTagByName([singleAsset.id], clean);
    setTagDraft("");
  }

  async function handleCopyHex(hex: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(hex);
      }
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
    setCopiedHex(hex);
    window.setTimeout(() => setCopiedHex(null), 1400);
  }

  const manualCollections = allCollections.filter((c) => !c.is_smart);
  const attachedCollectionIds = new Set(
    (detail?.collections ?? []).map((c) => c.id)
  );
  const attachedTagIds = new Set((detail?.tags ?? []).map((item) => item.id));
  const tagSuggestions = allTags
    .filter(
      (item) =>
        !attachedTagIds.has(item.id) &&
        (tagDraft.trim() === "" ||
          item.name.toLowerCase().includes(tagDraft.trim().toLowerCase()))
    )
    .slice(0, 5);

  const canCompareSelectedLuts =
    selectedAssets.length >= 2 &&
    selectedAssets.length <= 6 &&
    selectedAssets.every((a) => a.kind === "lut" || a.kind === "preset");

  const previewThumb = singleAsset
    ? !isTauriRuntime() &&
      (singleAsset.kind === "lut" || singleAsset.kind === "preset") &&
      gradedPreviewUrl
      ? gradedPreviewUrl
      : resolveThumbSrc(singleAsset)
    : null;

  return (
    <aside
      aria-label={t.inspectorAria}
      className="flex w-[296px] shrink-0 flex-col overflow-y-auto border-l border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      {selectedAssets.length === 0 && (
        <div className="flex flex-1 flex-col justify-between p-4">
          <div className="mt-8 text-center">
            <h2 className="text-xs font-medium text-[var(--text-primary)]">
              {t.inspectorTitle}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              {t.inspectorEmptyBody}
            </p>
          </div>

          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] p-3">
            <p className="mb-2 text-[11px] font-medium text-[var(--text-secondary)]">
              {t.shortcutsHeading}
            </p>
            <dl className="space-y-1.5 text-[11px]">
              {[
                [t.shortcutSearch, "Ctrl+K"],
                [t.shortcutQuickLook, "Space"],
                [t.shortcutAddTag, "T"],
                [t.shortcutFavorite, "F"],
                [t.shortcutRating, "1-5"],
                [t.shortcutCopyFiles, "Ctrl+C"],
              ].map(([label, kbd]) => (
                <div
                  key={label}
                  className="flex items-center justify-between text-[var(--text-muted)]"
                >
                  <dt>{label}</dt>
                  <dd>
                    <kbd className="ad-kbd">{kbd}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      {selectedAssets.length >= 2 && (
        <div className="space-y-4 p-4">
          <div>
            <h2 className="text-sm font-medium text-[var(--text-primary)]">
              {t.selectedCountTitle(selectedAssets.length)}
            </h2>
            <p className="font-mono-tabular mt-1 text-xs text-[var(--text-muted)]">
              {t.totalSizeLabel(
                formatBytes(
                  selectedAssets.reduce((sum, a) => sum + a.size_bytes, 0),
                  lang
                )
              )}
            </p>
          </div>

          {canCompareSelectedLuts && (
            <button
              type="button"
              onClick={onOpenLutCompare}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--accent-ink)] bg-[var(--accent-subtle)] px-3 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)]"
            >
              <Columns2 size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.compareWallBtn(selectedAssets.length)}</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenBatchTagModal}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              <TagIcon size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.batchTagBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => onCopyFiles(selectedAssets.map((a) => a.id))}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.copyFilesBtn}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onToggleFavorite(
                  selectedAssets.map((a) => a.id),
                  !selectedAssets.every((a) => a.is_favorite)
                )
              }
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              <Star size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.favoriteBtn}</span>
            </button>
            <button
              type="button"
              draggable={false}
              onPointerDown={(e) =>
                startPointerDragGesture(
                  e,
                  () => onStartNativeDrag(selectedAssets.map((a) => a.id)),
                  onDragHint
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onDragHint();
                }
              }}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-2.5 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)]"
            >
              <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.dragOutBtn}</span>
            </button>
          </div>
        </div>
      )}

      {singleAsset && (
        <div className="flex flex-col gap-4 p-4">
          <button
            type="button"
            onClick={() => onOpenQuickLook(singleAsset)}
            aria-label={t.openQuickLookAria(singleAsset.filename)}
            className={[
              "group relative flex w-full items-center justify-center overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-rail)]",
              hasTransparencyBg(singleAsset.ext, singleAsset.kind)
                ? "ad-checkerboard"
                : "",
            ].join(" ")}
            style={{ aspectRatio: "16 / 10" }}
          >
            {previewThumb ? (
              <img
                src={previewThumb}
                alt={singleAsset.filename}
                width={264}
                height={165}
                className={
                  singleAsset.kind === "vector"
                    ? "h-full w-full object-contain p-3"
                    : "h-full w-full object-cover"
                }
              />
            ) : singleAsset.kind === "audio" &&
              singleAsset.waveform_peaks &&
              singleAsset.waveform_peaks.length > 0 ? (
              <div className="flex h-full w-full items-center gap-[2px] px-4 py-5">
                {singleAsset.waveform_peaks
                  .filter((_, idx) => idx % 2 === 0)
                  .map((peak, idx) => (
                    <span
                      key={idx}
                      className="flex-1 rounded-full"
                      style={{
                        height: `${Math.max(14, Math.round((peak / 255) * 100))}%`,
                        backgroundColor:
                          idx < 18
                            ? "var(--accent-ink)"
                            : "var(--accent-passive-track)",
                      }}
                    />
                  ))}
              </div>
            ) : singleAsset.kind === "font" ? (
              <span
                className="px-4 text-center text-2xl font-medium text-[var(--text-primary)]"
                style={{
                  fontFamily: singleAsset.font_family
                    ? `"${singleAsset.font_family}", var(--font-ui)`
                    : "var(--font-ui)",
                }}
              >
                Aa Bb Cc 123
              </span>
            ) : (
              <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                {kindLabel(singleAsset.kind, lang)} {singleAsset.ext.toUpperCase()}
              </span>
            )}
            <span
              className="pointer-events-none absolute right-2 bottom-2 rounded-[4px] px-2 py-0.5 text-[11px] font-medium opacity-0 transition-opacity group-hover:opacity-100"
              style={{
                backgroundColor: "var(--media-scrim)",
                color: "var(--media-scrim-ink)",
              }}
            >
              {t.quickLookLabel}
            </span>
          </button>

          <div>
            <div className="flex items-start justify-between gap-2">
              <h2 className="min-w-0 break-all text-xs font-medium text-[var(--text-primary)]">
                {singleAsset.filename}
              </h2>
              <div className="flex shrink-0 items-center gap-1">
                {singleAsset.has_alpha && (
                  <span className="font-mono-tabular rounded bg-[var(--accent-secondary-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-secondary)]">
                    ALPHA
                  </span>
                )}
                {singleAsset.is_missing && (
                  <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-medium text-[var(--status-warn)]">
                    <CloudOff size={12} strokeWidth={1.5} aria-hidden="true" />
                    <span>{t.offlineBadge}</span>
                  </span>
                )}
              </div>
            </div>
            <p
              className="font-mono-tabular mt-1 truncate text-xs text-[var(--text-muted)]"
              title={singleAsset.path}
            >
              {singleAsset.path}
            </p>
          </div>

          {singleAsset.index_status === "error" && (
            <div
              role="alert"
              data-testid="inspector-error-box"
              className="space-y-2 rounded-[var(--radius-control)] border border-[var(--status-err)] bg-[var(--bg-rail)] p-3"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--status-err)]">
                <AlertCircle size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.errorSectionTitle}</span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {singleAsset.error_msg ?? t.previewFailed}
              </p>
              <button
                type="button"
                disabled={singleAsset.is_missing}
                onClick={() => onReextractAsset(singleAsset.id)}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-3 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-50"
              >
                <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.rescanAssetBtn}</span>
              </button>
            </div>
          )}

          {singleAsset.kind === "lut" && (
            <div
              data-testid="inspector-lut-space-toggle"
              className="space-y-2 border-t border-[var(--border-subtle)] pt-3"
            >
              <span className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.lutSpaceHeading}
              </span>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t.lutSpaceHeading}>
                {(["log", "rec709"] as LutSpace[]).map((space) => {
                  const active = (singleAsset.lut_space ?? "rec709") === space;
                  return (
                    <button
                      key={space}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSetLutSpace(singleAsset.id, space)}
                      className={[
                        "font-mono-tabular h-8 rounded-[var(--radius-control)] border text-xs font-medium transition-colors",
                        active
                          ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-rail)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                      ].join(" ")}
                    >
                      {space === "log" ? "LOG" : "REC.709"}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t.lutSpaceHelp}
              </p>
            </div>
          )}

          {(singleAsset.kind === "image" || singleAsset.kind === "raw") &&
            !singleAsset.is_missing && (
              <div className="grid grid-cols-1 gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  onClick={() => onSetAssetAsLutSample(singleAsset.id, "rec709")}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <ImagePlus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.setSampleRec709Btn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetAssetAsLutSample(singleAsset.id, "log")}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <ImagePlus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.setSampleLogBtn}</span>
                </button>
              </div>
            )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onOpenDefaultApp(singleAsset.id)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <ExternalLink size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.openFileBtn}</span>
            </button>
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onRevealExplorer(singleAsset.id)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <FolderOpen size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.explorerBtn}</span>
            </button>
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onCopyFiles([singleAsset.id])}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.copyFilesBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => onCopyPath(singleAsset.path)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.copyPathBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => onPreviewAssetFolder(singleFolderRel)}
              aria-label={t.previewAssetFolderAria(
                singleFolderRel || t.allFoldersCrumb
              )}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <FolderTree size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.previewAssetFolderBtn}</span>
            </button>
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onReextractAsset(singleAsset.id)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.rescanAssetBtn}</span>
            </button>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
            <div
              className="flex items-center gap-0.5"
              role="group"
              aria-label={t.ratingGroupAria}
            >
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = singleAsset.rating >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={t.rateStarAria(star)}
                    aria-pressed={singleAsset.rating === star}
                    onClick={() =>
                      onSetRating(
                        [singleAsset.id],
                        singleAsset.rating === star ? 0 : star
                      )
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
                  >
                    <Star
                      size={15}
                      strokeWidth={1.5}
                      fill={filled ? "currentColor" : "none"}
                      className={filled ? "text-[var(--status-warn)]" : ""}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-pressed={singleAsset.is_favorite}
              onClick={() =>
                onToggleFavorite([singleAsset.id], !singleAsset.is_favorite)
              }
              className={[
                "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-xs font-medium transition-colors",
                singleAsset.is_favorite
                  ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-rail)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]",
              ].join(" ")}
            >
              <Star
                size={13}
                strokeWidth={1.5}
                fill={singleAsset.is_favorite ? "currentColor" : "none"}
                aria-hidden="true"
              />
              <span>{t.favoriteBtn}</span>
            </button>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <label
              htmlFor="inspector-tag-input"
              className="mb-2 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {t.tagHeading}
            </label>
            <div className="mb-2 flex flex-wrap gap-2">
              {(detail?.tags ?? []).map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] pr-1 pl-2 text-xs font-medium text-[var(--text-primary)]"
                >
                  <span>#{tag.name}</span>
                  <button
                    type="button"
                    aria-label={t.removeTagAria(tag.name)}
                    onClick={() => onDetachTag([singleAsset.id], tag.id)}
                    className="flex h-4 w-4 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <X size={12} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </span>
              ))}
              {!loadingDetail && (detail?.tags.length ?? 0) === 0 && (
                <span className="text-xs text-[var(--text-muted)]">
                  {t.noTagsYet}
                </span>
              )}
            </div>

            <form onSubmit={handleAddTagSubmit} className="flex gap-1.5">
              <input
                ref={tagInputRef}
                id="inspector-tag-input"
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder={t.addTagPlaceholder}
                className="h-8 min-w-0 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ink)]"
              />
              <button
                type="submit"
                aria-label={t.addTagAria}
                className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </form>

            {tagSuggestions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {tagSuggestions.map((sug) => (
                  <button
                    key={sug.id}
                    type="button"
                    onClick={() => {
                      onAttachTagByName([singleAsset.id], sug.name);
                      setTagDraft("");
                    }}
                    className="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:border-[var(--border-hairline)] hover:text-[var(--text-primary)]"
                  >
                    +{sug.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {manualCollections.length > 0 && (
            <div className="border-t border-[var(--border-subtle)] pt-3">
              <span className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <Layers size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.collectionsHeading}</span>
              </span>
              <div className="space-y-1">
                {manualCollections.map((col) => {
                  const attached = attachedCollectionIds.has(col.id);
                  return (
                    <label
                      key={col.id}
                      className="flex h-7 items-center gap-2 rounded-[var(--radius-control)] px-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-rail)]"
                    >
                      <input
                        type="checkbox"
                        checked={attached}
                        onChange={() =>
                          onToggleAssetCollection(
                            col.id,
                            singleAsset.id,
                            attached
                          )
                        }
                        className="h-3.5 w-3.5 rounded accent-[var(--accent-solid)]"
                      />
                      <span className="truncate">{col.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {detail && detail.colors.length > 0 && (
            <div className="border-t border-[var(--border-subtle)] pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <Palette size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.colorLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onSearchSimilarColor(detail.colors[0].hex)}
                  className="text-[11px] font-medium text-[var(--accent-ink)] hover:underline"
                >
                  {t.sortColor}
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {detail.colors.slice(0, 5).map((col) => {
                  const isCopied = copiedHex === col.hex;
                  return (
                    <div
                      key={col.rank}
                      className="flex flex-col items-center gap-1"
                    >
                      <button
                        type="button"
                        aria-label={`${t.copyShort} ${col.hex}`}
                        title={col.hex}
                        onClick={() => void handleCopyHex(col.hex)}
                        className="flex h-8 w-full items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)]"
                        style={{ backgroundColor: col.hex }}
                      >
                        {isCopied && (
                          <Check
                            size={12}
                            strokeWidth={2}
                            className="rounded-full bg-[var(--media-scrim)] p-0.5 text-white"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSearchSimilarColor(col.hex)}
                        title={col.hex}
                        className="font-mono-tabular text-xs text-[var(--text-muted)] hover:text-[var(--accent-ink)]"
                      >
                        {col.hex.slice(1)}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="inspector-notes-textarea"
                className="text-xs font-medium text-[var(--text-secondary)]"
              >
                {t.notesHeading}
              </label>
              {notesSaved && (
                <span className="text-[11px] text-[var(--status-ok)]">
                  {t.savedShort}
                </span>
              )}
            </div>
            <textarea
              id="inspector-notes-textarea"
              rows={3}
              value={notesDraft}
              onChange={(e) => handleNotesChange(e.target.value)}
              placeholder={t.notesPlaceholder}
              className="w-full resize-none rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] p-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ink)]"
            />
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">
              {t.techInfoHeading}
            </span>
            <dl className="divide-y divide-[var(--border-subtle)] text-xs">
              {[
                [t.metaKind, kindLabel(singleAsset.kind, lang)],
                [t.metaFormat, singleAsset.ext.toUpperCase()],
                [t.metaSize, formatBytes(singleAsset.size_bytes, lang)],
                [
                  t.metaDimensions,
                  formatDimensions(singleAsset.width, singleAsset.height),
                ],
                [
                  t.metaDuration,
                  singleAsset.duration_ms !== null
                    ? formatDurationMs(singleAsset.duration_ms)
                    : null,
                ],
                [t.metaSampleRate, formatSampleRate(singleAsset.sample_rate)],
                [t.metaBpm, formatBpm(singleAsset.audio_bpm)],
                [t.metaFontFamily, singleAsset.font_family],
                [
                  t.metaLutSize,
                  singleAsset.lut_size
                    ? `${singleAsset.lut_size}x${singleAsset.lut_size}x${singleAsset.lut_size}`
                    : null,
                ],
                [
                  t.metaColorSpace,
                  singleAsset.lut_space
                    ? singleAsset.lut_space === "log"
                      ? "LOG"
                      : "REC.709"
                    : null,
                ],
                [t.metaPack, singleAsset.pack_name],
                [t.metaFolder, singleFolderRel || t.allFoldersCrumb],
                [t.metaAlpha, singleAsset.has_alpha ? t.metaAlphaYes : null],
                [
                  t.metaStatus,
                  singleAsset.is_missing
                    ? t.statusOffline
                    : singleAsset.index_status === "ready"
                      ? t.statusAvailable
                      : singleAsset.index_status === "pending"
                        ? t.statusProcessing
                        : t.metaStatusError,
                ],
              ]
                .filter((row): row is [string, string] => Boolean(row[1]))
                .map(([label, val]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-2 py-1.5"
                  >
                    <dt className="text-[var(--text-muted)]">{label}</dt>
                    <dd className="font-mono-tabular truncate text-right text-[var(--text-primary)]">
                      {val}
                    </dd>
                  </div>
                ))}
            </dl>
          </div>
        </div>
      )}
    </aside>
  );
}
