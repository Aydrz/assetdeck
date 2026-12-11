import { useEffect, useRef, useState } from "react";
import { Filter, Layers, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useModalFocusTrap } from "../lib/modalFocus";
import type { SearchQuery } from "../lib/types";

export interface CollectionModalProps {
  open: boolean;
  currentQuery: SearchQuery;
  onClose: () => void;
  onCreate: (name: string, isSmart: boolean, queryJson: string | null) => void;
}

export function CollectionModal({
  open,
  currentQuery,
  onClose,
  onCreate,
}: CollectionModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [isSmart, setIsSmart] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(open, dialogRef);

  useEffect(() => {
    if (open) {
      setName("");
      setIsSmart(false);
    }
  }, [open]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    const cleanedQuery: SearchQuery = {
      ...currentQuery,
      collection_id: null,
      offset: 0,
    };
    onCreate(clean, isSmart, isSmart ? JSON.stringify(cleanedQuery) : null);
    onClose();
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.createCollectionDialogAria}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="w-full max-w-md overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex h-12 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">
            {t.createCollectionTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeCollectionAria}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          <div>
            <label
              htmlFor="collection-name-input"
              className="mb-2 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {t.collectionNameLabel}
            </label>
            <input
              id="collection-name-input"
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.collectionNamePlaceholder}
              className="h-9 w-full rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={!isSmart}
              onClick={() => setIsSmart(false)}
              className={[
                "flex flex-col items-start gap-1 rounded-[var(--radius-card)] border p-3 text-left transition-colors",
                !isSmart
                  ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-rail)]",
              ].join(" ")}
            >
              <Layers
                size={16}
                strokeWidth={1.5}
                className="text-[var(--accent-ink)]"
                aria-hidden="true"
              />
              <span className="text-xs font-medium text-[var(--text-primary)]">
                {t.manualCollectionTitle}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {t.manualCollectionDesc}
              </span>
            </button>

            <button
              type="button"
              aria-pressed={isSmart}
              onClick={() => setIsSmart(true)}
              className={[
                "flex flex-col items-start gap-1 rounded-[var(--radius-card)] border p-3 text-left transition-colors",
                isSmart
                  ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-rail)]",
              ].join(" ")}
            >
              <Filter
                size={16}
                strokeWidth={1.5}
                className="text-[var(--accent-secondary)]"
                aria-hidden="true"
              />
              <span className="text-xs font-medium text-[var(--text-primary)]">
                {t.smartCollectionTitle}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {t.smartCollectionDesc}
              </span>
            </button>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              {t.cancelBtn}
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="h-9 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-40"
            >
              {t.saveBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
