import { useEffect, useMemo, useRef, useState } from "react";
import { CloudOff, Pause, Play, Star } from "lucide-react";
import { audioPlayer, type AudioPlayerState } from "../../lib/audioPlayer";
import {
  formatBpm,
  formatBytes,
  formatDurationMs,
  formatSampleRate,
} from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { resolveFileSrc } from "../../lib/ipc";
import type { CardCommonProps } from "./MediaCard";

const FALLBACK_PEAKS: number[] = Array.from({ length: 96 }, (_, i) =>
  Math.round(36 + Math.abs(Math.sin(i * 0.28)) * 120)
);

export function AudioCard({
  asset,
  selected,
  onSelect,
  onOpenQuickLook,
  onToggleFavorite,
  onPointerDragStart,
}: CardCommonProps) {
  const { lang, t } = useI18n();
  const [playerState, setPlayerState] = useState<AudioPlayerState>(() =>
    audioPlayer.getState()
  );
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const hoverStartedRef = useRef(false);
  const hoverDelayRef = useRef<number | null>(null);
  const pendingRatioRef = useRef<number>(0);
  const waveRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (hoverDelayRef.current !== null) {
        window.clearTimeout(hoverDelayRef.current);
      }
    };
  }, []);

  useEffect(() => {
    return audioPlayer.subscribe((next) => {
      setPlayerState(next);
    });
  }, []);

  const peaks = useMemo(() => {
    if (asset.waveform_peaks && asset.waveform_peaks.length === 96) {
      return asset.waveform_peaks;
    }
    return FALLBACK_PEAKS;
  }, [asset.waveform_peaks]);

  const isActive = playerState.activeAssetId === asset.id;
  const isPlaying = isActive && playerState.playing;
  const activeRatio = isActive ? playerState.progress : hoverRatio ?? 0;
  const activeBarIndex = Math.floor(activeRatio * peaks.length);
  const fileSrc = resolveFileSrc(asset);
  const sampleRateText = formatSampleRate(asset.sample_rate);
  const bpmText = formatBpm(asset.audio_bpm);

  function ratioFromPointer(clientX: number): number {
    const el = waveRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(0.999, Math.max(0, (clientX - rect.left) / rect.width));
  }

  function handleWavePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ratio = ratioFromPointer(e.clientX);
    setHoverRatio(ratio);
    pendingRatioRef.current = ratio;
    if (!playerState.hoverEnabled || asset.is_missing) return;

    if (
      hoverStartedRef.current ||
      audioPlayer.getState().activeAssetId === asset.id
    ) {
      hoverStartedRef.current = true;
      audioPlayer.hoverScrub(asset.id, fileSrc, ratio, asset.duration_ms);
      return;
    }

    if (hoverDelayRef.current === null) {
      hoverDelayRef.current = window.setTimeout(() => {
        hoverDelayRef.current = null;
        hoverStartedRef.current = true;
        audioPlayer.hoverScrub(
          asset.id,
          fileSrc,
          pendingRatioRef.current,
          asset.duration_ms
        );
      }, 80);
    }
  }

  function handleWavePointerLeave() {
    setHoverRatio(null);
    if (hoverDelayRef.current !== null) {
      window.clearTimeout(hoverDelayRef.current);
      hoverDelayRef.current = null;
    }
    if (hoverStartedRef.current && playerState.hoverEnabled) {
      hoverStartedRef.current = false;
      if (audioPlayer.getState().activeAssetId === asset.id) {
        audioPlayer.pause();
      }
    }
  }

  function handleWaveClick(e: React.MouseEvent<HTMLDivElement>) {
    e.stopPropagation();
    if (asset.is_missing) return;
    if (hoverDelayRef.current !== null) {
      window.clearTimeout(hoverDelayRef.current);
      hoverDelayRef.current = null;
    }
    const ratio = ratioFromPointer(e.clientX);
    hoverStartedRef.current = false;
    audioPlayer.playAsset(asset.id, fileSrc, ratio, asset.duration_ms);
  }

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={0}
      data-asset-id={asset.id}
      data-asset-kind="audio"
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
        "group relative flex h-full flex-col justify-between overflow-hidden rounded-[var(--radius-card)] border bg-[var(--bg-surface)] p-3 text-left transition-colors select-none",
        selected
          ? "border-[var(--accent-ink)] ring-1 ring-[var(--accent-ink)]"
          : "border-[var(--border-hairline)] hover:border-[var(--text-muted)]",
      ].join(" ")}
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={asset.is_missing}
            aria-label={
              isPlaying
                ? t.pauseAudioAria(asset.filename)
                : t.playAudioAria(asset.filename)
            }
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              hoverStartedRef.current = false;
              audioPlayer.toggleAsset(asset.id, fileSrc, asset.duration_ms);
            }}
            className={[
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors",
              isPlaying
                ? "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-[var(--accent-on-solid)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-rail)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]",
            ].join(" ")}
          >
            {isPlaying ? (
              <Pause size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Play size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>

          <div className="flex flex-col">
            <span className="font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)]">
              {asset.ext.toUpperCase()}
              {sampleRateText ? ` ${sampleRateText}` : ""}
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {formatDurationMs(asset.duration_ms)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {bpmText && (
            <span
              data-testid="audio-bpm-badge"
              className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-secondary)]"
            >
              {bpmText}
            </span>
          )}
          {asset.is_missing && (
            <span
              className="inline-flex items-center gap-1 rounded-[4px] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--status-warn)]"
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
            className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <Star
              size={14}
              strokeWidth={1.5}
              fill={asset.is_favorite ? "currentColor" : "none"}
              className={asset.is_favorite ? "text-[var(--status-warn)]" : ""}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <div
        ref={waveRef}
        role="slider"
        tabIndex={0}
        aria-label={t.waveformAria(asset.filename)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(activeRatio * 100)}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={handleWavePointerMove}
        onPointerLeave={handleWavePointerLeave}
        onClick={handleWaveClick}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.stopPropagation();
            audioPlayer.playAsset(
              asset.id,
              fileSrc,
              Math.min(0.99, activeRatio + 0.05),
              asset.duration_ms
            );
          } else if (e.key === "ArrowLeft") {
            e.stopPropagation();
            audioPlayer.playAsset(
              asset.id,
              fileSrc,
              Math.max(0, activeRatio - 0.05),
              asset.duration_ms
            );
          }
        }}
        className="relative my-2 flex min-h-[76px] w-full flex-1 cursor-pointer items-center gap-[1px] overflow-hidden px-1 py-2"
      >
        {peaks.map((peak, idx) => {
          const heightPct = Math.max(14, Math.round((peak / 255) * 100));
          const isLit =
            (isActive || hoverRatio !== null) && idx <= activeBarIndex;
          return (
            <span
              key={idx}
              className="flex-1 rounded-full transition-colors"
              style={{
                height: `${heightPct}%`,
                backgroundColor: isLit
                  ? "var(--accent-ink)"
                  : "var(--accent-passive-track)",
              }}
            />
          );
        })}

        {(isActive || hoverRatio !== null) && (
          <div
            className="pointer-events-none absolute top-1 bottom-1 w-[1.5px]"
            style={{
              left: `${(activeRatio * 100).toFixed(2)}%`,
              backgroundColor: "var(--accent-ink)",
            }}
          >
            {isPlaying && (
              <span
                className="absolute -top-0.5 -left-[2.5px] h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "var(--accent-secondary)" }}
              />
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <span
          className="truncate text-xs font-medium text-[var(--text-primary)]"
          title={asset.filename}
        >
          {asset.filename}
        </span>
        <div className="font-mono-tabular flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>
            {asset.channels === 1
              ? t.monoLabel
              : asset.channels === 2
                ? t.stereoLabel
                : t.audioLabel}
          </span>
          <span>{formatBytes(asset.size_bytes, lang)}</span>
        </div>
      </div>
    </div>
  );
}
