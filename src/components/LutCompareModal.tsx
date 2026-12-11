import { useEffect, useRef, useState } from "react";
import { Eye, Star, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import {
  previewLutImageUrl,
  resolveLutSampleSrc,
  resolveThumbSrc,
} from "../lib/ipc";
import { useModalFocusTrap } from "../lib/modalFocus";
import type { Asset, LutSamplePreset, LutSpace } from "../lib/types";

type CompareSpaceMode = "auto" | LutSpace;

export interface LutCompareModalProps {
  open: boolean;
  assets: Asset[];
  lutSamplePreset: LutSamplePreset;
  lutSampleRec709Path: string | null;
  lutSampleLogPath: string | null;
  lutSampleVersion: number;
  onClose: () => void;
  onSetRating: (assetId: number, rating: number) => void;
  onToggleFavorite: (asset: Asset) => void;
}

export function LutCompareModal({
  open,
  assets,
  lutSamplePreset,
  lutSampleRec709Path,
  lutSampleLogPath,
  lutSampleVersion,
  onClose,
  onSetRating,
  onToggleFavorite,
}: LutCompareModalProps) {
  const { t } = useI18n();
  const [samplePreset, setSamplePreset] =
    useState<LutSamplePreset>(lutSamplePreset);
  const [spaceMode, setSpaceMode] = useState<CompareSpaceMode>("rec709");
  const [intensity, setIntensity] = useState<number>(100);
  const [peekingBefore, setPeekingBefore] = useState<boolean>(false);
  const [tileUrls, setTileUrls] = useState<Record<number, string>>({});
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(open, dialogRef);

  const visibleAssets = assets.slice(0, 6);

  useEffect(() => {
    if (!open) return;
    setSamplePreset(lutSamplePreset);
    setIntensity(100);
    setPeekingBefore(false);
    const hasOnlyLog =
      visibleAssets.length > 0 &&
      visibleAssets.every((a) => a.kind === "lut" && a.lut_space === "log");
    setSpaceMode(hasOnlyLog ? "log" : "rec709");
  }, [open, lutSamplePreset]);

  useEffect(() => {
    if (!open || visibleAssets.length === 0) return;
    let cancelled = false;
    const revokers: Array<() => void> = [];

    const timer = window.setTimeout(() => {
      void Promise.all(
        visibleAssets.map(async (asset) => {
          const targetSpace: LutSpace =
            spaceMode === "auto"
              ? asset.kind === "preset"
                ? "rec709"
                : asset.lut_space ?? "rec709"
              : spaceMode;
          const customPath =
            samplePreset === "custom"
              ? targetSpace === "log"
                ? lutSampleLogPath
                : lutSampleRec709Path
              : null;
          try {
            const res = await previewLutImageUrl(
              asset.id,
              customPath,
              intensity / 100,
              samplePreset,
              targetSpace
            );
            revokers.push(res.revoke);
            return [asset.id, res.url] as const;
          } catch {
            return [
              asset.id,
              resolveThumbSrc(asset) ??
                resolveLutSampleSrc(lutSampleVersion, targetSpace, samplePreset),
            ] as const;
          }
        })
      ).then((entries) => {
        if (cancelled) return;
        const map: Record<number, string> = {};
        for (const [id, url] of entries) {
          map[id] = url;
        }
        setTileUrls(map);
      });
    }, 30);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      for (const fn of revokers) fn();
    };
  }, [
    open,
    visibleAssets.map((a) => a.id).join(","),
    samplePreset,
    spaceMode,
    intensity,
    lutSampleRec709Path,
    lutSampleLogPath,
    lutSampleVersion,
  ]);

  if (!open || visibleAssets.length < 2) return null;

  const gridColsClass =
    visibleAssets.length <= 2 || visibleAssets.length === 4
      ? "grid-cols-1 sm:grid-cols-2"
      : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.compareWallDialogAria}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex flex-col bg-black/80 p-4 md:p-6"
    >
      <div className="ad-hud-frosted mx-auto flex min-h-12 w-full max-w-6xl shrink-0 flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] px-4 py-2">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">
          {t.compareWallTitle(visibleAssets.length)}
        </h2>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label={t.samplePresetLabel}
            className="flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] p-0.5"
          >
            {(
              [
                ["daylight", t.sampleDaylight],
                ["dusk", t.sampleDusk],
                ["custom", t.sampleCustom],
              ] as Array<[LutSamplePreset, string]>
            ).map(([presetId, label]) => (
              <button
                key={presetId}
                type="button"
                aria-pressed={samplePreset === presetId}
                onClick={() => setSamplePreset(presetId)}
                className={[
                  "h-7 rounded-[4px] px-2 text-xs font-medium transition-colors",
                  samplePreset === presetId
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label={t.metaColorSpace}
            className="flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] p-0.5"
          >
            {(
              [
                ["rec709", "REC.709"],
                ["log", "LOG"],
                ["auto", t.compareSpaceAuto],
              ] as Array<[CompareSpaceMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={spaceMode === mode}
                onClick={() => setSpaceMode(mode)}
                className={[
                  "font-mono-tabular h-7 rounded-[4px] px-2 text-[11px] font-medium transition-colors",
                  spaceMode === mode
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="compare-intensity-slider"
              className="text-xs text-[var(--text-secondary)]"
            >
              {t.intensityLabel}
            </label>
            <div className="relative flex w-28 items-center">
              <div className="ad-hatch-track pointer-events-none absolute inset-x-0">
                <div
                  className="ad-hatch-fill"
                  style={{
                    transform: `scaleX(${(intensity / 100).toFixed(2)})`,
                  }}
                />
              </div>
              <input
                id="compare-intensity-slider"
                type="range"
                min={0}
                max={100}
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                aria-label={t.intensitySliderAria}
                className="relative z-10 h-5 w-full cursor-pointer opacity-0"
              />
            </div>
            <span
              data-testid="compare-intensity-value"
              className="font-mono-tabular w-9 text-right text-xs font-medium text-[var(--accent-ink)]"
            >
              {intensity}%
            </span>
          </div>

          <button
            type="button"
            aria-pressed={peekingBefore}
            onPointerDown={() => setPeekingBefore(true)}
            onPointerUp={() => setPeekingBefore(false)}
            onPointerLeave={() => setPeekingBefore(false)}
            onPointerCancel={() => setPeekingBefore(false)}
            onKeyDown={(e) => {
              if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                setPeekingBefore((p) => !p);
              }
            }}
            className={[
              "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border px-3 text-xs font-medium transition-colors",
              peekingBefore
                ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]",
            ].join(" ")}
          >
            <Eye size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>{peekingBefore ? t.showingBefore : t.holdPeekBefore}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeCompareAria}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mx-auto mt-3 min-h-0 w-full max-w-5xl flex-1 overflow-y-auto rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
        <div className={`grid gap-3.5 ${gridColsClass}`}>
          {visibleAssets.map((asset) => {
            const tileSpace: LutSpace =
              spaceMode === "auto"
                ? asset.kind === "preset"
                  ? "rec709"
                  : asset.lut_space ?? "rec709"
                : spaceMode;
            const beforeSrc = resolveLutSampleSrc(
              lutSampleVersion,
              tileSpace,
              samplePreset
            );
            const afterSrc = tileUrls[asset.id] ?? resolveThumbSrc(asset) ?? beforeSrc;
            const imgSrc = peekingBefore ? beforeSrc : afterSrc;
            const badge =
              asset.kind === "preset"
                ? "XMP"
                : (asset.lut_space ?? "rec709") === "log"
                  ? "LOG"
                  : "REC.709";

            return (
              <div
                key={asset.id}
                data-testid={`compare-tile-${asset.id}`}
                className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
              >
                <div
                  className="relative w-full overflow-hidden bg-[var(--bg-rail)]"
                  style={{ aspectRatio: "16 / 9" }}
                >
                  <img
                    src={imgSrc}
                    alt={asset.filename}
                    width={480}
                    height={300}
                    draggable={false}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className="font-mono-tabular pointer-events-none absolute top-2 left-2 rounded-[4px] px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--media-scrim)",
                      color: peekingBefore
                        ? "var(--media-scrim-ink)"
                        : badge === "LOG"
                          ? "var(--media-scrim-warn)"
                          : "var(--media-scrim-accent)",
                    }}
                  >
                    {peekingBefore ? t.beforeLabel : badge}
                  </span>
                  <button
                    type="button"
                    aria-pressed={asset.is_favorite}
                    aria-label={
                      asset.is_favorite
                        ? t.removeFavoriteAria(asset.filename)
                        : t.addFavoriteAria(asset.filename)
                    }
                    onClick={() => onToggleFavorite(asset)}
                    className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)]"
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

                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2">
                  <div className="min-w-0">
                    <p
                      className="truncate text-xs font-medium text-[var(--text-primary)]"
                      title={asset.filename}
                    >
                      {asset.filename}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                      {asset.kind === "preset"
                        ? "Lightroom XMP"
                        : asset.lut_size
                          ? `${asset.lut_size}x${asset.lut_size}x${asset.lut_size}`
                          : "CUBE"}
                    </p>
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-0.5"
                    role="group"
                    aria-label={t.ratingGroupAria}
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const filled = asset.rating >= star;
                      return (
                        <button
                          key={star}
                          type="button"
                          aria-label={t.rateStarAria(star)}
                          onClick={() =>
                            onSetRating(
                              asset.id,
                              asset.rating === star ? 0 : star
                            )
                          }
                          className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
                        >
                          <Star
                            size={13}
                            strokeWidth={1.5}
                            fill={filled ? "currentColor" : "none"}
                            className={filled ? "text-[var(--status-warn)]" : ""}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
