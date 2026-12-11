import { useEffect, useRef, useState } from "react";
import {
  FolderOpen,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { formatBytes, formatCount } from "../lib/format";
import { pickFileDialog } from "../lib/ipc";
import { useModalFocusTrap } from "../lib/modalFocus";
import type {
  AppSettings,
  CacheStats,
  FfmpegStatus,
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
  busy: boolean;
  onClose: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onAddFolder: () => void;
  onRescanFolder: (folderId?: number) => void;
  onRemoveFolder: (folderId: number) => void;
  onPurgeCache: () => Promise<PurgeResult>;
}

export function SettingsModal({
  open,
  settings,
  ffmpegStatus,
  folders,
  cacheStats,
  busy,
  onClose,
  onSaveSettings,
  onAddFolder,
  onRescanFolder,
  onRemoveFolder,
  onPurgeCache,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);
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

  async function handlePickFfmpeg() {
    const picked = await pickFileDialog("Pilih Biner FFmpeg", ["exe"]);
    if (picked) {
      setDraft((prev) => ({ ...prev, ffmpeg_path: picked }));
    }
  }

  async function handlePickLutSample() {
    const picked = await pickFileDialog("Pilih Foto Sampel LUT", [
      "png",
      "jpg",
      "jpeg",
      "webp",
    ]);
    if (picked) {
      setDraft((prev) => ({ ...prev, lut_sample_path: picked }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusNotice(null);
    try {
      await onSaveSettings(draft);
      setStatusNotice("Pengaturan tersimpan");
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
          ? `Cache dibersihkan: ${res.removed_files} berkas (${formatBytes(res.freed_bytes)})`
          : "Tidak ada cache yatim tersisa"
      );
    } finally {
      setPurging(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan AssetDeck"
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">
            Pengaturan
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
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
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-[var(--text-primary)]">
                Folder Pantauan
              </h3>
              <button
                type="button"
                onClick={onAddFolder}
                disabled={busy}
                className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)]"
              >
                <FolderPlus size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>Tambah Folder</span>
              </button>
            </div>
            <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-rail)]">
              {folders.length === 0 ? (
                <p className="p-3 text-xs text-[var(--text-muted)]">
                  Belum ada folder terdaftar
                </p>
              ) : (
                folders.map((folder) => (
                  <div
                    key={folder.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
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
                        {formatCount(folder.asset_count)} aset
                      </span>
                      <button
                        type="button"
                        onClick={() => onRescanFolder(folder.id)}
                        aria-label={`Pindai ulang ${folder.label}`}
                        className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      >
                        <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveFolder(folder.id)}
                        aria-label={`Lepas folder ${folder.label}`}
                        className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--status-err)]"
                      >
                        <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="space-y-2 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="settings-ffmpeg-path"
                className="text-xs font-medium text-[var(--text-primary)]"
              >
                Lokasi Biner FFmpeg
              </label>
              <span className="inline-flex items-center gap-2 text-xs">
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
                    ? ffmpegStatus.version ?? "FFmpeg terdeteksi"
                    : "FFmpeg belum terdeteksi"}
                </span>
              </span>
            </div>
            <div className="flex gap-2">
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
                placeholder="Deteksi otomatis dari PATH atau folder bin"
                className="font-mono-tabular h-9 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                onClick={() => void handlePickFfmpeg()}
                className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>Pilih File</span>
              </button>
            </div>
          </section>

          <section className="space-y-2 border-t border-[var(--border-subtle)] pt-5">
            <label
              htmlFor="settings-lut-sample"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Foto Sampel LUT
            </label>
            <div className="flex gap-2">
              <input
                id="settings-lut-sample"
                type="text"
                value={draft.lut_sample_path ?? ""}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    lut_sample_path: e.target.value.trim() || null,
                  }))
                }
                placeholder="Gunakan gambar kalibrasi bawaan"
                className="font-mono-tabular h-9 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                onClick={() => void handlePickLutSample()}
                className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>Pilih Foto</span>
              </button>
              {draft.lut_sample_path && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, lut_sample_path: null }))
                  }
                  className="h-9 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                >
                  Bawaan
                </button>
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
                  Cache Thumbnail & Sprite
                </h3>
              </div>
              <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                {formatBytes(cacheStats.total_bytes)} / {draft.cache_limit_mb} MB
              </span>
            </div>

            <div
              className="ad-hatch-track"
              role="progressbar"
              aria-label="Penggunaan ruang cache"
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
                {formatCount(cacheStats.thumb_count)} thumbnail,{" "}
                {formatCount(cacheStats.sprite_count)} sprite video
              </span>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="settings-cache-limit"
                  className="text-[var(--text-secondary)]"
                >
                  Batas (MB)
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
                  <span>{purging ? "Membersihkan" : "Bersihkan Cache"}</span>
                </button>
              </div>
            </div>
          </section>

          <section className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
            <h3 className="text-xs font-medium text-[var(--text-primary)]">
              Preferensi Antarmuka
            </h3>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--text-secondary)]">Tema</span>
                {(
                  [
                    ["dark", "Gelap"],
                    ["light", "Terang"],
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
                <span>Putar audio saat hover</span>
              </label>
            </div>
          </section>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] hover:bg-[var(--accent-solid-hover)] disabled:opacity-50"
            >
              {saving ? "Menyimpan" : "Simpan Pengaturan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
