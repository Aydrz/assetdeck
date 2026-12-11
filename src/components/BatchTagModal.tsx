import { useEffect, useRef, useState } from "react";
import { Layers, Plus, Tag, X } from "lucide-react";
import { useModalFocusTrap } from "../lib/modalFocus";
import type { CollectionSummary, TagSummary } from "../lib/types";

export interface BatchTagModalProps {
  mode: "tag" | "collection" | null;
  selectedCount: number;
  tags: TagSummary[];
  collections: CollectionSummary[];
  onClose: () => void;
  onAttachTag: (tagName: string) => void;
  onAddToCollection: (collectionId: number) => void;
}

export function BatchTagModal({
  mode,
  selectedCount,
  tags,
  collections,
  onClose,
  onAttachTag,
  onAddToCollection,
}: BatchTagModalProps) {
  const [tagDraft, setTagDraft] = useState("");
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(Boolean(mode), dialogRef);

  useEffect(() => {
    if (mode) setTagDraft("");
  }, [mode]);

  if (!mode) return null;

  const manualCollections = collections.filter((c) => !c.is_smart);

  function handleTagSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = tagDraft.trim();
    if (!clean) return;
    onAttachTag(clean);
    onClose();
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={mode === "tag" ? "Tambah tag massal" : "Masukkan ke koleksi"}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="w-full max-w-md overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex h-12 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4">
          <div className="flex items-center gap-2">
            {mode === "tag" ? (
              <Tag
                size={16}
                strokeWidth={1.5}
                className="text-[var(--accent-ink)]"
                aria-hidden="true"
              />
            ) : (
              <Layers
                size={16}
                strokeWidth={1.5}
                className="text-[var(--accent-ink)]"
                aria-hidden="true"
              />
            )}
            <h2 className="text-sm font-medium text-[var(--text-primary)]">
              {mode === "tag"
                ? `Tag Massal (${selectedCount} aset)`
                : `Tambah ke Koleksi (${selectedCount} aset)`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="p-4">
          {mode === "tag" ? (
            <form onSubmit={handleTagSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="batch-tag-input"
                  className="mb-2 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Nama Tag
                </label>
                <div className="flex gap-2">
                  <input
                    id="batch-tag-input"
                    type="text"
                    autoFocus
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    placeholder="Ketik nama tag"
                    className="h-9 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    disabled={!tagDraft.trim()}
                    className="inline-flex h-9 items-center gap-1 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-40"
                  >
                    <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>Terapkan</span>
                  </button>
                </div>
              </div>

              {tags.length > 0 && (
                <div>
                  <p className="mb-2 text-xs text-[var(--text-muted)]">
                    Pilih dari tag yang ada
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {tags.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onAttachTag(t.name);
                          onClose();
                        }}
                        className="h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                      >
                        #{t.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </form>
          ) : (
            <div className="space-y-2">
              {manualCollections.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Belum ada koleksi manual. Buat koleksi baru melalui bilah sisi.
                </p>
              ) : (
                manualCollections.map((col) => (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => {
                      onAddToCollection(col.id);
                      onClose();
                    }}
                    className="flex h-9 w-full items-center justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  >
                    <span className="font-medium">{col.name}</span>
                    <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                      {col.asset_count} aset
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
