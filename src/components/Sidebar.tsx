import {
  CloudOff,
  Filter,
  Folder,
  FolderPlus,
  HardDrive,
  Hash,
  Layers,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Star,
  Tag as TagIcon,
  Trash2,
} from "lucide-react";
import { formatCount } from "../lib/format";
import type {
  CollectionSummary,
  IndexProgressEvent,
  LibraryScope,
  SearchFacets,
  TagSummary,
  WatchedFolderSummary,
} from "../lib/types";

export interface SidebarProps {
  collapsed: boolean;
  activeScope: LibraryScope;
  activeFolderId: number | null;
  activeCollectionId: number | null;
  activeTagIds: number[];
  totalAllAssets: number;
  facets: SearchFacets;
  folders: WatchedFolderSummary[];
  collections: CollectionSummary[];
  tags: TagSummary[];
  indexProgress: IndexProgressEvent;
  busy: boolean;
  onToggleCollapse: () => void;
  onSelectScope: (scope: LibraryScope) => void;
  onSelectFolder: (folderId: number | null) => void;
  onAddFolder: () => void;
  onRescanFolder: (folderId?: number) => void;
  onRemoveFolder: (folderId: number) => void;
  onSelectCollection: (collectionId: number | null) => void;
  onOpenCreateCollection: () => void;
  onDeleteCollection: (collectionId: number) => void;
  onToggleTagFilter: (tagId: number) => void;
}

export function Sidebar({
  collapsed,
  activeScope,
  activeFolderId,
  activeCollectionId,
  activeTagIds,
  totalAllAssets,
  facets,
  folders,
  collections,
  tags,
  indexProgress,
  busy,
  onToggleCollapse,
  onSelectScope,
  onSelectFolder,
  onAddFolder,
  onRescanFolder,
  onRemoveFolder,
  onSelectCollection,
  onOpenCreateCollection,
  onDeleteCollection,
  onToggleTagFilter,
}: SidebarProps) {
  const scopeItems: Array<{
    id: LibraryScope;
    label: string;
    count: number;
    icon: typeof LayoutGrid;
  }> = [
    {
      id: "all",
      label: "Semua Aset",
      count: totalAllAssets,
      icon: LayoutGrid,
    },
    {
      id: "untagged",
      label: "Belum Ditag",
      count: facets.untagged_count,
      icon: TagIcon,
    },
    {
      id: "favorites",
      label: "Favorit",
      count: facets.favorite_count,
      icon: Star,
    },
    {
      id: "missing",
      label: "Luring",
      count: facets.missing_count,
      icon: CloudOff,
    },
  ];

  const isIndexing =
    busy ||
    indexProgress.state === "scanning" ||
    indexProgress.state === "extracting";
  const progressPct =
    indexProgress.total > 0
      ? Math.min(
          100,
          Math.max(
            4,
            Math.round((indexProgress.processed / indexProgress.total) * 100)
          )
        )
      : isIndexing
        ? 45
        : 100;

  return (
    <aside
      aria-label="Navigasi pustaka"
      className={[
        "flex shrink-0 flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-rail)] transition-[width] duration-150",
        collapsed ? "w-14" : "w-60",
      ].join(" ")}
    >
      <div className="flex flex-1 flex-col overflow-y-auto px-2 py-3">
        <div
          className={[
            "mb-2 flex items-center",
            collapsed ? "justify-center" : "justify-between px-2",
          ].join(" ")}
        >
          {!collapsed && (
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Pustaka
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Bentangkan bilah sisi" : "Lipat bilah sisi"}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {collapsed ? (
              <PanelLeftOpen size={16} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        </div>

        <nav aria-label="Cakupan pustaka" className="space-y-1">
          {scopeItems.map((item) => {
            const Icon = item.icon;
            const active =
              activeScope === item.id &&
              activeFolderId === null &&
              activeCollectionId === null;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={collapsed ? `${item.label} (${item.count})` : undefined}
                title={collapsed ? `${item.label} (${formatCount(item.count)})` : undefined}
                onClick={() => onSelectScope(item.id)}
                className={[
                  "flex h-8 w-full items-center rounded-[var(--radius-control)] border text-xs transition-colors",
                  collapsed ? "justify-center px-0" : "justify-between px-2",
                  active
                    ? "border-[var(--border-hairline)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)]"
                    : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    size={16}
                    strokeWidth={1.5}
                    aria-hidden="true"
                    className={
                      active
                        ? "shrink-0 text-[var(--accent-ink)]"
                        : "shrink-0 text-[var(--text-muted)]"
                    }
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && (
                  <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    {formatCount(item.count)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {collapsed ? (
          <div className="mt-4 flex flex-col items-center gap-1 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={onAddFolder}
              disabled={busy}
              aria-label="Tambah folder pantauan"
              title="Tambah Folder"
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <FolderPlus size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenCreateCollection}
              aria-label="Buat koleksi baru"
              title="Buat Koleksi"
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <Layers size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <>
            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between px-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Folder Pantauan
                </span>
                <button
                  type="button"
                  onClick={onAddFolder}
                  disabled={busy}
                  aria-label="Tambah folder pantauan"
                  className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  <FolderPlus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Tambah</span>
                </button>
              </div>

              {folders.length === 0 ? (
                <p className="px-2 text-xs text-[var(--text-muted)]">
                  Belum ada folder terdaftar
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {folders.map((folder) => {
                    const active = activeFolderId === folder.id;
                    return (
                      <li
                        key={folder.id}
                        className={[
                          "group flex h-8 items-center justify-between gap-1 rounded-[var(--radius-control)] border px-2 text-xs transition-colors",
                          active
                            ? "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                            : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                        ].join(" ")}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onSelectFolder(active ? null : folder.id)
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          title={folder.path}
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: folder.online
                                ? "var(--status-ok)"
                                : "var(--status-warn)",
                            }}
                            aria-hidden="true"
                          />
                          <Folder
                            size={15}
                            strokeWidth={1.5}
                            aria-hidden="true"
                            className={
                              active
                                ? "shrink-0 text-[var(--accent-ink)]"
                                : "shrink-0 text-[var(--text-muted)]"
                            }
                          />
                          <span className="truncate font-medium">
                            {folder.label}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <span className="font-mono-tabular pr-1 text-[11px] text-[var(--text-muted)] group-hover:hidden">
                            {formatCount(folder.asset_count)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onRescanFolder(folder.id)}
                            aria-label={`Pindai ulang ${folder.label}`}
                            title="Pindai ulang"
                            className="hidden h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] group-hover:inline-flex focus-visible:inline-flex"
                          >
                            <RefreshCw
                              size={12}
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onRemoveFolder(folder.id)}
                            aria-label={`Lepas folder ${folder.label}`}
                            title="Lepas folder"
                            className="hidden h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--status-err)] group-hover:inline-flex focus-visible:inline-flex"
                          >
                            <Trash2
                              size={12}
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-3 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Status Indeks
                  </span>
                  <span className="font-mono-tabular text-[var(--accent-ink)]">
                    {indexProgress.state === "scanning"
                      ? "Memindai"
                      : indexProgress.state === "extracting"
                        ? `${progressPct}%`
                        : busy
                          ? "Proses"
                          : "Siap"}
                  </span>
                </div>
                <div
                  className="ad-hatch-track mt-2"
                  role="progressbar"
                  aria-label="Progres indeks aset"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="ad-hatch-fill"
                    style={{
                      transform: `scaleX(${(progressPct / 100).toFixed(3)})`,
                    }}
                  />
                </div>
                <div className="font-mono-tabular mt-2 flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="truncate">
                    {indexProgress.currentFolder ??
                      `${formatCount(totalAllAssets)} aset aktif`}
                  </span>
                  {indexProgress.total > 0 && isIndexing && (
                    <span className="shrink-0 pl-2">
                      {formatCount(indexProgress.processed)}/
                      {formatCount(indexProgress.total)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between px-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Koleksi
                </span>
                <button
                  type="button"
                  onClick={onOpenCreateCollection}
                  aria-label="Buat koleksi baru"
                  className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Buat</span>
                </button>
              </div>

              {collections.length === 0 ? (
                <p className="px-2 text-xs text-[var(--text-muted)]">
                  Belum ada koleksi
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {collections.map((col) => {
                    const active = activeCollectionId === col.id;
                    return (
                      <li
                        key={col.id}
                        className={[
                          "group flex h-8 items-center justify-between gap-1 rounded-[var(--radius-control)] border px-2 text-xs transition-colors",
                          active
                            ? "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                            : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                        ].join(" ")}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onSelectCollection(active ? null : col.id)
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {col.is_smart ? (
                            <Filter
                              size={15}
                              strokeWidth={1.5}
                              aria-hidden="true"
                              className="shrink-0 text-[var(--accent-secondary)]"
                            />
                          ) : (
                            <Layers
                              size={15}
                              strokeWidth={1.5}
                              aria-hidden="true"
                              className={
                                active
                                  ? "shrink-0 text-[var(--accent-ink)]"
                                  : "shrink-0 text-[var(--text-muted)]"
                              }
                            />
                          )}
                          <span className="truncate font-medium">
                            {col.name}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <span className="font-mono-tabular pr-1 text-[11px] text-[var(--text-muted)] group-hover:hidden">
                            {formatCount(col.asset_count)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteCollection(col.id)}
                            aria-label={`Hapus koleksi ${col.name}`}
                            className="hidden h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--status-err)] group-hover:inline-flex focus-visible:inline-flex"
                          >
                            <Trash2
                              size={12}
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="mt-6">
              <div className="mb-2 px-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Tag Populer
                </span>
              </div>
              {tags.length === 0 ? (
                <p className="px-2 text-xs text-[var(--text-muted)]">
                  Belum ada tag
                </p>
              ) : (
                <div className="flex flex-wrap gap-2 px-2">
                  {tags.slice(0, 14).map((tag) => {
                    const active = activeTagIds.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onToggleTagFilter(tag.id)}
                        className={[
                          "inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border px-2 text-xs transition-colors",
                          active
                            ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] font-medium text-[var(--accent-ink)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                        ].join(" ")}
                      >
                        <Hash size={12} strokeWidth={1.5} aria-hidden="true" />
                        <span>{tag.name}</span>
                        <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                          {tag.asset_count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div
        className={[
          "flex h-9 shrink-0 items-center border-t border-[var(--border-subtle)] px-3 text-xs text-[var(--text-muted)]",
          collapsed ? "justify-center" : "gap-2",
        ].join(" ")}
      >
        <HardDrive size={14} strokeWidth={1.5} aria-hidden="true" />
        {!collapsed && <span className="truncate">Indeks lokal baca-saja</span>}
      </div>
    </aside>
  );
}
