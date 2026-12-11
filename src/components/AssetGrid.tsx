import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  FolderPlus,
  FolderTree,
  RotateCcw,
  Search,
} from "lucide-react";
import { startPointerDragGesture } from "../lib/dragGesture";
import { fontLoader } from "../lib/fontLoader";
import { formatCount } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { Asset, LutSamplePreset } from "../lib/types";
import { AudioCard } from "./cards/AudioCard";
import { FontCard } from "./cards/FontCard";
import { LutCard } from "./cards/LutCard";
import { MediaCard } from "./cards/MediaCard";
import { VideoCard } from "./cards/VideoCard";

const GRID_GAP = 16;
const GRID_PADDING = 16;

export interface AssetGridProps {
  assets: Asset[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  errorMsg: string | null;
  hasFolders: boolean;
  selectedIds: number[];
  cardSize: number;
  fontSampleText: string;
  fontSampleSize: number;
  ffmpegAvailable: boolean;
  lutSamplePreset: LutSamplePreset;
  lutSampleVersion: number;
  onColumnsChange?: (columns: number) => void;
  onSelectAsset: (
    asset: Asset,
    event: React.MouseEvent | React.KeyboardEvent
  ) => void;
  onClearSelection: () => void;
  onOpenQuickLook: (asset: Asset) => void;
  onToggleFavorite: (asset: Asset) => void;
  onStartNativeDrag: (assetIds: number[]) => void;
  onPrioritizeThumbnails: (assetIds: number[]) => void;
  onLoadMore: () => void;
  onAddFolder: () => void;
  onOpenOnboarding: () => void;
  onResetFilters: () => void;
  onRetry: () => void;
  onCopyFontFamily?: (family: string) => void;
}

export function AssetGrid({
  assets,
  total,
  loading,
  loadingMore,
  hasMore,
  errorMsg,
  hasFolders,
  selectedIds,
  cardSize,
  fontSampleText,
  fontSampleSize,
  ffmpegAvailable,
  lutSamplePreset,
  lutSampleVersion,
  onColumnsChange,
  onSelectAsset,
  onClearSelection,
  onOpenQuickLook,
  onToggleFavorite,
  onStartNativeDrag,
  onPrioritizeThumbnails,
  onLoadMore,
  onAddFolder,
  onOpenOnboarding,
  onResetFilters,
  onRetry,
  onCopyFontFamily,
}: AssetGridProps) {
  const { lang, t } = useI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(960);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const nextWidth = el.clientWidth;
      if (nextWidth > 0) {
        setContainerWidth(nextWidth);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const columns = useMemo(() => {
    const usable = Math.max(240, containerWidth - GRID_PADDING * 2);
    return Math.max(
      1,
      Math.floor((usable + GRID_GAP) / (cardSize + GRID_GAP))
    );
  }, [containerWidth, cardSize]);

  useEffect(() => {
    onColumnsChange?.(columns);
  }, [columns, onColumnsChange]);

  const rowCount = Math.ceil(assets.length / columns);
  const estimatedRowHeight = Math.round(cardSize * 0.86) + 52 + GRID_GAP;

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimatedRowHeight,
    overscan: 2,
    initialRect: { width: 960, height: 720 },
  });

  const virtualRows = virtualizer.getVirtualItems();

  // Prioritize visible pending thumbnails (120 ms debounce) and evict offscreen fonts.
  useEffect(() => {
    const pendingIds: number[] = [];
    const visibleFontIds: number[] = [];
    for (const vRow of virtualRows) {
      const start = vRow.index * columns;
      const end = Math.min(assets.length, start + columns);
      for (let i = start; i < end; i++) {
        const asset = assets[i];
        if (!asset) continue;
        if (asset.index_status === "pending" && !asset.is_missing) {
          pendingIds.push(asset.id);
        }
        if (asset.kind === "font") {
          visibleFontIds.push(asset.id);
        }
      }
    }

    fontLoader.releaseOffscreen(visibleFontIds);

    const lastRow = virtualRows[virtualRows.length - 1];
    if (
      lastRow &&
      hasMore &&
      !loadingMore &&
      !loading &&
      lastRow.index >= Math.max(0, rowCount - 3)
    ) {
      onLoadMore();
    }

    if (pendingIds.length === 0) return;
    const timer = window.setTimeout(() => {
      onPrioritizeThumbnails(pendingIds);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [
    assets,
    columns,
    hasMore,
    loading,
    loadingMore,
    onLoadMore,
    onPrioritizeThumbnails,
    rowCount,
    virtualRows,
  ]);

  function handlePointerDragStart(asset: Asset, event: React.PointerEvent) {
    startPointerDragGesture(event, () => {
      const idsToDrag = selectedSet.has(asset.id) ? selectedIds : [asset.id];
      onStartNativeDrag(idsToDrag);
    });
  }

  function renderCard(asset: Asset) {
    const selected = selectedSet.has(asset.id);
    const common = {
      asset,
      selected,
      onSelect: onSelectAsset,
      onOpenQuickLook,
      onToggleFavorite,
      onPointerDragStart: handlePointerDragStart,
    };

    switch (asset.kind) {
      case "audio":
        return <AudioCard key={asset.id} {...common} />;
      case "video":
        return (
          <VideoCard
            key={asset.id}
            {...common}
            ffmpegAvailable={ffmpegAvailable}
          />
        );
      case "lut":
      case "preset":
        return (
          <LutCard
            key={asset.id}
            {...common}
            lutSamplePreset={lutSamplePreset}
            lutSampleVersion={lutSampleVersion}
          />
        );
      case "font":
        return (
          <FontCard
            key={asset.id}
            {...common}
            sampleText={fontSampleText}
            sampleSize={fontSampleSize}
            onCopyFontFamily={onCopyFontFamily}
          />
        );
      default:
        return <MediaCard key={asset.id} {...common} />;
    }
  }

  return (
    <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {errorMsg && (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--status-err)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-primary)]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="shrink-0 text-[var(--status-err)]"
              aria-hidden="true"
            />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="h-8 shrink-0 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            {t.retryBtn}
          </button>
        </div>
      )}

      {loading && assets.length === 0 ? (
        <div
          aria-busy="true"
          aria-label={t.loadingAssetsAria}
          className="flex flex-1 flex-col p-4"
        >
          <p className="mb-3 text-xs text-[var(--text-muted)]">
            {t.loadingAssetsLabel}
          </p>
          <div
            className="grid gap-4"
            style={{
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            }}
          >
            {Array.from({ length: Math.min(8, columns * 2) }, (_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
              >
                <div
                  className="w-full bg-[var(--bg-rail)]"
                  style={{ aspectRatio: "4 / 3" }}
                />
                <div className="space-y-2 p-3">
                  <div className="h-3 w-3/4 rounded bg-[var(--bg-elevated)]" />
                  <div className="h-3 w-1/2 rounded bg-[var(--bg-elevated)]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : assets.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8">
          {!hasFolders ? (
            <div className="max-w-md rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center">
              <div className="flex items-center justify-center gap-2">
                <FolderPlus
                  size={18}
                  strokeWidth={1.5}
                  className="shrink-0 text-[var(--accent-ink)]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-medium text-[var(--text-primary)]">
                  {t.emptyNoFolderTitle}
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                {t.emptyNoFolderBody}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] transition-colors hover:bg-[var(--accent-solid-hover)]"
                >
                  <FolderTree size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.createStructuredBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={onAddFolder}
                  className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <FolderPlus size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.addFolderBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="max-w-md rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center">
              <div className="flex items-center justify-center gap-2">
                <Search
                  size={18}
                  strokeWidth={1.5}
                  className="shrink-0 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-medium text-[var(--text-primary)]">
                  {t.emptyNoMatchTitle}
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                {t.emptyNoMatchBody}
              </p>
              <button
                type="button"
                onClick={onResetFilters}
                className="mt-4 inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.resetFilters}</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            role="listbox"
            aria-label={t.assetListAria(total)}
            aria-multiselectable="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onClearSelection();
              }
            }}
            className="flex-1 overflow-y-auto px-4 pt-4 pb-20"
          >
            <div
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {virtualRows.map((vRow) => {
                const startIdx = vRow.index * columns;
                const rowItems = assets.slice(startIdx, startIdx + columns);
                return (
                  <div
                    key={vRow.key}
                    data-index={vRow.index}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${vRow.size - GRID_GAP}px`,
                      transform: `translateY(${vRow.start}px)`,
                      display: "grid",
                      gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                      gap: `${GRID_GAP}px`,
                    }}
                  >
                    {rowItems.map((asset) => renderCard(asset))}
                  </div>
                );
              })}
            </div>
          </div>

          <div
            data-testid="grid-pagination-status"
            className="flex h-9 shrink-0 items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-rail)] px-4 text-xs text-[var(--text-muted)]"
          >
            <span className="font-mono-tabular">
              {t.showingCount(
                formatCount(assets.length, lang),
                formatCount(total, lang)
              )}
            </span>
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={onLoadMore}
                className="h-7 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
              >
                {loadingMore ? t.loadingShort : t.loadMoreBtn}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
