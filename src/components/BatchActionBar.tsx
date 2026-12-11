import {
  Columns2,
  Copy,
  ExternalLink,
  Layers,
  Star,
  Tag,
  X,
} from "lucide-react";
import { startPointerDragGesture } from "../lib/dragGesture";
import { useI18n } from "../lib/i18n";

export interface BatchActionBarProps {
  selectedCount: number;
  canCompareLuts: boolean;
  onOpenLutCompare: () => void;
  onOpenTagModal: () => void;
  onOpenCollectionModal: () => void;
  onToggleFavorite: () => void;
  onCopyFiles: () => void;
  onStartDrag: () => void;
  onDragHint: () => void;
  onClearSelection: () => void;
}

export function BatchActionBar({
  selectedCount,
  canCompareLuts,
  onOpenLutCompare,
  onOpenTagModal,
  onOpenCollectionModal,
  onToggleFavorite,
  onCopyFiles,
  onStartDrag,
  onDragHint,
  onClearSelection,
}: BatchActionBarProps) {
  const { t } = useI18n();
  if (selectedCount < 2) return null;

  return (
    <div
      role="toolbar"
      aria-label={t.batchToolbarAria}
      className="ad-hud-frosted fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-2 whitespace-nowrap"
    >
      <span className="font-mono-tabular shrink-0 pr-2 pl-1.5 text-xs font-medium text-[var(--text-primary)]">
        {t.selectedCompact(selectedCount)}
      </span>

      <span
        className="h-4 w-px bg-[var(--border-hairline)]"
        aria-hidden="true"
      />

      {canCompareLuts && (
        <button
          type="button"
          onClick={onOpenLutCompare}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--accent-ink)] bg-[var(--accent-subtle)] px-3 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)]"
        >
          <Columns2 size={14} strokeWidth={1.5} aria-hidden="true" />
          <span>{t.compareWallBtn(selectedCount)}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onOpenTagModal}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Tag size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>{t.batchTagBtn}</span>
      </button>

      <button
        type="button"
        onClick={onOpenCollectionModal}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Layers size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>{t.collectionShort}</span>
      </button>

      <button
        type="button"
        onClick={onToggleFavorite}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Star size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>{t.favoriteBtn}</span>
      </button>

      <button
        type="button"
        onClick={onCopyFiles}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>{t.copyFilesBtn}</span>
      </button>

      <button
        type="button"
        draggable={false}
        onPointerDown={(e) =>
          startPointerDragGesture(e, onStartDrag, onDragHint)
        }
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onDragHint();
          }
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-[var(--accent-on-solid)] transition-colors hover:bg-[var(--accent-solid-hover)]"
      >
        <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>{t.dragOutBtn}</span>
      </button>

      <button
        type="button"
        onClick={onClearSelection}
        aria-label={t.clearSelectionAria}
        className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
      >
        <X size={15} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}
