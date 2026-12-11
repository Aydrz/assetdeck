import { useEffect, useRef, useState } from "react";
import {
  FolderOpen,
  FolderPlus,
  FolderTree,
  HardDrive,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { formatBytes, formatCount } from "../lib/format";
import { useI18n } from "../lib/i18n";
import {
  isTauriRuntime,
  pickFileDialog,
  pickFolderDialog,
  resolveLutSampleSrc,
} from "../lib/ipc";
import { useModalFocusTrap } from "../lib/modalFocus";
import type {
  AppLanguage,
  AppSettings,
  CacheStats,
  FfmpegStatus,
  LutSamplePreset,
  PurgeResult,
  ThemeMode,
  WatchedFolderSummary,
} from "../lib/types";

export interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  ffmpegStatus: FfmpegStatus;
  folders: WatchedFolderSummary[];
  cacheStats: CacheStats;
  lutSampleVersion: number;
  busy: boolean;
  onClose: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onRecheckFfmpeg: (ffmpegDirOrExe?: string | null) => Promise<void>;
  onAddFolder: () => void;
  onRescanFolder: (folderId?: number) => void;
  onRemoveFolder: (folderId: number) => void;
  onPurgeCache: () => Promise<PurgeResult>;
  onOpenOnboarding: () => void;
}

export function SettingsModal({
  open,
  settings,
  ffmpegStatus,
  folders,
  cacheStats,
  lutSampleVersion,
  busy,
  onClose,
  onSaveSettings,
  onRecheckFfmpeg,
  onAddFolder,
  onRescanFolder,
  onRemoveFolder,
  onPurgeCache,
  onOpenOnboarding,
}: SettingsModalProps) {
  const { lang, t } = useI18n();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);
  const [recheckingFfmpeg, setRecheckingFfmpeg] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(open, dialogRef);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setStatusNotice(null);
    }
  }, [open, settings]);

  if (!open) return null;

  const limitBytes = Math.max(1, draft.cache_limit_mb) * 1024 * 1024;
  const cachePct = Math.min(
    100,
    Math.max(
      cacheStats.total_bytes > 0 ? 4 : 0,
      Math.round((cacheStats.total_bytes / limitBytes) * 100)
    )
  );

  async function handlePickFfmpegBinFolder() {
    const picked = isTauriRuntime()
      ? await pickFolderDialog()
      : "C:\\ffmpeg\\bin";
    if (picked) {
      setDraft((prev) => ({ ...prev, ffmpeg_path: picked }));
      setRecheckingFfmpeg(true);
      try {
        await onRecheckFfmpeg(picked);
      } finally {
        setRecheckingFfmpeg(false);
      }
    }
  }

  async function handlePickFfmpegExe() {
    const picked = await pickFileDialog(t.ffmpegSectionTitle, ["exe"]);
    if (picked) {
      setDraft((prev) => ({ ...prev, ffmpeg_path: picked }));
    }
  }

  async function handleRecheckClick() {
    setRecheckingFfmpeg(true);
    try {
      await onRecheckFfmpeg(draft.ffmpeg_path);
    } finally {
      setRecheckingFfmpeg(false);
    }
  }

  async function handlePickSample(space: "rec709" | "log") {
    const title =
      space === "log" ? t.logSampleLabel : t.rec709SampleLabel;
    const picked = await pickFileDialog(title, ["png", "jpg", "jpeg", "webp"]);
    if (picked) {
      setDraft((prev) => ({
        ...prev,
        lut_sample_preset: "custom",
        lut_sample_rec709_path:
          space === "rec709" ? picked : prev.lut_sample_rec709_path,
        lut_sample_path: space === "rec709" ? picked : prev.lut_sample_path,
        lut_sample_log_path:
          space === "log" ? picked : prev.lut_sample_log_path,
      }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusNotice(null);
    try {
      await onSaveSettings(draft);
      setStatusNotice(t.settingsSavedNotice);
    } finally {
      setSaving(false);
    }
  }

  async function handlePurge() {
    setPurging(true);
    setStatusNotice(null);
    try {
      const res = await onPurgeCache();
      setStatusNotice(
        res.removed_files > 0
          ? t.cachePurgedNotice(
              res.removed_files,
              formatBytes(res.freed_bytes, lang)
            )
          : t.cacheCleanNotice
      );
    } finally {
      setPurging(false);
    }
  }

  const rec709Preview = resolveLutSampleSrc(
    lutSampleVersion,
    "rec709",
    draft.lut_sample_preset
  );
  const logPreview = resolveLutSampleSrc(
    lutSampleVersion,
    "log",
    draft.lut_sample_preset
  );

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.settingsDialogAria}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">
            {t.settingsTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeSettingsAria}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 space-y-6 overflow-y-auto p-5"
        >
          {statusNotice && (
            <div
              role="status"
              className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {statusNotice}
            </div>
          )}

          <section className="space-y-3">
            <h3 className="text-xs font-medium text-[var(--text-primary)]">
              {t.uiPrefsHeading}
            </h3>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t.themeLabel}
                  </span>
                  {(
                    [
                      ["dark", t.themeDark],
                      ["light", t.themeLight],
                    ] as Array<[ThemeMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={draft.theme === mode}
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, theme: mode }))
                      }
                      className={[
                        "h-8 rounded-[var(--radius-control)] border px-3 text-xs font-medium transition-colors",
                        draft.theme === mode
                          ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-rail)] text-[var(--text-secondary)]",
                      ].join(" ")}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t.languageLabel}
                  </span>
                  {(
                    [
                      ["id", "ID"],
                      ["en", "EN"],
                    ] as Array<[AppLanguage, string]>
                  ).map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={draft.language === code}
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, language: code }))
                      }
                      className={[
                        "font-mono-tabular h-8 rounded-[var(--radius-control)] border px-3 text-xs font-medium transition-colors",
                        draft.language === code
                          ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-rail)] text-[var(--text-secondary)]",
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
                  checked={draft.hover_audio}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      hover_audio: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded accent-[var(--accent-solid)]"
                />
                <span>{t.hoverAudioCheckbox}</span>
              </label>
            </div>
          </section>

          <section className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[var(--text-primary)]">
                {t.lutSamplesHeading}
              </h3>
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
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={draft.lut_sample_preset === preset}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        lut_sample_preset: preset,
                      }))
                    }
                    className={[
                      "h-7 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
                      draft.lut_sample_preset === preset
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                    ].join(" ")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)]">
                <div className="relative" style={{ aspectRatio: "16 / 10" }}>
                  <img
                    src={rec709Preview}
                    alt={t.rec709SampleLabel}
                    width={280}
                    height={175}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className="font-mono-tabular absolute top-2 left-2 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--media-scrim)",
                      color: "var(--media-scrim-accent)",
                    }}
                  >
                    REC.709
                  </span>
                </div>
              </div>
              <div className="overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)]">
                <div className="relative" style={{ aspectRatio: "16 / 10" }}>
                  <img
                    src={logPreview}
                    alt={t.logSampleLabel}
                    width={280}
                    height={175}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className="font-mono-tabular absolute top-2 left-2 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--media-scrim)",
                      color: "var(--media-scrim-warn)",
                    }}
                  >
                    LOG
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="settings-lut-sample-rec709"
                  className="mb-1 block text-xs text-[var(--text-secondary)]"
                >
                  {t.rec709SampleLabel}
                </label>
                <div className="flex gap-2">
                  <input
                    id="settings-lut-sample-rec709"
                    type="text"
                    value={draft.lut_sample_rec709_path ?? ""}
                    onChange={(e) => {
                      const val = e.target.value.trim() || null;
                      setDraft((prev) => ({
                        ...prev,
                        lut_sample_rec709_path: val,
                        lut_sample_path: val,
                        lut_sample_preset: val ? "custom" : prev.lut_sample_preset,
                      }));
                    }}
                    placeholder={t.samplePlaceholder}
                    className="font-mono-tabular h-9 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickSample("rec709")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  >
                    <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>{t.pickPhotoBtn}</span>
                  </button>
                  {draft.lut_sample_rec709_path && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          lut_sample_rec709_path: null,
                          lut_sample_path: null,
                        }))
                      }
                      className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                    >
                      {t.resetDefault}
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-lut-sample-log"
                  className="mb-1 block text-xs text-[var(--text-secondary)]"
                >
                  {t.logSampleLabel}
                </label>
                <div className="flex gap-2">
                  <input
                    id="settings-lut-sample-log"
                    type="text"
                    value={draft.lut_sample_log_path ?? ""}
                    onChange={(e) => {
                      const val = e.target.value.trim() || null;
                      setDraft((prev) => ({
                        ...prev,
                        lut_sample_log_path: val,
                        lut_sample_preset: val ? "custom" : prev.lut_sample_preset,
                      }));
                    }}
                    placeholder={t.samplePlaceholder}
                    className="font-mono-tabular h-9 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickSample("log")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  >
                    <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>{t.pickPhotoBtn}</span>
                  </button>
                  {draft.lut_sample_log_path && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          lut_sample_log_path: null,
                        }))
                      }
                      className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                    >
                      {t.resetDefault}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-2.5 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="settings-ffmpeg-path"
                className="text-xs font-medium text-[var(--text-primary)]"
              >
                {t.ffmpegSectionTitle}
              </label>
              <div className="flex items-center gap-2 text-xs">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: ffmpegStatus.available
                      ? "var(--status-ok)"
                      : "var(--status-warn)",
                  }}
                  aria-hidden="true"
                />
                <span className="text-[var(--text-secondary)]">
                  {ffmpegStatus.available
                    ? ffmpegStatus.version ?? t.ffmpegDetected
                    : t.ffmpegMissing}
                </span>
                {ffmpegStatus.source && (
                  <span className="font-mono-tabular rounded bg-[var(--bg-rail)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                    {t.ffmpegSourceLabels[ffmpegStatus.source] ??
                      ffmpegStatus.source}
                  </span>
                )}
              </div>
            </div>

            {ffmpegStatus.ffmpeg_path && (
              <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                ffmpeg: {ffmpegStatus.ffmpeg_path}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <input
                id="settings-ffmpeg-path"
                type="text"
                value={draft.ffmpeg_path ?? ""}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    ffmpeg_path: e.target.value.trim() || null,
                  }))
                }
                placeholder={t.ffmpegPlaceholder}
                className="font-mono-tabular h-9 min-w-[200px] flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                disabled={recheckingFfmpeg}
                onClick={() => void handlePickFfmpegBinFolder()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <FolderOpen size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.pickBinFolderBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePickFfmpegExe()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <span>{t.pickFileBtn}</span>
              </button>
              <button
                type="button"
                disabled={recheckingFfmpeg}
                onClick={() => void handleRecheckClick()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--accent-ink)] bg-[var(--accent-subtle)] px-2.5 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
              >
                <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.recheckFfmpegBtn}</span>
              </button>
            </div>
          </section>

          <section className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[var(--text-primary)]">
                {t.watchedFoldersHeading}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOnboarding();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <FolderTree size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.openWizardBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={onAddFolder}
                  disabled={busy}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2.5 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)]"
                >
                  <FolderPlus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.addFolderBtn}</span>
                </button>
              </div>
            </div>
            <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
              {folders.length === 0 ? (
                <p className="py-3 text-xs text-[var(--text-muted)]">
                  {t.noFoldersYet}
                </p>
              ) : (
                folders.map((folder) => (
                  <div
                    key={folder.id}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--text-primary)]">
                        {folder.label}
                      </p>
                      <p className="font-mono-tabular truncate text-xs text-[var(--text-muted)]">
                        {folder.path}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                        {t.assetsSuffix(formatCount(folder.asset_count, lang))}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRescanFolder(folder.id)}
                        aria-label={`${t.rescanAria} ${folder.label}`}
                        className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      >
                        <RefreshCw
                          size={14}
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveFolder(folder.id)}
                        aria-label={`${t.removeFolderAria} ${folder.label}`}
                        className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--status-err)]"
                      >
                        <Trash2
                          size={14}
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDrive
                  size={16}
                  strokeWidth={1.5}
                  className="text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <h3 className="text-xs font-medium text-[var(--text-primary)]">
                  {t.cacheHeading}
                </h3>
              </div>
              <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                {formatBytes(cacheStats.total_bytes, lang)} /{" "}
                {draft.cache_limit_mb} MB
              </span>
            </div>

            <div
              className="ad-hatch-track"
              role="progressbar"
              aria-label={t.cacheProgressAria}
              aria-valuenow={cachePct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="ad-hatch-fill"
                style={{ transform: `scaleX(${(cachePct / 100).toFixed(3)})` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-mono-tabular text-[var(--text-muted)]">
                {t.cacheSummary(
                  formatCount(cacheStats.thumb_count, lang),
                  formatCount(cacheStats.sprite_count, lang)
                )}
              </span>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="settings-cache-limit"
                  className="text-[var(--text-secondary)]"
                >
                  {t.cacheLimitLabel}
                </label>
                <input
                  id="settings-cache-limit"
                  type="number"
                  min={256}
                  max={32768}
                  step={256}
                  value={draft.cache_limit_mb}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cache_limit_mb: Math.max(
                        256,
                        Number(e.target.value) || 2048
                      ),
                    }))
                  }
                  className="font-mono-tabular h-8 w-24 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-2 text-right text-xs text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  disabled={purging}
                  onClick={() => void handlePurge()}
                  className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>{purging ? t.cleaningShort : t.cleanCacheBtn}</span>
                </button>
              </div>
            </div>
          </section>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              {t.closeBtn}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-50"
            >
              {saving ? t.savingShort : t.saveSettingsBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
