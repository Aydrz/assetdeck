import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  CloudOff,
  CopyCheck,
  Film,
  Filter,
  Folder,
  FolderKanban,
  FolderPlus,
  HardDrive,
  Hash,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Music,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Star,
  Tag as TagIcon,
  Trash2,
  Type,
} from "lucide-react";
import { formatCount } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type {
  AssetKind,
  CategoryBranchKey,
  CategoryTree,
  CollectionSummary,
  IndexProgressEvent,
  LibraryScope,
  SearchFacets,
  TagSummary,
  WatchedFolderSummary,
} from "../lib/types";

const BRANCH_ICON: Record<CategoryBranchKey, typeof Music> = {
  audio: Music,
  video: Film,
  lut_preset: SlidersHorizontal,
  font: Type,
  image_design: ImageIcon,
};

export interface SidebarProps {
  collapsed: boolean;
  activeScope: LibraryScope;
  activeFolderId: number | null;
  activeCollectionId: number | null;
  activeTagIds: number[];
  activeRelPathPrefix: string | null;
  activePackName: string | null;
  activeKinds: AssetKind[];
  totalAllAssets: number;
  facets: SearchFacets;
  categoryTree: CategoryTree;
  folders: WatchedFolderSummary[];
  collections: CollectionSummary[];
  tags: TagSummary[];
  indexProgress: IndexProgressEvent;
  busy: boolean;
  onToggleCollapse: () => void;
  onSelectScope: (scope: LibraryScope) => void;
  onSelectCategoryBranch: (kinds: AssetKind[], relPathPrefix: string | null) => void;
  onSelectPack: (packName: string | null) => void;
  onSelectFolder: (folderId: number | null) => void;
  onAddFolder: () => void;
  onRescanFolder: (folderId?: number) => void;
  onRemoveFolder: (folderId: number) => void;
  onSelectCollection: (collectionId: number | null) => void;
  onOpenCreateCollection: () => void;
  onDeleteCollection: (collectionId: number) => void;
  onToggleTagFilter: (tagId: number) => void;
  onOpenFolderBrowser: () => void;
  onOpenOrganizer: () => void;
  onOpenDuplicates: () => void;
}

export function Sidebar({
  collapsed,
  activeScope,
  activeFolderId,
  activeCollectionId,
  activeTagIds,
  activeRelPathPrefix,
  activePackName,
  activeKinds,
  totalAllAssets,
  facets,
  categoryTree,
  folders,
  collections,
  tags,
  indexProgress,
  busy,
  onToggleCollapse,
  onSelectScope,
  onSelectCategoryBranch,
  onSelectPack,
  onSelectFolder,
  onAddFolder,
  onRescanFolder,
  onRemoveFolder,
  onSelectCollection,
  onOpenCreateCollection,
  onDeleteCollection,
  onToggleTagFilter,
  onOpenFolderBrowser,
  onOpenOrganizer,
  onOpenDuplicates,
}: SidebarProps) {
  const { lang, t } = useI18n();
  const [expandedBranches, setExpandedBranches] = useState<
    Record<CategoryBranchKey, boolean>
  >({
    audio: false,
    video: false,
    lut_preset: true,
    font: false,
    image_design: false,
  });

  const scopeItems: Array<{
    id: LibraryScope;
    label: string;
    count: number;
    icon: typeof LayoutGrid;
  }> = [
    {
      id: "all",
      label: t.scopeAll,
      count: totalAllAssets,
      icon: LayoutGrid,
    },
    {
      id: "untagged",
      label: t.scopeUntagged,
      count: facets.untagged_count,
      icon: TagIcon,
    },
    {
      id: "favorites",
      label: t.scopeFavorites,
      count: facets.favorite_count,
      icon: Star,
    },
    {
      id: "missing",
      label: t.scopeMissing,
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

  function toggleBranchExpand(key: CategoryBranchKey) {
    setExpandedBranches((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function kindsEqual(a: AssetKind[], b: AssetKind[]): boolean {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every((item) => set.has(item));
  }

  const nonEmptyBranches = categoryTree.branches.filter(
    (b) => b.asset_count > 0 || b.subfolders.length > 0
  );

  return (
    <aside
      aria-label={t.sidebarNavAria}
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
              {t.libraryHeading}
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? t.expandSidebar : t.collapseSidebar}
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {collapsed ? (
              <PanelLeftOpen size={16} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        </div>

        <nav aria-label={t.scopeNavAria} className="space-y-1">
          {scopeItems.map((item) => {
            const Icon = item.icon;
            const active =
              activeScope === item.id &&
              activeFolderId === null &&
              activeCollectionId === null &&
              activeRelPathPrefix === null &&
              activePackName === null &&
              activeKinds.length === 0;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={collapsed ? `${item.label} (${item.count})` : undefined}
                title={
                  collapsed
                    ? `${item.label} (${formatCount(item.count, lang)})`
                    : undefined
                }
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
                    {formatCount(item.count, lang)}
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
              aria-label={t.addFolderAria}
              title={t.addFolderBtn}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <FolderPlus size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenFolderBrowser}
              aria-label={t.openFolderBrowserTitle}
              title={t.openFolderBrowserTitle}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <Folder size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenOrganizer}
              aria-label={t.organizeLibrary}
              title={t.organizeLibrary}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <FolderKanban size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenDuplicates}
              aria-label={t.findDuplicates}
              title={t.findDuplicates}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <CopyCheck size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenCreateCollection}
              aria-label={t.createCollectionAria}
              title={t.createCollectionTitle}
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <Layers size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <>
            {nonEmptyBranches.length > 0 && (
              <div className="mt-5" data-testid="sidebar-category-tree">
                <div className="mb-1.5 flex items-center justify-between px-2">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    {t.categoriesHeading}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenFolderBrowser}
                    aria-label={t.openFolderBrowserTitle}
                    title={t.openFolderBrowserTitle}
                    className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-[11px] font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)]"
                  >
                    <Folder size={12} strokeWidth={1.5} aria-hidden="true" />
                    <span>{t.viewModeFolders}</span>
                  </button>
                </div>
                <ul className="space-y-0.5">
                  {nonEmptyBranches.map((branch) => {
                    const Icon = BRANCH_ICON[branch.key];
                    const expanded = Boolean(expandedBranches[branch.key]);
                    const hasSubs = branch.subfolders.length > 0;
                    const branchActive =
                      activeRelPathPrefix === null &&
                      kindsEqual(activeKinds, branch.kinds);
                    return (
                      <li key={branch.key}>
                        <div
                          className={[
                            "flex h-8 items-center rounded-[var(--radius-control)] border px-1 text-xs transition-colors",
                            branchActive
                              ? "border-[var(--border-hairline)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)]"
                              : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                          ].join(" ")}
                        >
                          {hasSubs ? (
                            <button
                              type="button"
                              onClick={() => toggleBranchExpand(branch.key)}
                              aria-expanded={expanded}
                              aria-label={`${t.categoryLabels[branch.key]} subfolder`}
                              className="flex h-6 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              {expanded ? (
                                <ChevronDown
                                  size={13}
                                  strokeWidth={1.5}
                                  aria-hidden="true"
                                />
                              ) : (
                                <ChevronRight
                                  size={13}
                                  strokeWidth={1.5}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          ) : (
                            <span className="w-5 shrink-0" aria-hidden="true" />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onSelectCategoryBranch(branch.kinds, null)
                            }
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 pr-1 text-left"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Icon
                                size={14}
                                strokeWidth={1.5}
                                aria-hidden="true"
                                className={
                                  branchActive
                                    ? "shrink-0 text-[var(--accent-ink)]"
                                    : "shrink-0 text-[var(--text-muted)]"
                                }
                              />
                              <span className="truncate">
                                {t.categoryLabels[branch.key]}
                              </span>
                            </span>
                            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              {formatCount(branch.asset_count, lang)}
                            </span>
                          </button>
                        </div>

                        {expanded && hasSubs && (
                          <ul className="mt-0.5 ml-5 space-y-0.5 border-l border-[var(--border-subtle)] pl-2">
                            {branch.subfolders.map((sub) => {
                              const subActive =
                                activeRelPathPrefix === sub.rel_path_prefix;
                              return (
                                <li key={sub.rel_path_prefix}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectCategoryBranch(
                                        branch.kinds,
                                        subActive ? null : sub.rel_path_prefix
                                      )
                                    }
                                    className={[
                                      "flex h-7 w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 text-xs transition-colors",
                                      subActive
                                        ? "bg-[var(--accent-subtle)] font-medium text-[var(--accent-ink)]"
                                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                                    ].join(" ")}
                                  >
                                    <span className="truncate">{sub.name}</span>
                                    <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                                      {formatCount(sub.asset_count, lang)}
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>

                {categoryTree.packs.length > 0 && (
                  <div className="mt-3 px-2">
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                      <Package size={12} strokeWidth={1.5} aria-hidden="true" />
                      <span>{t.packsHeading}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {categoryTree.packs.slice(0, 8).map((pack) => {
                        const active = activePackName === pack.name;
                        return (
                          <button
                            key={pack.name}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              onSelectPack(active ? null : pack.name)
                            }
                            className={[
                              "inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] border px-2 text-[11px] transition-colors",
                              active
                                ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] font-medium text-[var(--accent-ink)]"
                                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                            ].join(" ")}
                          >
                            <span className="truncate max-w-[96px]">
                              {pack.name}
                            </span>
                            <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                              {pack.asset_count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5">
              <div className="mb-1.5 px-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t.toolsHeading}
                </span>
              </div>
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={onOpenOrganizer}
                  className="flex h-8 w-full items-center gap-2.5 rounded-[var(--radius-control)] border border-transparent px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <FolderKanban
                    size={15}
                    strokeWidth={1.5}
                    className="shrink-0 text-[var(--accent-ink)]"
                    aria-hidden="true"
                  />
                  <span className="truncate">{t.organizeLibrary}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenDuplicates}
                  className="flex h-8 w-full items-center gap-2.5 rounded-[var(--radius-control)] border border-transparent px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <CopyCheck
                    size={15}
                    strokeWidth={1.5}
                    className="shrink-0 text-[var(--accent-secondary)]"
                    aria-hidden="true"
                  />
                  <span className="truncate">{t.findDuplicates}</span>
                </button>
              </div>
            </div>

            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t.watchedFoldersHeading}
                </span>
                <button
                  type="button"
                  onClick={onAddFolder}
                  disabled={busy}
                  aria-label={t.addFolderAria}
                  className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  <FolderPlus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.addShort}</span>
                </button>
              </div>

              {folders.length === 0 ? (
                <p className="px-2 text-xs text-[var(--text-muted)]">
                  {t.noFoldersYet}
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
                            {formatCount(folder.asset_count, lang)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onRescanFolder(folder.id)}
                            aria-label={`${t.rescanAria} ${folder.label}`}
                            title={t.rescanTitle}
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
                            aria-label={`${t.removeFolderAria} ${folder.label}`}
                            title={t.removeFolderTitle}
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
                    {t.indexStatusHeading}
                  </span>
                  <span className="font-mono-tabular text-[var(--accent-ink)]">
                    {indexProgress.state === "scanning"
                      ? t.statusScanning
                      : indexProgress.state === "extracting"
                        ? `${progressPct}%`
                        : busy
                          ? t.statusProcessing
                          : t.statusReady}
                  </span>
                </div>
                <div
                  className="ad-hatch-track mt-2"
                  role="progressbar"
                  aria-label={t.indexProgressAria}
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
                      t.activeAssetsCount(formatCount(totalAllAssets, lang))}
                  </span>
                  {indexProgress.total > 0 && isIndexing && (
                    <span className="shrink-0 pl-2">
                      {formatCount(indexProgress.processed, lang)}/
                      {formatCount(indexProgress.total, lang)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t.collectionsHeading}
                </span>
                <button
                  type="button"
                  onClick={onOpenCreateCollection}
                  aria-label={t.createCollectionAria}
                  className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-xs font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.createShort}</span>
                </button>
              </div>

              {collections.length === 0 ? (
                <p className="px-2 text-xs text-[var(--text-muted)]">
                  {t.noCollectionsYet}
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
                            {formatCount(col.asset_count, lang)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteCollection(col.id)}
                            aria-label={`${t.deleteCollectionAria} ${col.name}`}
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

            <div className="mt-5">
              <div className="mb-1.5 px-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t.popularTagsHeading}
                </span>
              </div>
              {tags.length === 0 ? (
                <p className="px-2 text-xs text-[var(--text-muted)]">
                  {t.noTagsYet}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 px-2">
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
                        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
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
        {!collapsed && <span className="truncate">{t.readOnlyFooter}</span>}
      </div>
    </aside>
  );
}
