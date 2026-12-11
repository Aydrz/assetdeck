import { useEffect, useRef, useState } from "react";
import {
  Check,
  FolderOpen,
  FolderPlus,
  FolderTree,
  HardDrive,
  X,
} from "lucide-react";
import { useI18n } from "../lib/i18n";
import { isTauriRuntime, pickFolderDialog } from "../lib/ipc";
import { useModalFocusTrap } from "../lib/modalFocus";

const PREVIEW_TREE = [
  "01. Audio / SFX, BGM, Ambience",
  "02. Video / B-Roll, Overlay, Motion",
  "03. LUT & Preset / Log, Rec709, XMP",
  "04. Font / Display, Sans, Mono",
  "05. Gambar & Desain / Foto, SVG, RAW",
];

export interface OnboardingModalProps {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onScaffoldLibrary: (basePath: string, folderName: string) => Promise<void>;
  onConnectExisting: () => Promise<void>;
  onSkip: () => Promise<void>;
}

export function OnboardingModal({
  open,
  busy,
  onClose,
  onScaffoldLibrary,
  onConnectExisting,
  onSkip,
}: OnboardingModalProps) {
  const { t } = useI18n();
  const [basePath, setBasePath] = useState<string>(() =>
    isTauriRuntime() ? "" : "D:\\Aset Kreatif"
  );
  const [folderName, setFolderName] = useState<string>("AssetDeck Library");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap(open, dialogRef);

  useEffect(() => {
    if (open) {
      setSubmitting(false);
      if (!isTauriRuntime() && !basePath) {
        setBasePath("D:\\Aset Kreatif");
      }
    }
  }, [open, basePath]);

  if (!open) return null;

  async function handlePickBase() {
    if (!isTauriRuntime()) {
      setBasePath("D:\\Aset Kreatif");
      return;
    }
    const picked = await pickFolderDialog();
    if (picked) setBasePath(picked);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const cleanBase = basePath.trim();
    if (!cleanBase) return;
    setSubmitting(true);
    try {
      await onScaffoldLibrary(
        cleanBase,
        folderName.trim() || "AssetDeck Library"
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConnect() {
    setSubmitting(true);
    try {
      await onConnectExisting();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.onboardingDialogAria}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t.onboardingTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {t.onboardingSubtitle}
            </p>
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

        <div className="grid flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] overflow-y-auto md:grid-cols-2 md:divide-x md:divide-y-0">
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="flex flex-col justify-between gap-4 p-5"
          >
            <div className="space-y-4">
              <div className="flex items-start gap-2.5">
                <FolderTree
                  size={18}
                  strokeWidth={1.5}
                  className="mt-0.5 shrink-0 text-[var(--accent-ink)]"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">
                    {t.onboardingStructuredTitle}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {t.onboardingStructuredDesc}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="onboarding-base-path"
                    className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    {t.onboardingBasePathLabel}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="onboarding-base-path"
                      type="text"
                      value={basePath}
                      onChange={(e) => setBasePath(e.target.value)}
                      placeholder={t.onboardingBasePathPlaceholder}
                      className="font-mono-tabular h-9 min-w-0 flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickBase()}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                    >
                      <FolderOpen size={14} strokeWidth={1.5} aria-hidden="true" />
                      <span>{t.pickBaseFolderBtn}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="onboarding-folder-name"
                    className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    {t.onboardingFolderNameLabel}
                  </label>
                  <input
                    id="onboarding-folder-name"
                    type="text"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    placeholder={t.onboardingFolderNamePlaceholder}
                    className="h-9 w-full rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                </div>
              </div>

              <ul className="space-y-1 border-l-2 border-[var(--border-hairline)] pl-3">
                {PREVIEW_TREE.map((line) => (
                  <li
                    key={line}
                    className="font-mono-tabular truncate text-xs leading-relaxed text-[var(--text-muted)]"
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="submit"
              disabled={busy || submitting || !basePath.trim()}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] bg-[var(--accent-solid)] px-4 text-xs font-medium text-[var(--accent-on-solid)] transition-colors hover:bg-[var(--accent-solid-hover)] disabled:opacity-40"
            >
              <FolderTree size={15} strokeWidth={1.5} aria-hidden="true" />
              <span>
                {submitting ? t.creatingLibraryBtn : t.createLibraryBtn}
              </span>
            </button>
          </form>

          <div className="flex flex-col justify-between gap-4 p-5">
            <div className="space-y-4">
              <div className="flex items-start gap-2.5">
                <HardDrive
                  size={18}
                  strokeWidth={1.5}
                  className="mt-0.5 shrink-0 text-[var(--accent-secondary)]"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">
                    {t.onboardingExistingTitle}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {t.onboardingExistingDesc}
                  </p>
                </div>
              </div>

              <ul className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
                {[
                  t.readOnlyFooter,
                  t.dropFolderSubtitle,
                  t.wizardSectionDesc,
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check
                      size={14}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0 text-[var(--accent-secondary)]"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              disabled={busy || submitting}
              onClick={() => void handleConnect()}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-40"
            >
              <FolderPlus size={15} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.connectExistingBtn}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-[var(--border-hairline)] bg-[var(--bg-rail)] px-5 py-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void onSkip()}
            className="h-8 rounded-[var(--radius-control)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {t.skipForNowBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
