import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  CopyCheck,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { formatBytes, formatCount, formatShortTimestamp } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { findDuplicates, trashDuplicateAssets } from "../lib/ipc";
import { useModalFocusTrap } from "../lib/modalFocus";
import type { DuplicateReport } from "../lib/types";

export interface DuplicatesModalProps {
  open: boolean;
  onClose: () => void;
  onTrashed: (message: string) => Promise<void>;
}

export function DuplicatesModal({
  open,
  onClose,
  onTrashed,
}: DuplicatesModalProps) {
  const { lang, t } = useI18n();
  const [report, setReport] = useState<DuplicateReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedToTrash, setSelectedToTrash] = useState<Set<number>>(
    new Set()
  );
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [trashing, setTrashing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(open, dialogRef);

  async function loadReport() {
    setLoading(true);
    setError(null);
    setConfirmOpen(false);
    try {
      const next = await findDuplicates();
      setReport(next);
      setSelectedToTrash(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      void loadReport();
    }
  }, [open]);

  const selectedBytes = useMemo(() => {
    if (!report) return 0;
    let total = 0;
    for (const group of report.groups) {
      for (const item of group.assets) {
        if (selectedToTrash.has(item.id)) {
          total += item.size_bytes;
        }
      }
    }
    return total;
  }, [report, selectedToTrash]);

  if (!open) return null;

  const totalDupPoolBytes = report
    ? report.groups.reduce(
        (acc, g) => acc + g.size_bytes * g.assets.length,
        0
      )
    : 0;
  const reclaimPct =
    totalDupPoolBytes > 0 && report
      ? Math.min(
          100,
          Math.max(
            6,
            Math.round(
              (report.total_reclaimable_bytes / totalDupPoolBytes) * 100
            )
          )
        )
      : 0;

  function handleAutoSelectDuplicates() {
    if (!report) return;
    const next = new Set<number>();
    for (const group of report.groups) {
      // Keep the highest-rated / favorite / earliest copy; select extra copies.
      const sorted = [...group.assets].sort((a, b) => {
        if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
        if (a.rating !== b.rating) return b.rating - a.rating;
        return a.created_at - b.created_at;
      });
      for (let i = 1; i < sorted.length; i++) {
        next.add(sorted[i].id);
      }
    }
    setSelectedToTrash(next);
    setConfirmOpen(false);
  }

  function toggleAssetSelection(groupAssetIds: number[], assetId: number) {
    setSelectedToTrash((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
        return next;
      }
      // Always keep at least one copy protected per hash group.
      const remainingKept = groupAssetIds.filter(
        (id) => id !== assetId && !next.has(id)
      );
      if (remainingKept.length === 0) {
        return prev;
      }
      next.add(assetId);
      return next;
    });
    setConfirmOpen(false);
  }

  async function handleConfirmTrash() {
    const ids = Array.from(selectedToTrash);
    if (ids.length === 0) return;
    setTrashing(true);
    setError(null);
    try {
      const res = await trashDuplicateAssets(ids);
      const msg = t.toasts.duplicatesTrashed(
        res.trashed_count,
        formatBytes(res.freed_bytes, lang)
      );
      await loadReport();
      await onTrashed(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTrashing(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.duplicatesDialogAria}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5">
          <div className="flex items-center gap-2.5">
            <CopyCheck
              size={16}
              strokeWidth={1.5}
              className="text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
            <h2 className="text-sm font-medium text-[var(--text-primary)]">
              {t.duplicatesTitle}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadReport()}
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
            >
              <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.rescanDuplicatesBtn}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.closeDialogAria}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="border-b border-[var(--status-err)] bg-[var(--bg-rail)] px-5 py-2.5 text-xs text-[var(--status-err)]"
          >
            {error}
          </div>
        )}

        {report && report.groups.length > 0 && (
          <div className="shrink-0 space-y-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t.reclaimableLabel}
                </p>
                <p className="font-mono-tabular text-base font-semibold text-[var(--text-primary)]">
                  {formatBytes(report.total_reclaimable_bytes, lang)}
                </p>
                <p className="font-mono-tabular mt-0.5 text-[11px] text-[var(--text-muted)]">
                  {t.duplicatesSummary(
                    formatCount(report.total_groups, lang),
                    formatCount(report.total_duplicate_files, lang),
                    formatCount(report.hashed_files, lang)
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAutoSelectDuplicates}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--accent-ink)] bg-[var(--accent-subtle)] px-3 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)]"
                >
                  <CheckSquare size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.autoSelectDuplicatesBtn}</span>
                </button>
                {selectedToTrash.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedToTrash(new Set());
                      setConfirmOpen(false);
                    }}
                    className="h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                  >
                    {t.clearSelectedBtn}
                  </button>
                )}
              </div>
            </div>

            <div
              className="ad-hatch-track"
              role="progressbar"
              aria-label={t.reclaimableLabel}
              aria-valuenow={reclaimPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="ad-hatch-fill"
                style={{ transform: `scaleX(${(reclaimPct / 100).toFixed(3)})` }}
              />
            </div>
          </div>
        )}

        <div className="min-h-[240px] flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {loading ? (
            <div className="flex h-full min-h-[220px] items-center justify-center p-8">
              <p className="text-xs text-[var(--text-muted)]">
                {t.scanningDuplicates}
              </p>
            </div>
          ) : !report || report.groups.length === 0 ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 p-8 text-center">
              <ShieldCheck
                size={24}
                strokeWidth={1.5}
                className="text-[var(--status-ok)]"
                aria-hidden="true"
              />
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                {t.duplicatesEmptyTitle}
              </h3>
              <p className="max-w-sm text-xs text-[var(--text-muted)]">
                {t.duplicatesEmptyBody}
              </p>
            </div>
          ) : (
            report.groups.map((group) => {
              const groupIds = group.assets.map((a) => a.id);
              const keptCount = groupIds.filter(
                (id) => !selectedToTrash.has(id)
              ).length;

              return (
                <div
                  key={group.content_hash}
                  data-testid={`dup-group-${group.content_hash}`}
                >
                  <div className="flex items-center justify-between bg-[var(--bg-rail)] px-5 py-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                        {formatBytes(group.size_bytes, lang)}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {t.groupCopiesLabel(group.assets.length)}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                        #{group.content_hash.slice(0, 12)}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-[11px] font-medium text-[var(--accent-ink)]">
                      +{formatBytes(group.reclaimable_bytes, lang)}
                    </span>
                  </div>

                  <div className="divide-y divide-[var(--border-subtle)]">
                    {group.assets.map((asset) => {
                      const checked = selectedToTrash.has(asset.id);
                      const isLastProtected = !checked && keptCount <= 1;
                      return (
                        <label
                          key={asset.id}
                          title={isLastProtected ? t.mustKeepOneHint : undefined}
                          className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs hover:bg-[var(--bg-rail)]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isLastProtected}
                              onChange={() =>
                                toggleAssetSelection(groupIds, asset.id)
                              }
                              className="h-4 w-4 shrink-0 rounded accent-[var(--accent-solid)]"
                            />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[var(--text-primary)]">
                                {asset.filename}
                              </p>
                              <p
                                className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]"
                                title={asset.path}
                              >
                                {asset.path}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-mono-tabular hidden text-[11px] text-[var(--text-muted)] sm:inline">
                              {formatShortTimestamp(asset.mtime_ms, lang)}
                            </span>
                            <span
                              className={[
                                "rounded-[4px] px-2 py-0.5 text-[11px] font-medium",
                                checked
                                  ? "bg-[var(--bg-elevated)] text-[var(--status-err)]"
                                  : "bg-[var(--accent-secondary-subtle)] text-[var(--accent-secondary)]",
                              ].join(" ")}
                            >
                              {checked ? t.trashBadge : t.keepBadge}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5 py-3">
          {confirmOpen && selectedToTrash.size > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                {t.trashConfirmPrompt(
                  selectedToTrash.size,
                  formatBytes(selectedBytes, lang)
                )}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={trashing}
                  onClick={() => setConfirmOpen(false)}
                  className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  {t.cancelBtn}
                </button>
                <button
                  type="button"
                  disabled={trashing}
                  onClick={() => void handleConfirmTrash()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--status-err)] px-4 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40"
                >
                  <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {trashing
                      ? t.movingToRecycleBin
                      : t.confirmRecycleBinBtn}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-muted)]">
                {t.mustKeepOneHint}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  {t.closeBtn}
                </button>
                <button
                  type="button"
                  disabled={selectedToTrash.size === 0 || trashing}
                  onClick={() => setConfirmOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-40"
                >
                  <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.sendToRecycleBinBtn(selectedToTrash.size)}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
