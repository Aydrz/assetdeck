import { useEffect, useRef, useState, type RefObject } from "react";
import {
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  FolderOpen,
  Layers,
  Palette,
  Plus,
  RefreshCw,
  Star,
  Tag as TagIcon,
  X,
} from "lucide-react";
import {
  formatBytes,
  formatDimensions,
  formatDurationMs,
  formatSampleRate,
  hasTransparencyBg,
  kindLabel,
} from "../lib/format";
import { resolveThumbSrc } from "../lib/ipc";
import { startPointerDragGesture } from "../lib/dragGesture";
import type {
  Asset,
  AssetDetail,
  CollectionSummary,
  TagSummary,
} from "../lib/types";

export interface InspectorPanelProps {
  selectedAssets: Asset[];
  detail: AssetDetail | null;
  loadingDetail: boolean;
  allTags: TagSummary[];
  allCollections: CollectionSummary[];
  tagInputRef: RefObject<HTMLInputElement | null>;
  onOpenQuickLook: (asset: Asset) => void;
  onOpenDefaultApp: (assetId: number) => void;
  onRevealExplorer: (assetId: number) => void;
  onCopyFiles: (assetIds: number[]) => void;
  onCopyPath: (path: string) => void;
  onReextractAsset: (assetId: number) => void;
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
  tagInputRef,
  onOpenQuickLook,
  onOpenDefaultApp,
  onRevealExplorer,
  onCopyFiles,
  onCopyPath,
  onReextractAsset,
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
  const [tagDraft, setTagDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [notesSaved, setNotesSaved] = useState(false);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const notesTimerRef = useRef<number | null>(null);
  const lastAssetIdRef = useRef<number | null>(null);

  const singleAsset =
    selectedAssets.length === 1 ? (detail?.asset ?? selectedAssets[0]) : null;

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
  const attachedTagIds = new Set((detail?.tags ?? []).map((t) => t.id));
  const tagSuggestions = allTags
    .filter(
      (t) =>
        !attachedTagIds.has(t.id) &&
        (tagDraft.trim() === "" ||
          t.name.toLowerCase().includes(tagDraft.trim().toLowerCase()))
    )
    .slice(0, 5);

  return (
    <aside
      aria-label="Inspektor aset"
      className="flex w-[296px] shrink-0 flex-col overflow-y-auto border-l border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      {selectedAssets.length === 0 && (
        <div className="flex flex-1 flex-col justify-between p-4">
          <div className="mt-8 text-center">
            <h2 className="text-xs font-medium text-[var(--text-primary)]">
              Inspektor Aset
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              Pilih satu aset di grid untuk melihat metadata teknis, palet warna
              dominan, tag, dan catatan.
            </p>
          </div>

          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] p-3">
            <p className="mb-2 text-[11px] font-medium text-[var(--text-secondary)]">
              Pintasan Cepat
            </p>
            <dl className="space-y-1.5 text-[11px]">
              {[
                ["Cari Aset", "Ctrl+K"],
                ["Pratinjau Penuh", "Space"],
                ["Tambah Tag", "T"],
                ["Favorit", "F"],
                ["Rating", "1-5"],
                ["Salin File", "Ctrl+C"],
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
              {selectedAssets.length} aset terpilih
            </h2>
            <p className="font-mono-tabular mt-1 text-xs text-[var(--text-muted)]">
              Total ukuran{" "}
              {formatBytes(
                selectedAssets.reduce((sum, a) => sum + a.size_bytes, 0)
              )}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenBatchTagModal}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              <TagIcon size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Tag Massal</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onCopyFiles(selectedAssets.map((a) => a.id))
              }
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Salin File</span>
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
              <span>Favorit</span>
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
              <span>Seret Keluar</span>
            </button>
          </div>
        </div>
      )}

      {singleAsset && (
        <div className="flex flex-col gap-4 p-4">
          <button
            type="button"
            onClick={() => onOpenQuickLook(singleAsset)}
            aria-label={`Buka pratinjau penuh untuk ${singleAsset.filename}`}
            className={[
              "group relative flex w-full items-center justify-center overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-rail)]",
              hasTransparencyBg(singleAsset.ext, singleAsset.kind)
                ? "ad-checkerboard"
                : "",
            ].join(" ")}
            style={{ aspectRatio: "16 / 10" }}
          >
            {resolveThumbSrc(singleAsset) ? (
              <img
                src={resolveThumbSrc(singleAsset)!}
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
                {kindLabel(singleAsset.kind)} {singleAsset.ext.toUpperCase()}
              </span>
            )}
            <span
              className="pointer-events-none absolute right-2 bottom-2 rounded-[4px] px-2 py-0.5 text-[11px] font-medium opacity-0 transition-opacity group-hover:opacity-100"
              style={{
                backgroundColor: "var(--media-scrim)",
                color: "var(--media-scrim-ink)",
              }}
            >
              Quick Look
            </span>
          </button>

          <div>
            <div className="flex items-start justify-between gap-2">
              <h2 className="min-w-0 break-all text-xs font-medium text-[var(--text-primary)]">
                {singleAsset.filename}
              </h2>
              {singleAsset.is_missing && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-medium text-[var(--status-warn)]">
                  <CloudOff size={12} strokeWidth={1.5} aria-hidden="true" />
                  <span>Luring</span>
                </span>
              )}
            </div>
            <p
              className="font-mono-tabular mt-1 truncate text-xs text-[var(--text-muted)]"
              title={singleAsset.path}
            >
              {singleAsset.path}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onOpenDefaultApp(singleAsset.id)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <ExternalLink size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Buka File</span>
            </button>
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onRevealExplorer(singleAsset.id)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <FolderOpen size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Explorer</span>
            </button>
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onCopyFiles([singleAsset.id])}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Salin File</span>
            </button>
            <button
              type="button"
              onClick={() => onCopyPath(singleAsset.path)}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Salin Jalur</span>
            </button>
            <button
              type="button"
              disabled={singleAsset.is_missing}
              onClick={() => onReextractAsset(singleAsset.id)}
              className="col-span-2 inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Pindai Ulang</span>
            </button>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
            <div className="flex items-center gap-0.5" role="group" aria-label="Rating bintang">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = singleAsset.rating >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Beri rating ${star} bintang`}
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
              <span>Favorit</span>
            </button>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <label
              htmlFor="inspector-tag-input"
              className="mb-2 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Tag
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
                    aria-label={`Lepas tag ${tag.name}`}
                    onClick={() => onDetachTag([singleAsset.id], tag.id)}
                    className="flex h-4 w-4 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <X size={12} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </span>
              ))}
              {!loadingDetail && (detail?.tags.length ?? 0) === 0 && (
                <span className="text-xs text-[var(--text-muted)]">
                  Belum ada tag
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
                placeholder="Tambah tag baru"
                className="h-8 min-w-0 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ink)]"
              />
              <button
                type="submit"
                aria-label="Tambahkan tag"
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
                <span>Koleksi</span>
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
                  <span>Warna Dominan</span>
                </span>
                <button
                  type="button"
                  onClick={() => onSearchSimilarColor(detail.colors[0].hex)}
                  className="text-[11px] font-medium text-[var(--accent-ink)] hover:underline"
                >
                  Cari Serupa
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {detail.colors.slice(0, 5).map((col) => {
                  const isCopied = copiedHex === col.hex;
                  return (
                    <div key={col.rank} className="flex flex-col items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Salin warna ${col.hex}`}
                        title={`Klik untuk menyalin ${col.hex}`}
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
                        title={`Cari warna mirip ${col.hex}`}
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
                Catatan
              </label>
              {notesSaved && (
                <span className="text-[11px] text-[var(--status-ok)]">
                  Tersimpan
                </span>
              )}
            </div>
            <textarea
              id="inspector-notes-textarea"
              rows={3}
              value={notesDraft}
              onChange={(e) => handleNotesChange(e.target.value)}
              placeholder="Tulis catatan produksi atau kata kunci"
              className="w-full resize-none rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] p-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ink)]"
            />
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">
              Info Teknis
            </span>
            <dl className="divide-y divide-[var(--border-subtle)] text-xs">
              {[
                ["Jenis", kindLabel(singleAsset.kind)],
                ["Format", singleAsset.ext.toUpperCase()],
                ["Ukuran", formatBytes(singleAsset.size_bytes)],
                [
                  "Dimensi",
                  formatDimensions(singleAsset.width, singleAsset.height),
                ],
                [
                  "Durasi",
                  singleAsset.duration_ms !== null
                    ? formatDurationMs(singleAsset.duration_ms)
                    : null,
                ],
                [
                  "Sample Rate",
                  formatSampleRate(singleAsset.sample_rate),
                ],
                [
                  "Keluarga Font",
                  singleAsset.font_family,
                ],
                [
                  "Ukuran LUT",
                  singleAsset.lut_size
                    ? `${singleAsset.lut_size}x${singleAsset.lut_size}x${singleAsset.lut_size}`
                    : null,
                ],
                [
                  "Status",
                  singleAsset.is_missing
                    ? "Luring"
                    : singleAsset.index_status === "ready"
                      ? "Tersedia"
                      : singleAsset.index_status === "pending"
                        ? "Memproses"
                        : "Galat",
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
