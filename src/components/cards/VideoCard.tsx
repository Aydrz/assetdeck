import { useRef, useState } from "react";
import { AlertCircle, CloudOff, Film, Star } from "lucide-react";
import {
  computeScrubBackgroundPositionX,
  computeScrubFrameIndex,
  formatBytes,
  formatDimensions,
  formatDurationMs,
} from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { resolveSpriteSrc, resolveThumbSrc } from "../../lib/ipc";
import type { CardCommonProps } from "./MediaCard";

export interface VideoCardProps extends CardCommonProps {
  ffmpegAvailable: boolean;
}

export function VideoCard({
  asset,
  selected,
  ffmpegAvailable,
  onSelect,
  onOpenQuickLook,
  onToggleFavorite,
  onPointerDragStart,
}: VideoCardProps) {
  const { lang, t } = useI18n();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);

  const thumbSrc = resolveThumbSrc(asset);
  const spriteSrc = resolveSpriteSrc(asset);
  const frameCount = Math.max(1, asset.sprite_frames || 10);
  const hasSprite = Boolean(spriteSrc && asset.sprite_frames > 0);
  const isScrubbing = scrubRatio !== null && hasSprite;
  const frameIndex = isScrubbing
    ? computeScrubFrameIndex(scrubRatio, frameCount)
    : 0;
  const scrubTimeMs =
    isScrubbing && asset.duration_ms
      ? Math.round(scrubRatio * asset.duration_ms)
      : asset.duration_ms;

  const is4k = (asset.width ?? 0) >= 3840 || (asset.height ?? 0) >= 2160;
  const dims = formatDimensions(asset.width, asset.height);

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const el = frameRef.current;
    if (!el || !hasSprite) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(
      0.999,
      Math.max(0, (e.clientX - rect.left) / rect.width)
    );
    setScrubRatio(ratio);
  }

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={0}
      data-asset-id={asset.id}
      data-asset-kind="video"
      data-scrub-frame={isScrubbing ? frameIndex : undefined}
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
        ref={frameRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setScrubRatio(null)}
        className="relative flex w-full flex-1 items-center justify-center overflow-hidden bg-[var(--bg-rail)]"
        style={{ aspectRatio: "16 / 9" }}
      >
        {isScrubbing && spriteSrc ? (
          <div
            data-testid="video-sprite-layer"
            className="h-full w-full bg-no-repeat"
            style={{
              backgroundImage: `url("${spriteSrc}")`,
              backgroundSize: `${frameCount * 100}% 100%`,
              backgroundPosition: `${computeScrubBackgroundPositionX(frameIndex, frameCount)} 0%`,
            }}
          />
        ) : thumbSrc ? (
          <img
            src={thumbSrc}
            alt={asset.filename}
            width={480}
            height={270}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : asset.index_status === "error" ? (
          <div className="flex flex-col items-center gap-1.5 px-3 text-center text-[var(--status-err)]">
            <AlertCircle size={20} strokeWidth={1.5} aria-hidden="true" />
            <span className="line-clamp-2 text-[11px]" title={asset.error_msg ?? undefined}>
              {asset.error_msg ?? t.previewFailed}
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-3 text-center text-[var(--text-muted)]">
            <Film size={20} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[11px]">
              {!ffmpegAvailable
                ? t.setupFfmpegHint
                : asset.index_status === "pending"
                  ? t.creatingVideoPoster
                  : t.videoPreviewUnavailable}
            </span>
          </div>
        )}

        <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1">
          <span
            className="font-mono-tabular rounded-[4px] px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: "var(--media-scrim)",
              color: "var(--media-scrim-ink)",
            }}
          >
            {asset.ext.toUpperCase()}
          </span>
          {is4k && (
            <span
              className="font-mono-tabular rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--media-scrim)",
                color: "var(--media-scrim-accent)",
              }}
            >
              4K
            </span>
          )}
          {asset.has_alpha && (
            <span
              data-testid="video-alpha-badge"
              className="font-mono-tabular rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--media-scrim)",
                color: "var(--media-scrim-accent)",
              }}
            >
              ALPHA
            </span>
          )}
        </div>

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

        <span
          className="font-mono-tabular pointer-events-none absolute right-2 bottom-2 rounded-[4px] px-2 py-0.5 text-xs font-medium"
          style={{
            backgroundColor: "var(--media-scrim)",
            color: "var(--media-scrim-ink)",
          }}
        >
          {formatDurationMs(scrubTimeMs)}
        </span>

        {hasSprite && (
          <div
            aria-hidden="true"
            className={[
              "pointer-events-none absolute right-2 bottom-1 left-2 flex gap-0.5 transition-opacity",
              isScrubbing ? "opacity-100" : "opacity-0 group-hover:opacity-75",
            ].join(" ")}
          >
            {Array.from({ length: frameCount }, (_, idx) => (
              <span
                key={idx}
                className="h-[3px] flex-1 rounded-full"
                style={{
                  backgroundColor:
                    isScrubbing && idx === frameIndex
                      ? "var(--media-scrim-accent)"
                      : "rgba(241, 245, 249, 0.35)",
                }}
              />
            ))}
          </div>
        )}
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
            {dims ?? (!ffmpegAvailable ? t.ffmpegInactive : t.kindNames.video)}
          </span>
          <span>{formatBytes(asset.size_bytes, lang)}</span>
        </div>
      </div>
    </div>
  );
}
