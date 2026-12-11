import { useEffect, useState } from "react";
import { Check, CloudOff, Copy, Star } from "lucide-react";
import { fontLoader } from "../../lib/fontLoader";
import { useI18n } from "../../lib/i18n";
import { resolveFileSrc } from "../../lib/ipc";
import type { CardCommonProps } from "./MediaCard";

export interface FontCardProps extends CardCommonProps {
  sampleText: string;
  sampleSize: number;
  onCopyFontFamily?: (family: string) => void;
}

export function FontCard({
  asset,
  selected,
  sampleText,
  sampleSize,
  onSelect,
  onOpenQuickLook,
  onToggleFavorite,
  onPointerDragStart,
  onCopyFontFamily,
}: FontCardProps) {
  const { t } = useI18n();
  const [loadedFamily, setLoadedFamily] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fileUrl = resolveFileSrc(asset);
  const displayFamily =
    asset.font_family ?? asset.filename.replace(/\.[^.]+$/, "");
  const displayStyle = asset.font_style ?? asset.ext.toUpperCase();
  const renderedSample = sampleText.trim() || t.fontSampleDefault;

  useEffect(() => {
    if (asset.is_missing) return;
    let active = true;
    void fontLoader.acquire(asset.id, fileUrl).then((familyName) => {
      if (active) {
        setLoadedFamily(familyName);
      }
    });
    return () => {
      active = false;
    };
  }, [asset.id, asset.is_missing, fileUrl]);

  async function handleCopyFamily(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(displayFamily);
      }
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
    onCopyFontFamily?.(displayFamily);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={0}
      data-asset-id={asset.id}
      data-asset-kind="font"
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
        <span className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
          {asset.ext.toUpperCase()}
        </span>
        <div className="flex items-center gap-1">
          {asset.is_missing && (
            <span className="inline-flex items-center gap-1 rounded-[4px] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--status-warn)]">
              <CloudOff size={12} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.offlineBadge}</span>
            </span>
          )}
          <button
            type="button"
            aria-label={t.copyFontAria(displayFamily)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => void handleCopyFamily(e)}
            className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {copied ? (
              <>
                <Check size={12} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.copiedShort}</span>
              </>
            ) : (
              <>
                <Copy size={12} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.copyShort}</span>
              </>
            )}
          </button>
          <button
            type="button"
            aria-label={
              asset.is_favorite
                ? t.removeFavoriteAria(displayFamily)
                : t.addFavoriteAria(displayFamily)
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

      <div className="my-2 flex min-h-[76px] flex-1 items-center overflow-hidden px-1 py-2">
        <p
          data-testid="font-sample-preview"
          className="line-clamp-2 w-full leading-tight text-[var(--text-primary)]"
          style={{
            fontFamily: loadedFamily
              ? `"${loadedFamily}", "${displayFamily}", var(--font-ui)`
              : `"${displayFamily}", var(--font-ui)`,
            fontSize: `${sampleSize}px`,
          }}
        >
          {renderedSample}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <span
          className="truncate text-xs font-medium text-[var(--text-primary)]"
          title={displayFamily}
        >
          {displayFamily}
        </span>
        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span className="truncate">{displayStyle}</span>
          <span className="font-mono-tabular shrink-0">{sampleSize}px</span>
        </div>
      </div>
    </div>
  );
}
