import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUp,
  ChevronRight,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  LayoutGrid,
  Music,
  RotateCcw,
  SlidersHorizontal,
  Type,
} from "lucide-react";
import { fontLoader } from "../lib/fontLoader";
import {
  formatBytes,
  formatCount,
  hasTransparencyBg,
  kindLabel,
} from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  isTauriRuntime,
  previewLutImageUrl,
  resolveFileSrc,
  resolveThumbSrc,
} from "../lib/ipc";
import type {
  Asset,
  FolderListing,
  FolderPreviewNode,
  LutSamplePreset,
} from "../lib/types";

const FALLBACK_MINI_BARS = [
  32, 48, 68, 92, 54, 78, 100, 64, 42, 74, 88, 56, 38, 62, 44, 28,
];

function sampleMiniBars(peaks: number[] | null): number[] {
  if (!peaks || peaks.length === 0) return FALLBACK_MINI_BARS;
  const count = 18;
  const step = Math.max(1, Math.floor(peaks.length / count));
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.min(peaks.length - 1, i * step);
    const val = Math.max(16, Math.round((peaks[idx] / 255) * 100));
    out.push(val);
  }
  return out;
}

interface FolderTileProps {
  asset: Asset;
  lutSamplePreset: LutSamplePreset;
  lutSampleVersion: number;
  spanTwoRows?: boolean;
}

function FolderTile({
  asset,
  lutSamplePreset,
  lutSampleVersion,
  spanTwoRows = false,
}: FolderTileProps) {
  const isLutOrPreset = asset.kind === "lut" || asset.kind === "preset";
  const baseThumb = resolveThumbSrc(asset);
  const [gradedUrl, setGradedUrl] = useState<string | null>(null);
  const [loadedFont, setLoadedFont] = useState<string | null>(null);

  useEffect(() => {
    if (isTauriRuntime() || !isLutOrPreset || asset.index_status === "error") {
      setGradedUrl(null);
      return;
    }
    let cancelled = false;
    void previewLutImageUrl(
      asset.id,
      null,
      1,
      lutSamplePreset,
      asset.lut_space ?? "rec709"
    ).then((res) => {
      if (!cancelled) {
        setGradedUrl(res.url);
      } else {
        res.revoke();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    asset.id,
    asset.index_status,
    asset.lut_space,
    isLutOrPreset,
    lutSamplePreset,
    lutSampleVersion,
  ]);

  useEffect(() => {
    if (asset.kind !== "font" || asset.is_missing) return;
    let active = true;
    const url = resolveFileSrc(asset);
    void fontLoader.acquire(asset.id, url).then((fam) => {
      if (active) setLoadedFont(fam);
    });
    return () => {
      active = false;
    };
  }, [asset]);

  const thumbSrc =
    isLutOrPreset && !isTauriRuntime()
      ? gradedUrl ?? baseThumb
      : baseThumb;
  const transparent = hasTransparencyBg(asset.ext, asset.kind);
  const tileClasses = [
    "relative flex h-full w-full items-center justify-center overflow-hidden bg-[var(--bg-canvas)]",
    transparent ? "ad-checkerboard" : "",
    spanTwoRows ? "row-span-2" : "",
  ].join(" ");

  if (thumbSrc) {
    return (
      <div className={tileClasses}>
        <img
          src={thumbSrc}
          alt={asset.filename}
          width={240}
          height={150}
          loading="lazy"
          draggable={false}
          className={
            asset.kind === "vector"
              ? "h-full w-full object-contain p-2"
              : "h-full w-full object-cover"
          }
        />
        {isLutOrPreset && (
          <span
            className="font-mono-tabular pointer-events-none absolute bottom-1 left-1 rounded-[3px] px-1 py-0.5 text-[10px] font-medium"
            style={{
              backgroundColor: "var(--media-scrim)",
              color:
                asset.kind === "preset"
                  ? "var(--media-scrim-ink)"
                  : asset.lut_space === "log"
                    ? "var(--media-scrim-warn)"
                    : "var(--media-scrim-accent)",
            }}
          >
            {asset.kind === "preset"
              ? "XMP"
              : asset.lut_space === "log"
                ? "LOG"
                : "709"}
          </span>
        )}
      </div>
    );
  }

  if (asset.kind === "audio") {
    const bars = sampleMiniBars(asset.waveform_peaks);
    return (
      <div className={`${tileClasses} flex-col justify-between p-2`}>
        <div className="flex w-full items-center justify-between">
          <Music
            size={12}
            strokeWidth={1.5}
            className="text-[var(--accent-ink)]"
            aria-hidden="true"
          />
          <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
            {asset.ext.toUpperCase()}
          </span>
        </div>
        <svg
          viewBox="0 0 100 40"
          width="100%"
          height="28"
          aria-hidden="true"
          preserveAspectRatio="none"
        >
          {bars.map((pct, idx) => {
            const h = Math.max(4, Math.round((pct / 100) * 34));
            const x = idx * (100 / bars.length) + 1;
            const y = Math.round((40 - h) / 2);
            return (
              <rect
                key={idx}
                x={x}
                y={y}
                width={3.4}
                height={h}
                rx={1.5}
                fill={
                  idx < 7
                    ? "var(--accent-ink)"
                    : "var(--accent-passive-track)"
                }
              />
            );
          })}
        </svg>
        <span className="w-full truncate text-[10px] text-[var(--text-muted)]">
          {asset.filename}
        </span>
      </div>
    );
  }

  if (asset.kind === "font") {
    const fam = asset.font_family ?? asset.filename.replace(/\.[^.]+$/, "");
    return (
      <div className={`${tileClasses} flex-col justify-between p-2`}>
        <div className="flex w-full items-center justify-between">
          <Type
            size={12}
            strokeWidth={1.5}
            className="text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
            {asset.ext.toUpperCase()}
          </span>
        </div>
        <span
          className="text-xl leading-none text-[var(--text-primary)]"
          style={{
            fontFamily: loadedFont
              ? `"${loadedFont}", "${fam}", var(--font-ui)`
              : `"${fam}", var(--font-ui)`,
          }}
        >
          Aa
        </span>
        <span className="w-full truncate text-[10px] text-[var(--text-muted)]">
          {fam}
        </span>
      </div>
    );
  }

  return (
    <div className={`${tileClasses} flex-col gap-1 p-2 text-center`}>
      {asset.kind === "video" ? (
        <Film
          size={15}
          strokeWidth={1.5}
          className="text-[var(--text-muted)]"
          aria-hidden="true"
        />
      ) : isLutOrPreset ? (
        <SlidersHorizontal
          size={15}
          strokeWidth={1.5}
          className="text-[var(--accent-ink)]"
          aria-hidden="true"
        />
      ) : (
        <ImageIcon
          size={15}
          strokeWidth={1.5}
          className="text-[var(--text-muted)]"
          aria-hidden="true"
        />
      )}
      <span className="font-mono-tabular text-[10px] font-medium text-[var(--text-secondary)]">
        {isLutOrPreset
          ? asset.kind === "preset"
            ? "XMP"
            : asset.lut_space === "log"
              ? "LUT LOG"
              : "REC.709"
          : asset.ext.toUpperCase()}
      </span>
      <span className="line-clamp-1 w-full text-[10px] text-[var(--text-muted)]">
        {asset.filename}
      </span>
    </div>
  );
}

interface FolderPreviewCardProps {
  node: FolderPreviewNode;
  lutSamplePreset: LutSamplePreset;
  lutSampleVersion: number;
  onOpenFolder: (relPrefix: string) => void;
  onOpenInGrid: (relPrefix: string) => void;
  onRevealExplorer: (absPath: string) => void;
}

function FolderPreviewCard({
  node,
  lutSamplePreset,
  lutSampleVersion,
  onOpenFolder,
  onOpenInGrid,
  onRevealExplorer,
}: FolderPreviewCardProps) {
  const { lang, t } = useI18n();
  const previews = node.preview_assets.slice(0, 4);
  const topKinds = Object.entries(node.kind_counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([kind]) => kindLabel(kind as Asset["kind"], lang));

  const badgeText =
    node.subfolder_count > 0
      ? t.folderSubfoldersBadge(node.subfolder_count)
      : t.folderFilesBadge(node.asset_count);

  const extraAssetsCount = Math.max(0, node.asset_count - previews.length);

  return (
    <article
      data-testid={`folder-card-${node.rel_path_prefix}`}
      className="group relative flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--text-muted)]"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-rail)] px-2.5">
        <span className="font-mono-tabular inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
          <Folder
            size={12}
            strokeWidth={1.5}
            className="shrink-0 text-[var(--accent-ink)]"
            aria-hidden="true"
          />
          <span className="truncate">{badgeText}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1 opacity-75 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {node.asset_count > 0 && (
            <button
              type="button"
              onClick={() => onOpenInGrid(node.rel_path_prefix)}
              aria-label={t.viewFolderGridAria(node.name)}
              title={t.viewFolderGridAria(node.name)}
              className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <LayoutGrid size={12} strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
          {node.abs_path && (
            <button
              type="button"
              onClick={() => {
                if (node.abs_path) {
                  onRevealExplorer(node.abs_path);
                }
              }}
              aria-label={t.revealFolderAria(node.name)}
              title={t.revealFolderAria(node.name)}
              className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen size={12} strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onOpenFolder(node.rel_path_prefix)}
        aria-label={t.openFolderPreviewAria(node.name)}
        className="flex flex-1 flex-col text-left focus-visible:outline-2"
      >
        <div
          className="relative w-full overflow-hidden bg-[var(--bg-rail)]"
          style={{ aspectRatio: "16 / 10" }}
        >
          {previews.length === 0 ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
              <Folder size={22} strokeWidth={1.5} aria-hidden="true" />
              <span className="text-[11px]">{t.emptyFolderTile}</span>
            </div>
          ) : previews.length === 1 ? (
            <div className="grid h-full w-full grid-cols-1">
              <FolderTile
                asset={previews[0]}
                lutSamplePreset={lutSamplePreset}
                lutSampleVersion={lutSampleVersion}
              />
            </div>
          ) : previews.length === 2 ? (
            <div className="grid h-full w-full grid-cols-2 gap-[1px] bg-[var(--border-hairline)]">
              {previews.map((item) => (
                <FolderTile
                  key={item.id}
                  asset={item}
                  lutSamplePreset={lutSamplePreset}
                  lutSampleVersion={lutSampleVersion}
                />
              ))}
            </div>
          ) : (
            <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-[1px] bg-[var(--border-hairline)]">
              {previews.map((item, idx) => (
                <FolderTile
                  key={item.id}
                  asset={item}
                  lutSamplePreset={lutSamplePreset}
                  lutSampleVersion={lutSampleVersion}
                  spanTwoRows={previews.length === 3 && idx === 0}
                />
              ))}
            </div>
          )}

          {previews.length >= 4 && extraAssetsCount > 0 && (
            <span
              className="font-mono-tabular pointer-events-none absolute right-2 bottom-2 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: "var(--media-scrim)",
                color: "var(--media-scrim-ink)",
              }}
            >
              {t.folderMoreCount(extraAssetsCount)}
            </span>
          )}
        </div>

        <div className="flex w-full flex-col gap-1 border-t border-[var(--border-subtle)] px-3 py-2.5">
          <span
            className="truncate text-xs font-medium text-[var(--text-primary)]"
            title={node.rel_path_prefix}
          >
            {node.name}
          </span>
          <div className="font-mono-tabular flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="truncate">
              {t.folderAssetsCount(formatCount(node.asset_count, lang))}
              {node.total_bytes > 0
                ? ` · ${formatBytes(node.total_bytes, lang)}`
                : ""}
            </span>
            {topKinds.length > 0 && (
              <span className="shrink-0 truncate text-[var(--text-secondary)]">
                {topKinds.join(" · ")}
              </span>
            )}
          </div>
        </div>
      </button>
    </article>
  );
}

export interface FolderPreviewViewProps {
  listing: FolderListing | null;
  loading: boolean;
  errorMsg: string | null;
  hasFolders: boolean;
  hasDirectAssets: boolean;
  cardSize: number;
  lutSamplePreset: LutSamplePreset;
  lutSampleVersion: number;
  onNavigateFolder: (relPrefix: string) => void;
  onOpenInGrid: (relPrefix: string | null) => void;
  onRevealExplorer: (absPath: string) => void;
  onRetry: () => void;
  onAddFolder: () => void;
  onResetFilters: () => void;
}

export function FolderPreviewView({
  listing,
  loading,
  errorMsg,
  hasFolders,
  hasDirectAssets,
  cardSize,
  lutSamplePreset,
  lutSampleVersion,
  onNavigateFolder,
  onOpenInGrid,
  onRevealExplorer,
  onRetry,
  onAddFolder,
  onResetFilters,
}: FolderPreviewViewProps) {
  const { lang, t } = useI18n();
  const currentPrefix = listing?.parent_prefix ?? "";
  const segments = currentPrefix
    ? currentPrefix.split("/").filter(Boolean)
    : [];
  const parentPrefix =
    segments.length > 1 ? segments.slice(0, -1).join("/") : "";
  const children = listing?.children ?? [];

  const minCardWidth = Math.max(220, Math.min(300, cardSize));

  return (
    <section
      aria-label={t.viewModeFolders}
      data-testid="folder-preview-section"
      className={[
        "flex flex-col",
        children.length > 0 && hasDirectAssets
          ? "max-h-[54%] shrink-0 overflow-hidden border-b border-[var(--border-hairline)]"
          : children.length > 0 || !hasDirectAssets
            ? "min-h-0 flex-1 overflow-hidden"
            : "shrink-0 border-b border-[var(--border-hairline)]",
      ].join(" ")}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            disabled={!currentPrefix}
            onClick={() => onNavigateFolder(parentPrefix)}
            aria-label={t.upOneFolderAria}
            title={t.upOneFolderAria}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <ArrowUp size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>

          <nav
            aria-label={t.folderBreadcrumbAria}
            className="flex min-w-0 items-center gap-1 text-xs"
          >
            <button
              type="button"
              onClick={() => onNavigateFolder("")}
              aria-current={!currentPrefix ? "page" : undefined}
              className={[
                "shrink-0 rounded-[var(--radius-control)] px-2 py-1 transition-colors",
                !currentPrefix
                  ? "bg-[var(--bg-surface)] font-medium text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
              ].join(" ")}
            >
              {t.allFoldersCrumb}
            </button>

            {segments.map((seg, idx) => {
              const segPrefix = segments.slice(0, idx + 1).join("/");
              const isCurrent = idx === segments.length - 1;
              return (
                <span key={segPrefix} className="flex shrink-0 items-center gap-1">
                  <ChevronRight
                    size={13}
                    strokeWidth={1.5}
                    className="text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    onClick={() => onNavigateFolder(segPrefix)}
                    aria-current={isCurrent ? "page" : undefined}
                    className={[
                      "max-w-[200px] truncate rounded-[var(--radius-control)] px-2 py-1 transition-colors",
                      isCurrent
                        ? "bg-[var(--bg-surface)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                    ].join(" ")}
                    title={segPrefix}
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {listing && (
            <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
              {children.length > 0
                ? `${formatCount(children.length, lang)} folder · `
                : ""}
              {t.activeAssetsCount(
                formatCount(listing.total_asset_count, lang)
              )}
            </span>
          )}
          <button
            type="button"
            onClick={() => onOpenInGrid(currentPrefix || null)}
            className="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
          >
            <LayoutGrid size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>{t.viewAllInGrid}</span>
          </button>
          {listing?.current_abs_path && (
            <button
              type="button"
              onClick={() => {
                if (listing.current_abs_path) {
                  onRevealExplorer(listing.current_abs_path);
                }
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.folderExplorerBtn}</span>
            </button>
          )}
        </div>
      </div>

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

      {loading && !listing ? (
        <div
          aria-busy="true"
          className="flex flex-1 flex-col overflow-y-auto p-4"
        >
          <p className="mb-3 text-xs text-[var(--text-muted)]">
            {t.loadingFoldersLabel}
          </p>
          <div
            className="grid gap-4"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${minCardWidth}px, 1fr))`,
            }}
          >
            {Array.from({ length: 4 }, (_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
              >
                <div
                  className="w-full bg-[var(--bg-rail)]"
                  style={{ aspectRatio: "16 / 10" }}
                />
                <div className="space-y-2 p-3">
                  <div className="h-3 w-2/3 rounded bg-[var(--bg-elevated)]" />
                  <div className="h-3 w-1/2 rounded bg-[var(--bg-elevated)]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : children.length > 0 ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div
            className="grid gap-4"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${minCardWidth}px, 1fr))`,
            }}
          >
            {children.map((node) => (
              <FolderPreviewCard
                key={node.rel_path_prefix}
                node={node}
                lutSamplePreset={lutSamplePreset}
                lutSampleVersion={lutSampleVersion}
                onOpenFolder={onNavigateFolder}
                onOpenInGrid={(rel) => onOpenInGrid(rel)}
                onRevealExplorer={onRevealExplorer}
              />
            ))}
          </div>
          {hasDirectAssets && listing && (
            <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-muted)]">
              <span>
                {t.directFilesHeading(
                  formatCount(listing.direct_asset_count, lang)
                )}
              </span>
            </div>
          )}
        </div>
      ) : !hasDirectAssets ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-md rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center">
            <div className="flex items-center justify-center gap-2">
              <Folder
                size={18}
                strokeWidth={1.5}
                className="shrink-0 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <h2 className="text-sm font-medium text-[var(--text-primary)]">
                {t.folderEmptyTitle}
              </h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              {t.folderEmptyBody}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {currentPrefix ? (
                <button
                  type="button"
                  onClick={() => onNavigateFolder(parentPrefix)}
                  className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <ArrowUp size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.backToParentBtn}</span>
                </button>
              ) : !hasFolders ? (
                <button
                  type="button"
                  onClick={onAddFolder}
                  className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)]"
                >
                  <FolderPlus size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.addFolderBtn}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.resetFilters}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
