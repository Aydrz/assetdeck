import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  Grid,
  ImagePlus,
  Pause,
  Play,
  RotateCcw,
  Star,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { audioPlayer, type AudioPlayerState } from "../lib/audioPlayer";
import { fontLoader } from "../lib/fontLoader";
import {
  formatBytes,
  formatDimensions,
  formatDurationMs,
  hasTransparencyBg,
} from "../lib/format";
import {
  pickFileDialog,
  previewLutImageUrl,
  resolveFileSrc,
  resolveLutSampleSrc,
  resolveThumbSrc,
} from "../lib/ipc";
import { useModalFocusTrap } from "../lib/modalFocus";
import type { Asset } from "../lib/types";

const FONT_WATERFALL_SIZES = [12, 16, 22, 30, 42, 56, 64];

export interface QuickLookModalProps {
  asset: Asset | null;
  hasPrev: boolean;
  hasNext: boolean;
  lutSamplePath: string | null;
  lutSampleVersion: number;
  fontSampleText: string;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleFavorite: (asset: Asset) => void;
  onOpenDefaultApp: (assetId: number) => void;
  onRevealExplorer: (assetId: number) => void;
  onUpdateLutSamplePath: (path: string | null) => void;
}

export function QuickLookModal({
  asset,
  hasPrev,
  hasNext,
  lutSamplePath,
  lutSampleVersion,
  fontSampleText,
  onClose,
  onPrev,
  onNext,
  onToggleFavorite,
  onOpenDefaultApp,
  onRevealExplorer,
  onUpdateLutSamplePath,
}: QuickLookModalProps) {
  const [zoom, setZoom] = useState<number>(1);
  const [checkerboard, setCheckerboard] = useState<boolean>(true);
  const [splitPct, setSplitPct] = useState<number>(50);
  const [lutIntensity, setLutIntensity] = useState<number>(100);
  const [lutAfterUrl, setLutAfterUrl] = useState<string | null>(null);
  const [lutLoading, setLutLoading] = useState<boolean>(false);
  const [localFontText, setLocalFontText] = useState<string>(fontSampleText);
  const [loadedFontFamily, setLoadedFontFamily] = useState<string | null>(null);
  const [copiedFont, setCopiedFont] = useState<boolean>(false);
  const [audioState, setAudioState] = useState<AudioPlayerState>(() =>
    audioPlayer.getState()
  );
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const splitBoxRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(Boolean(asset), dialogRef);

  useEffect(() => {
    setLocalFontText(fontSampleText);
  }, [fontSampleText]);

  useEffect(() => {
    return audioPlayer.subscribe(setAudioState);
  }, []);

  useEffect(() => {
    if (!asset) return;
    setZoom(1);
    setCheckerboard(hasTransparencyBg(asset.ext, asset.kind));
    setSplitPct(50);
    setLutIntensity(100);
  }, [asset?.id, asset?.ext, asset?.kind]);

  useEffect(() => {
    if (!asset || asset.kind !== "lut") {
      setLutAfterUrl(null);
      return;
    }
    let cancelled = false;
    let revokeFn: (() => void) | null = null;
    setLutLoading(true);

    const timer = window.setTimeout(() => {
      void previewLutImageUrl(asset.id, lutSamplePath, lutIntensity / 100)
        .then((res) => {
          if (cancelled) {
            res.revoke();
            return;
          }
          revokeFn = res.revoke;
          setLutAfterUrl(res.url);
        })
        .catch(() => {
          if (!cancelled) {
            setLutAfterUrl(resolveThumbSrc(asset));
          }
        })
        .finally(() => {
          if (!cancelled) setLutLoading(false);
        });
    }, 35);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (revokeFn) revokeFn();
    };
  }, [asset, lutIntensity, lutSamplePath, lutSampleVersion]);

  useEffect(() => {
    if (!asset || asset.kind !== "font" || asset.is_missing) {
      setLoadedFontFamily(null);
      return;
    }
    let active = true;
    void fontLoader.acquire(asset.id, resolveFileSrc(asset)).then((fam) => {
      if (active) setLoadedFontFamily(fam);
    });
    return () => {
      active = false;
    };
  }, [asset]);

  if (!asset) return null;

  const dims = formatDimensions(asset.width, asset.height);
  const fileUrl = resolveFileSrc(asset);
  const thumbUrl = resolveThumbSrc(asset);
  const lutBeforeUrl = resolveLutSampleSrc(lutSampleVersion);
  const isAudioPlaying =
    audioState.activeAssetId === asset.id && audioState.playing;

  function handleSplitPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const box = splitBoxRef.current;
    if (!box) return;
    const updateFromClientX = (clientX: number) => {
      const rect = box.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.min(
        100,
        Math.max(0, ((clientX - rect.left) / rect.width) * 100)
      );
      setSplitPct(Math.round(pct));
    };
    updateFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  async function handlePickLutSample() {
    const picked = await pickFileDialog("Pilih Foto Sampel LUT", [
      "png",
      "jpg",
      "jpeg",
      "webp",
    ]);
    if (picked) {
      onUpdateLutSamplePath(picked);
    }
  }

  async function handleCopyFontFamily() {
    const name = asset?.font_family ?? asset?.filename ?? "";
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(name);
      }
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
    setCopiedFont(true);
    window.setTimeout(() => setCopiedFont(false), 1400);
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${asset.filename}`}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex flex-col bg-black/75 p-4 md:p-6"
    >
      <div className="ad-hud-frosted mx-auto flex h-12 w-full max-w-6xl shrink-0 items-center justify-between gap-3 rounded-[var(--radius-panel)] px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-sm font-medium text-[var(--text-primary)]">
            {asset.filename}
          </span>
          <span className="font-mono-tabular hidden shrink-0 text-xs text-[var(--text-muted)] sm:inline">
            {asset.ext.toUpperCase()}
            {dims ? ` ${dims}` : ""}
            {asset.duration_ms ? ` ${formatDurationMs(asset.duration_ms)}` : ""}
            {` ${formatBytes(asset.size_bytes)}`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={onPrev}
            aria-label="Aset sebelumnya"
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
          >
            <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!hasNext}
            onClick={onNext}
            aria-label="Aset berikutnya"
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
          >
            <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-pressed={asset.is_favorite}
            aria-label="Ubah status favorit"
            onClick={() => onToggleFavorite(asset)}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <Star
              size={16}
              strokeWidth={1.5}
              fill={asset.is_favorite ? "currentColor" : "none"}
              className={asset.is_favorite ? "text-[var(--status-warn)]" : ""}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            disabled={asset.is_missing}
            onClick={() => onRevealExplorer(asset.id)}
            className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
          >
            <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Explorer</span>
          </button>

          <button
            type="button"
            disabled={asset.is_missing}
            onClick={() => onOpenDefaultApp(asset.id)}
            className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
          >
            <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Buka</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau"
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mx-auto mt-3 flex min-h-0 w-full max-w-6xl flex-1 flex-col items-center justify-center overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
        {asset.kind === "lut" && (
          <div className="flex h-full w-full flex-col items-center justify-between gap-4">
            <div
              ref={splitBoxRef}
              data-testid="lut-split-stage"
              onPointerDown={handleSplitPointerDown}
              className="relative flex min-h-0 w-full max-w-4xl flex-1 cursor-ew-resize items-center justify-center overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] select-none"
            >
              <img
                src={lutAfterUrl ?? thumbUrl ?? lutBeforeUrl}
                alt={`Sesudah LUT ${asset.filename}`}
                width={720}
                height={450}
                draggable={false}
                className="h-full w-full object-contain"
              />

              <div
                data-testid="lut-before-clip"
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{
                  clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                }}
              >
                <img
                  src={lutBeforeUrl}
                  alt="Foto sampel sebelum LUT"
                  width={720}
                  height={450}
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              </div>

              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/90"
                style={{ left: `${splitPct}%` }}
              >
                <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-[var(--bg-rail)] text-[var(--text-primary)] shadow-md">
                  <ChevronLeft size={12} strokeWidth={2} />
                  <ChevronRight size={12} strokeWidth={2} />
                </div>
              </div>

              <span
                className="pointer-events-none absolute top-3 left-3 rounded-[4px] px-2 py-1 text-xs font-medium"
                style={{
                  backgroundColor: "var(--media-scrim)",
                  color: "var(--media-scrim-ink)",
                }}
              >
                Sebelum
              </span>
              <span
                className="font-mono-tabular pointer-events-none absolute top-3 right-3 rounded-[4px] px-2 py-1 text-xs font-medium"
                style={{
                  backgroundColor: "var(--media-scrim)",
                  color: "var(--media-scrim-ink)",
                }}
              >
                Sesudah {lutIntensity}%{lutLoading ? " ..." : ""}
              </span>
            </div>

            <div className="flex w-full max-w-4xl flex-wrap items-center justify-between gap-4 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
              <div className="flex items-center gap-3">
                <label
                  htmlFor="lut-split-slider"
                  className="text-xs font-medium text-[var(--text-secondary)]"
                >
                  Pembelah
                </label>
                <input
                  id="lut-split-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={splitPct}
                  onChange={(e) => setSplitPct(Number(e.target.value))}
                  aria-label="Posisi pembelah Sebelum dan Sesudah"
                  className="ad-range w-32"
                />
                <span className="font-mono-tabular w-10 text-right text-xs text-[var(--text-muted)]">
                  {splitPct}%
                </span>
              </div>

              <div className="flex min-w-[220px] flex-1 items-center gap-3">
                <label
                  htmlFor="lut-intensity-slider"
                  className="shrink-0 text-xs font-medium text-[var(--text-secondary)]"
                >
                  Intensitas
                </label>
                <div className="relative flex flex-1 items-center">
                  <div className="ad-hatch-track pointer-events-none absolute inset-x-0">
                    <div
                      className="ad-hatch-fill"
                      style={{
                        transform: `scaleX(${(lutIntensity / 100).toFixed(2)})`,
                      }}
                    />
                  </div>
                  <input
                    id="lut-intensity-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={lutIntensity}
                    onChange={(e) => setLutIntensity(Number(e.target.value))}
                    aria-label="Intensitas LUT"
                    className="relative z-10 h-5 w-full cursor-pointer opacity-0"
                  />
                </div>
                <span
                  data-testid="lut-intensity-value"
                  className="font-mono-tabular w-10 text-right text-xs font-medium text-[var(--accent-ink)]"
                >
                  {lutIntensity}%
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePickLutSample()}
                  className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <ImagePlus size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>Ganti Sampel</span>
                </button>
                {lutSamplePath && (
                  <button
                    type="button"
                    onClick={() => onUpdateLutSamplePath(null)}
                    className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                  >
                    <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>Bawaan</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {asset.kind === "video" && (
          <div className="flex h-full w-full flex-col items-center justify-center">
            {asset.is_missing ? (
              <p className="text-sm text-[var(--status-warn)]">
                Berkas video sedang luring. Sambungkan drive sumber untuk
                memutarnya.
              </p>
            ) : (
              <video
                key={asset.id}
                src={fileUrl}
                poster={thumbUrl ?? undefined}
                width={asset.width ?? 1280}
                height={asset.height ?? 720}
                controls
                preload="metadata"
                className="max-h-full max-w-full rounded-[var(--radius-card)] bg-black"
              />
            )}
          </div>
        )}

        {asset.kind === "audio" && (
          <div className="flex w-full max-w-2xl flex-col gap-5 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={asset.is_missing}
                  aria-label={isAudioPlaying ? "Jeda audio" : "Putar audio"}
                  onClick={() =>
                    audioPlayer.toggleAsset(asset.id, fileUrl, asset.duration_ms)
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-solid)] text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-40"
                >
                  {isAudioPlaying ? (
                    <Pause size={18} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Play size={18} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {asset.filename}
                  </p>
                  <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                    {formatDurationMs(
                      audioState.activeAssetId === asset.id
                        ? Math.round(audioState.currentTimeSec * 1000)
                        : 0
                    )}{" "}
                    / {formatDurationMs(asset.duration_ms)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Volume2
                  size={16}
                  strokeWidth={1.5}
                  className="text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioState.volume * 100)}
                  onChange={(e) =>
                    audioPlayer.setVolume(Number(e.target.value) / 100)
                  }
                  aria-label="Volume pemutar audio"
                  className="ad-range w-24"
                />
              </div>
            </div>

            <div className="flex h-28 items-center gap-0.5 rounded-[var(--radius-card)] border border-[var(--border-subtle)] bg-[var(--bg-rail)] p-3">
              {(asset.waveform_peaks ?? Array.from({ length: 96 }, () => 80)).map(
                (peak, idx) => {
                  const pct = Math.max(12, Math.round((peak / 255) * 100));
                  const ratio =
                    audioState.activeAssetId === asset.id
                      ? audioState.progress
                      : 0;
                  const lit = idx / 96 <= ratio;
                  return (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Lompat ke posisi ${Math.round((idx / 96) * 100)}%`}
                      onClick={() =>
                        audioPlayer.playAsset(
                          asset.id,
                          fileUrl,
                          idx / 96,
                          asset.duration_ms
                        )
                      }
                      className="flex h-full flex-1 items-center"
                    >
                      <span
                        className="w-full rounded-full"
                        style={{
                          height: `${pct}%`,
                          backgroundColor: lit
                            ? "var(--accent-ink)"
                            : "var(--accent-passive-track)",
                        }}
                      />
                    </button>
                  );
                }
              )}
            </div>
          </div>
        )}

        {asset.kind === "font" && (
          <div className="flex h-full w-full max-w-4xl flex-col gap-4 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
              <div className="flex min-w-[220px] flex-1 items-center gap-2">
                <label
                  htmlFor="quicklook-font-sample"
                  className="shrink-0 text-xs font-medium text-[var(--text-secondary)]"
                >
                  Teks Uji
                </label>
                <input
                  id="quicklook-font-sample"
                  type="text"
                  value={localFontText}
                  onChange={(e) => setLocalFontText(e.target.value)}
                  className="h-8 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)]"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleCopyFontFamily()}
                className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-3 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)]"
              >
                {copiedFont ? (
                  <>
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>Nama Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>Salin Nama</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3">
              {FONT_WATERFALL_SIZES.map((sz) => (
                <div key={sz} className="flex items-baseline gap-4 py-3">
                  <span className="font-mono-tabular w-12 shrink-0 text-xs text-[var(--text-muted)]">
                    {sz}px
                  </span>
                  <p
                    className="min-w-0 flex-1 truncate leading-snug text-[var(--text-primary)]"
                    style={{
                      fontSize: `${sz}px`,
                      fontFamily: loadedFontFamily
                        ? `"${loadedFontFamily}", "${asset.font_family ?? ""}", var(--font-ui)`
                        : `"${asset.font_family ?? ""}", var(--font-ui)`,
                    }}
                  >
                    {localFontText.trim() || "Judul Kampanye 2026"}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {(asset.kind === "image" ||
          asset.kind === "vector" ||
          asset.kind === "raw" ||
          asset.kind === "psd") && (
          <div className="flex h-full w-full flex-col gap-3">
            <div
              className={[
                "relative flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)]",
                checkerboard ? "ad-checkerboard" : "bg-[var(--bg-rail)]",
              ].join(" ")}
            >
              <img
                src={
                  asset.kind === "raw" || asset.kind === "psd"
                    ? thumbUrl ?? fileUrl
                    : fileUrl
                }
                alt={asset.filename}
                width={asset.width ?? 720}
                height={asset.height ?? 480}
                draggable={false}
                className="max-h-full max-w-full object-contain transition-transform"
                style={{ transform: `scale(${zoom})` }}
              />
            </div>

            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                aria-label="Perkecil pratinjau"
                onClick={() =>
                  setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))
                }
                className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <ZoomOut size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="font-mono-tabular h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Perbesar pratinjau"
                onClick={() =>
                  setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))
                }
                className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <ZoomIn size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={checkerboard}
                onClick={() => setCheckerboard((c) => !c)}
                className={[
                  "inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-medium",
                  checkerboard
                    ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                ].join(" ")}
              >
                <Grid size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>Papan Catur</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
