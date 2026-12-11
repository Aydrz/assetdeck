import { Copy, ExternalLink, Layers, Star, Tag, X } from "lucide-react";
import { startPointerDragGesture } from "../lib/dragGesture";

export interface BatchActionBarProps {
  selectedCount: number;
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
  onOpenTagModal,
  onOpenCollectionModal,
  onToggleFavorite,
  onCopyFiles,
  onStartDrag,
  onDragHint,
  onClearSelection,
}: BatchActionBarProps) {
  if (selectedCount < 2) return null;

  return (
    <div
      role="toolbar"
      aria-label="Aksi massal untuk aset terpilih"
      className="ad-hud-frosted fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-2"
    >
      <span className="font-mono-tabular pr-2 pl-1.5 text-xs font-medium text-[var(--text-primary)]">
        {selectedCount} terpilih
      </span>

      <span className="h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

      <button
        type="button"
        onClick={onOpenTagModal}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Tag size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>Tag Massal</span>
      </button>

      <button
        type="button"
        onClick={onOpenCollectionModal}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Layers size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>Koleksi</span>
      </button>

      <button
        type="button"
        onClick={onToggleFavorite}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Star size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>Favorit</span>
      </button>

      <button
        type="button"
        onClick={onCopyFiles}
        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
      >
        <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>Salin File</span>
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
        <span>Seret Keluar</span>
      </button>

      <button
        type="button"
        onClick={onClearSelection}
        aria-label="Batalkan seleksi massal"
        className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
      >
        <X size={15} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}
