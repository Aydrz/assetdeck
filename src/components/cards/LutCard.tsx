import { CloudOff, SlidersHorizontal, Star } from "lucide-react";
import { formatBytes } from "../../lib/format";
import { resolveThumbSrc } from "../../lib/ipc";
import type { CardCommonProps } from "./MediaCard";

export function LutCard({
  asset,
  selected,
  onSelect,
  onOpenQuickLook,
  onToggleFavorite,
  onPointerDragStart,
}: CardCommonProps) {
  const thumbSrc = resolveThumbSrc(asset);
  const cubeLabel = asset.lut_size ? `${asset.lut_size}³` : "3D";

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={0}
      data-asset-id={asset.id}
      data-asset-kind="lut"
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
        className="relative flex w-full flex-1 items-center justify-center overflow-hidden bg-[var(--bg-rail)]"
        style={{ aspectRatio: "16 / 10" }}
      >
        {thumbSrc ? (
          <img
            src={thumbSrc}
            alt={`Pratinjau LUT ${asset.filename}`}
            width={360}
            height={225}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-[var(--text-muted)]">
            <SlidersHorizontal size={20} strokeWidth={1.5} aria-hidden="true" />
            <span className="font-mono-tabular text-[11px]">
              {asset.index_status === "pending"
                ? "Merender LUT..."
                : `LUT ${cubeLabel}`}
            </span>
          </div>
        )}

        <span
          className="font-mono-tabular pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-xs font-medium"
          style={{
            backgroundColor: "var(--media-scrim)",
            color: "var(--media-scrim-ink)",
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: "var(--media-scrim-accent)" }}
            aria-hidden="true"
          />
          <span>LUT {cubeLabel}</span>
        </span>

        <div className="absolute top-2 right-2 flex items-center gap-1">
          {asset.is_missing && (
            <span
              className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--media-scrim)",
                color: "var(--media-scrim-warn)",
              }}
            >
              <CloudOff size={12} strokeWidth={1.5} aria-hidden="true" />
              <span>Luring</span>
            </span>
          )}
          <button
            type="button"
            aria-label={
              asset.is_favorite
                ? `Hapus ${asset.filename} dari favorit`
                : `Tandai ${asset.filename} sebagai favorit`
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

        <button
          type="button"
          aria-label={`Bandingkan Sebelum dan Sesudah untuk ${asset.filename}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onOpenQuickLook(asset);
          }}
          className="absolute bottom-2 left-2 inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] px-2 text-xs font-medium opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          style={{
            backgroundColor: "var(--media-scrim)",
            color: "var(--media-scrim-ink)",
          }}
        >
          <SlidersHorizontal size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>Bandingkan</span>
        </button>
      </div>

      <div className="flex flex-col gap-1 border-t border-[var(--border-subtle)] px-3 py-2">
        <span
          className="truncate text-xs font-medium text-[var(--text-primary)]"
          title={asset.filename}
        >
          {asset.filename}
        </span>
        <div className="font-mono-tabular flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>
            {asset.lut_size
              ? `${asset.lut_size}x${asset.lut_size}x${asset.lut_size}`
              : "CUBE"}
          </span>
          <span>{formatBytes(asset.size_bytes)}</span>
        </div>
      </div>
    </div>
  );
}
