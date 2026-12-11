import {
  Moon,
  PanelRight,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { RefObject } from "react";
import type { KindTabId, ThemeMode } from "../lib/types";

const KIND_TABS: Array<{ id: KindTabId; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "audio", label: "Audio" },
  { id: "video", label: "Video" },
  { id: "lut", label: "LUT" },
  { id: "font", label: "Font" },
  { id: "visual", label: "Gambar" },
];

export interface TopBarProps {
  theme: ThemeMode;
  inDesktop: boolean;
  searchText: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  activeTab: KindTabId;
  fontSampleText: string;
  fontSampleSize: number;
  cardSize: number;
  hoverAudio: boolean;
  filterBarOpen: boolean;
  activeFilterCount: number;
  inspectorOpen: boolean;
  onSearchChange: (value: string) => void;
  onTabChange: (tab: KindTabId) => void;
  onFontSampleTextChange: (value: string) => void;
  onFontSampleSizeChange: (size: number) => void;
  onCardSizeChange: (size: number) => void;
  onToggleHoverAudio: () => void;
  onToggleTheme: () => void;
  onToggleFilterBar: () => void;
  onToggleInspector: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  theme,
  inDesktop,
  searchText,
  searchInputRef,
  activeTab,
  fontSampleText,
  fontSampleSize,
  cardSize,
  hoverAudio,
  filterBarOpen,
  activeFilterCount,
  inspectorOpen,
  onSearchChange,
  onTabChange,
  onFontSampleTextChange,
  onFontSampleSizeChange,
  onCardSizeChange,
  onToggleHoverAudio,
  onToggleTheme,
  onToggleFilterBar,
  onToggleInspector,
  onOpenSettings,
}: TopBarProps) {
  return (
    <header className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-rail)]">
      <div className="flex h-14 items-center gap-3 px-4">
        <div className="flex shrink-0 items-center gap-2">
          <img
            src={theme === "dark" ? "/logo-dark.svg" : "/logo-light.svg"}
            alt="AssetDeck"
            width={24}
            height={24}
            className="h-6 w-6 shrink-0"
          />
          <span className="text-sm font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            AssetDeck
          </span>
          {!inDesktop && (
            <span
              data-testid="browser-preview-badge"
              className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              Mode Pratinjau Browser
            </span>
          )}
        </div>

        <div className="relative flex min-w-[200px] max-w-[340px] flex-1 items-center">
          <label htmlFor="assetdeck-search-input" className="sr-only">
            Cari aset
          </label>
          <Search
            size={15}
            strokeWidth={1.5}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 text-[var(--text-muted)]"
          />
          <input
            ref={searchInputRef}
            id="assetdeck-search-input"
            type="search"
            value={searchText}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari aset, tag, font"
            className="h-8 w-full rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] pr-14 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--accent-ink)]"
          />
          {searchText ? (
            <button
              type="button"
              aria-label="Hapus kata pencarian"
              onClick={() => onSearchChange("")}
              className="absolute right-2 flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <X size={13} strokeWidth={1.5} aria-hidden="true" />
            </button>
          ) : (
            <kbd className="ad-kbd pointer-events-none absolute right-2">
              Ctrl+K
            </kbd>
          )}
        </div>

        <nav
          aria-label="Filter tipe aset"
          role="tablist"
          className="flex shrink-0 items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5"
        >
          {KIND_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(tab.id)}
                className={[
                  "h-7 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleFilterBar}
            aria-expanded={filterBarOpen}
            aria-label="Tampilkan atau sembunyikan filter lanjutan"
            className={[
              "inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-medium transition-colors",
              filterBarOpen || activeFilterCount > 0
                ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
            ].join(" ")}
          >
            <SlidersHorizontal size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="font-mono-tabular rounded-full bg-[var(--accent-solid)] px-1.5 py-0 text-xs font-medium text-[var(--accent-on-solid)]">
                {activeFilterCount}
              </span>
            )}
          </button>

          <div className="hidden items-center gap-2 xl:flex">
            <label
              htmlFor="grid-size-slider"
              className="text-xs text-[var(--text-muted)]"
            >
              Grid
            </label>
            <input
              id="grid-size-slider"
              type="range"
              min={180}
              max={320}
              step={10}
              value={cardSize}
              onChange={(e) => onCardSizeChange(Number(e.target.value))}
              aria-label="Ukuran kartu grid"
              className="ad-range w-20"
            />
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={hoverAudio}
            onClick={onToggleHoverAudio}
            aria-label="Aktifkan putar audio saat kursor diarahkan"
            className={[
              "inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-medium transition-colors",
              hoverAudio
                ? "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            ].join(" ")}
          >
            {hoverAudio ? (
              <Volume2
                size={16}
                strokeWidth={1.5}
                className="text-[var(--accent-ink)]"
                aria-hidden="true"
              />
            ) : (
              <VolumeX size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className="hidden lg:inline">Putar Hover</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === "dark" ? "Ganti ke mode terang" : "Ganti ke mode gelap"
            }
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {theme === "dark" ? (
              <Sun size={16} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Moon size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleInspector}
            aria-pressed={inspectorOpen}
            aria-label={
              inspectorOpen
                ? "Sembunyikan panel inspektor"
                : "Tampilkan panel inspektor"
            }
            className={[
              "flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border transition-colors",
              inspectorOpen
                ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
            ].join(" ")}
          >
            <PanelRight size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Buka pengaturan aplikasi"
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <Settings size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </div>

      {activeTab === "font" && (
        <div
          data-testid="font-sample-toolbar"
          className="flex h-11 items-center gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4"
        >
          <div className="flex flex-1 items-center gap-2">
            <label
              htmlFor="font-sample-input"
              className="shrink-0 text-xs font-medium text-[var(--text-secondary)]"
            >
              Teks Sampel
            </label>
            <input
              id="font-sample-input"
              type="text"
              value={fontSampleText}
              onChange={(e) => onFontSampleTextChange(e.target.value)}
              placeholder="Ketik teks uji untuk semua font"
              className="h-8 max-w-md flex-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-ink)]"
            />
            {fontSampleText !== "Judul Kampanye 2026" && (
              <button
                type="button"
                onClick={() => onFontSampleTextChange("Judul Kampanye 2026")}
                className="h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                Bawaan
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <label
              htmlFor="font-size-slider"
              className="text-xs text-[var(--text-secondary)]"
            >
              Ukuran
            </label>
            <input
              id="font-size-slider"
              type="range"
              min={16}
              max={48}
              step={2}
              value={fontSampleSize}
              onChange={(e) => onFontSampleSizeChange(Number(e.target.value))}
              className="ad-range w-28"
            />
            <span className="font-mono-tabular w-10 text-right text-xs text-[var(--text-muted)]">
              {fontSampleSize}px
            </span>
          </div>
        </div>
      )}
    </header>
  );
}
