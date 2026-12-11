import { AlertCircle, CloudOff, Image as ImageIcon, Star } from "lucide-react";
import {
  formatBytes,
  formatDimensions,
  hasTransparencyBg,
} from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { resolveThumbSrc } from "../../lib/ipc";
import type { Asset } from "../../lib/types";

export interface CardCommonProps {
  asset: Asset;
  selected: boolean;
  onSelect: (asset: Asset, event: React.MouseEvent | React.KeyboardEvent) => void;
  onOpenQuickLook: (asset: Asset) => void;
  onToggleFavorite: (asset: Asset) => void;
  onPointerDragStart: (asset: Asset, event: React.PointerEvent) => void;
}

export function MediaCard({
  asset,
  selected,
  onSelect,
  onOpenQuickLook,
  onToggleFavorite,
  onPointerDragStart,
}: CardCommonProps) {
  const { lang, t } = useI18n();
  const thumbSrc = resolveThumbSrc(asset);
  const dims = formatDimensions(asset.width, asset.height);
  const transparentBg = hasTransparencyBg(asset.ext, asset.kind);
  const formatTag = asset.ext.toUpperCase();

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={0}
      data-asset-id={asset.id}
      data-asset-kind={asset.kind}
      draggable={false}
      onPointerDown={(e) => onPointerDragStart(asset, e)}
      onClick={(e) => onSelect(asset, e)}
      onDoubleClick={() => onOpenQuickLook(asset)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onOpenQuickLook(asset);
        }
      }}
      className={[
        "group relative flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] border bg-[var(--bg-surface)] text-left transition-colors select-none",
        selected
          ? "border-[var(--accent-ink)] ring-1 ring-[var(--accent-ink)]"
          : "border-[var(--border-hairline)] hover:border-[var(--text-muted)]",
      ].join(" ")}
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <div
        className={[
          "relative flex w-full flex-1 items-center justify-center overflow-hidden bg-[var(--bg-rail)]",
          transparentBg ? "ad-checkerboard" : "",
        ].join(" ")}
        style={{ aspectRatio: "4 / 3" }}
      >
        {thumbSrc ? (
          <img
            src={thumbSrc}
            alt={asset.filename}
            width={480}
            height={360}
            loading="lazy"
            draggable={false}
            className={
              asset.kind === "vector"
                ? "h-full w-full object-contain p-4"
                : "h-full w-full object-cover"
            }
          />
        ) : asset.index_status === "error" ? (
          <div className="flex flex-col items-center gap-1.5 px-3 text-center text-[var(--status-err)]">
            <AlertCircle size={20} strokeWidth={1.5} aria-hidden="true" />
            <span
              className="line-clamp-2 text-[11px]"
              title={asset.error_msg ?? undefined}
            >
              {asset.error_msg ?? t.previewFailed}
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-[var(--text-muted)]">
            <ImageIcon size={20} strokeWidth={1.5} aria-hidden="true" />
            <span className="font-mono-tabular text-[11px]">
              {asset.index_status === "pending"
                ? t.processingEllipsis
                : formatTag}
            </span>
          </div>
        )}

        <span
          className="font-mono-tabular pointer-events-none absolute top-2 left-2 rounded-[4px] px-2 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: "var(--media-scrim)",
            color: "var(--media-scrim-ink)",
          }}
        >
          {formatTag}
        </span>

        <div className="absolute top-2 right-2 flex items-center gap-1">
          {asset.is_missing && (
            <span
              className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--media-scrim)",
                color: "var(--media-scrim-warn)",
              }}
              title={t.missingFileTitle}
            >
              <CloudOff size={12} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.offlineBadge}</span>
            </span>
          )}
          <button
            type="button"
            aria-label={
              asset.is_favorite
                ? t.removeFavoriteAria(asset.filename)
                : t.addFavoriteAria(asset.filename)
            }
            aria-pressed={asset.is_favorite}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(asset);
            }}
            className={[
              "flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] transition-opacity",
              asset.is_favorite
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
            ].join(" ")}
            style={{
              backgroundColor: "var(--media-scrim)",
              color: asset.is_favorite
                ? "var(--media-scrim-warn)"
                : "var(--media-scrim-ink)",
            }}
          >
            <Star
              size={14}
              strokeWidth={1.5}
              fill={asset.is_favorite ? "currentColor" : "none"}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1 border-t border-[var(--border-subtle)] px-3 py-2">
        <div className="flex items-center gap-2">
          {asset.dominant_hex && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--border-hairline)]"
              style={{ backgroundColor: asset.dominant_hex }}
              title={t.dominantColorTitle(asset.dominant_hex)}
              aria-hidden="true"
            />
          )}
          <span
            className="truncate text-xs font-medium text-[var(--text-primary)]"
            title={asset.filename}
          >
            {asset.filename}
          </span>
        </div>
        <div className="font-mono-tabular flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>{dims ?? asset.kind.toUpperCase()}</span>
          <span>{formatBytes(asset.size_bytes, lang)}</span>
        </div>
      </div>
    </div>
  );
}
