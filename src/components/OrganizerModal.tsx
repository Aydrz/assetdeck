import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  FolderKanban,
  FolderOpen,
  History,
  Play,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  formatBytes,
  formatCount,
  formatShortTimestamp,
} from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  executeLibraryOrganization,
  isTauriRuntime,
  listUndoBatches,
  pickFolderDialog,
  planLibraryOrganization,
  undoOrganizationBatch,
} from "../lib/ipc";
import { useModalFocusTrap } from "../lib/modalFocus";
import type {
  OrganizeMode,
  OrganizePlan,
  UndoBatchSummary,
  WatchedFolderSummary,
} from "../lib/types";

export interface OrganizerModalProps {
  open: boolean;
  folders: WatchedFolderSummary[];
  onClose: () => void;
  onCompleted: (summaryText: string) => Promise<void>;
}

function basename(fullPath: string): string {
  return fullPath.split(/[\\/]/).filter(Boolean).pop() ?? fullPath;
}

export function OrganizerModal({
  open,
  folders,
  onClose,
  onCompleted,
}: OrganizerModalProps) {
  const { lang, t } = useI18n();
  const [tab, setTab] = useState<"plan" | "undo">("plan");
  const [sourceDir, setSourceDir] = useState<string>("");
  const [targetRoot, setTargetRoot] = useState<string>("");
  const [mode, setMode] = useState<OrganizeMode>("copy");
  const [standardizeNames, setStandardizeNames] = useState<boolean>(true);
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [undoBatches, setUndoBatches] = useState<UndoBatchSummary[]>([]);
  const [planning, setPlanning] = useState<boolean>(false);
  const [executing, setExecuting] = useState<boolean>(false);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setError(null);
    if (!targetRoot && folders.length > 0) {
      setTargetRoot(folders[0].path);
    }
    if (!isTauriRuntime() && !sourceDir) {
      setSourceDir("D:\\Unduhan Mentah\\Pack_Campur_2026");
    }
    void listUndoBatches()
      .then(setUndoBatches)
      .catch(() => {});
  }, [open, folders, sourceDir, targetRoot]);

  if (!open) return null;

  async function handlePickSource() {
    if (!isTauriRuntime()) {
      setSourceDir("D:\\Unduhan Mentah\\Pack_Campur_2026");
      return;
    }
    const picked = await pickFolderDialog();
    if (picked) setSourceDir(picked);
  }

  async function handlePickTarget() {
    if (!isTauriRuntime()) {
      setTargetRoot(folders[0]?.path ?? "D:\\Aset Kreatif\\AssetDeck Library");
      return;
    }
    const picked = await pickFolderDialog();
    if (picked) setTargetRoot(picked);
  }

  async function handleRunDryRun() {
    if (!sourceDir.trim() || !targetRoot.trim()) return;
    setPlanning(true);
    setError(null);
    setNotice(null);
    try {
      const nextPlan = await planLibraryOrganization({
        source_dir: sourceDir.trim(),
        target_root: targetRoot.trim(),
        mode,
        standardize_names: standardizeNames,
      });
      setPlan(nextPlan);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPlanning(false);
    }
  }

  async function handleExecute() {
    if (!plan || plan.items.length === 0) return;
    setExecuting(true);
    setError(null);
    try {
      const res = await executeLibraryOrganization({
        source_dir: plan.source_dir,
        target_root: plan.target_root,
        mode: plan.mode,
        standardize_names: plan.standardize_names,
        items: plan.items,
      });
      const updatedBatches = await listUndoBatches();
      setUndoBatches(updatedBatches);
      const modeLabel =
        res.mode === "copy"
          ? lang === "en"
            ? "copied"
            : "salin"
          : lang === "en"
            ? "moved"
            : "pindah";
      const summary = t.toasts.organizeDone(res.succeeded, modeLabel);
      setNotice(summary);
      setPlan(null);
      await onCompleted(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExecuting(false);
    }
  }

  async function handleUndoBatch(batchId: string) {
    setUndoingId(batchId);
    setError(null);
    try {
      const res = await undoOrganizationBatch(batchId);
      const updatedBatches = await listUndoBatches();
      setUndoBatches(updatedBatches);
      const summary = t.toasts.undoDone(res.reverted_count);
      setNotice(summary);
      await onCompleted(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUndoingId(null);
    }
  }

  const classCounts = plan
    ? Array.from(
        plan.items.reduce((map, item) => {
          map.set(item.classification, (map.get(item.classification) ?? 0) + 1);
          return map;
        }, new Map<string, number>())
      )
    : [];

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.organizerDialogAria}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5">
          <div className="flex items-center gap-3">
            <FolderKanban
              size={16}
              strokeWidth={1.5}
              className="text-[var(--accent-ink)]"
              aria-hidden="true"
            />
            <h2 className="text-sm font-medium text-[var(--text-primary)]">
              {t.organizerTitle}
            </h2>
            <div
              role="tablist"
              className="ml-2 flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "plan"}
                onClick={() => setTab("plan")}
                className={[
                  "h-7 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
                  tab === "plan"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                {t.organizerTabPlan}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "undo"}
                onClick={() => {
                  setTab("undo");
                  void listUndoBatches().then(setUndoBatches).catch(() => {});
                }}
                className={[
                  "inline-flex h-7 items-center gap-1.5 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
                  tab === "undo"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                <History size={12} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.organizerTabUndo}</span>
                {undoBatches.length > 0 && (
                  <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    ({undoBatches.length})
                  </span>
                )}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeDialogAria}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {(notice || error) && (
          <div
            role={error ? "alert" : "status"}
            className={[
              "border-b px-5 py-2.5 text-xs",
              error
                ? "border-[var(--status-err)] bg-[var(--bg-rail)] text-[var(--status-err)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-rail)] text-[var(--text-primary)]",
            ].join(" ")}
          >
            {error ?? notice}
          </div>
        )}

        {tab === "plan" ? (
          <>
            <div className="shrink-0 space-y-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="org-source-dir"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    {t.sourceFolderLabel}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="org-source-dir"
                      type="text"
                      value={sourceDir}
                      onChange={(e) => setSourceDir(e.target.value)}
                      placeholder={t.sourceFolderPlaceholder}
                      className="font-mono-tabular h-9 min-w-0 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickSource()}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                    >
                      <FolderOpen size={13} strokeWidth={1.5} aria-hidden="true" />
                      <span>{t.pickFolderBtn}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="org-target-root"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    {t.targetRootLabel}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="org-target-root"
                      type="text"
                      value={targetRoot}
                      onChange={(e) => setTargetRoot(e.target.value)}
                      placeholder={t.targetRootPlaceholder}
                      className="font-mono-tabular h-9 min-w-0 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickTarget()}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                    >
                      <FolderOpen size={13} strokeWidth={1.5} aria-hidden="true" />
                      <span>{t.pickFolderBtn}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-[var(--text-secondary)]">
                      {t.modeLabel}
                    </span>
                    <div
                      role="group"
                      aria-label={t.modeLabel}
                      className="flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5"
                    >
                      {(
                        [
                          ["copy", t.modeCopySafe],
                          ["move", t.modeMove],
                        ] as Array<[OrganizeMode, string]>
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={mode === m}
                          onClick={() => setMode(m)}
                          className={[
                            "h-7 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
                            mode === m
                              ? "bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                          ].join(" ")}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={standardizeNames}
                      onChange={(e) => setStandardizeNames(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent-solid)]"
                    />
                    <span>{t.standardizeNamesLabel}</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={planning || !sourceDir.trim() || !targetRoot.trim()}
                  onClick={() => void handleRunDryRun()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--accent-ink)] bg-[var(--accent-subtle)] px-3.5 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                >
                  <Search size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {planning ? t.scanningPlanBtn : t.previewDryRunBtn}
                  </span>
                </button>
              </div>

              <p className="text-[11px] text-[var(--text-muted)]">
                {mode === "move" ? t.modeMoveNote : t.standardizeNamesHint}
              </p>
            </div>

            <div className="min-h-[260px] flex-1 overflow-y-auto">
              {!plan ? (
                <div className="flex h-full min-h-[240px] items-center justify-center p-8 text-center">
                  <p className="max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
                    {t.planEmptyTitle}
                  </p>
                </div>
              ) : (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-rail)] px-5 py-2.5 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                        {t.planSummaryFiles(
                          formatCount(plan.total_files, lang),
                          formatBytes(plan.total_bytes, lang)
                        )}
                      </span>
                      {plan.skipped_unsupported > 0 && (
                        <span className="font-mono-tabular text-[var(--text-muted)]">
                          {t.planSkippedCount(
                            formatCount(plan.skipped_unsupported, lang)
                          )}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {classCounts.map(([cls, count]) => (
                        <span
                          key={cls}
                          className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                        >
                          {cls} {count}
                        </span>
                      ))}
                    </div>
                  </div>

                  <table
                    data-testid="organizer-dryrun-table"
                    className="w-full border-collapse text-left text-xs"
                  >
                    <thead className="sticky top-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-2.5">{t.planColSource}</th>
                        <th className="px-3 py-2.5">{t.planColClass}</th>
                        <th className="px-5 py-2.5">{t.planColTarget}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {plan.items.map((item) => (
                        <tr
                          key={`${item.source_path}-${item.target_path}`}
                          className="hover:bg-[var(--bg-rail)]"
                        >
                          <td className="px-5 py-2.5 align-top">
                            <p
                              className="font-mono-tabular max-w-[240px] truncate text-[var(--text-secondary)]"
                              title={item.source_path}
                            >
                              {basename(item.source_path)}
                            </p>
                            <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              {formatBytes(item.size_bytes, lang)}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <span className="font-mono-tabular inline-block rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]">
                              {item.classification}
                            </span>
                          </td>
                          <td className="px-5 py-2.5 align-top">
                            <div className="flex items-center gap-1.5">
                              <ArrowRight
                                size={12}
                                strokeWidth={1.5}
                                className="shrink-0 text-[var(--accent-ink)]"
                                aria-hidden="true"
                              />
                              <span className="font-mono-tabular text-[var(--accent-ink)]">
                                {item.target_subfolder}/
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 pl-4">
                              <span
                                className="font-mono-tabular truncate font-medium text-[var(--text-primary)]"
                                title={item.target_path}
                              >
                                {item.new_filename}
                              </span>
                              {item.collision_renamed && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-warn)]">
                                  {t.collisionRenamedBadge}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5 py-3">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {t.closeBtn}
              </button>
              <button
                type="button"
                disabled={!plan || plan.items.length === 0 || executing}
                onClick={() => void handleExecute()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-40"
              >
                <Play size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  {executing
                    ? t.executingBtn
                    : plan?.mode === "move"
                      ? t.executeMoveBtn(
                          formatCount(plan?.total_files ?? 0, lang)
                        )
                      : t.executeCopyBtn(
                          formatCount(plan?.total_files ?? 0, lang)
                        )}
                </span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="min-h-[280px] flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {undoBatches.length === 0 ? (
                <div className="flex h-full min-h-[240px] items-center justify-center p-8">
                  <p className="text-xs text-[var(--text-muted)]">
                    {t.undoEmptyText}
                  </p>
                </div>
              ) : (
                undoBatches.map((batch) => (
                  <div
                    key={batch.batch_id}
                    data-testid={`undo-batch-${batch.batch_id}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]">
                          {batch.mode === "copy" ? t.modeCopySafe : t.modeMove}
                        </span>
                        <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                          {t.assetsSuffix(formatCount(batch.item_count, lang))}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                          {formatShortTimestamp(batch.created_at, lang)}
                        </span>
                      </div>
                      <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                        {batch.source_dir} -&gt; {batch.target_root}
                      </p>
                    </div>

                    {batch.reverted ? (
                      <span className="rounded-[4px] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)]">
                        {t.undoRevertedBadge}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={undoingId === batch.batch_id}
                        onClick={() => void handleUndoBatch(batch.batch_id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
                      >
                        <RotateCcw
                          size={13}
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        <span>
                          {undoingId === batch.batch_id
                            ? t.undoingBtn
                            : t.undoBatchBtn}
                        </span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end border-t border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5 py-3">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {t.closeBtn}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
