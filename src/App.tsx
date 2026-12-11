import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderPlus } from "lucide-react";
import { AssetGrid } from "./components/AssetGrid";
import { BatchActionBar } from "./components/BatchActionBar";
import { BatchTagModal } from "./components/BatchTagModal";
import { CollectionModal } from "./components/CollectionModal";
import { DuplicatesModal } from "./components/DuplicatesModal";
import { FilterBar } from "./components/FilterBar";
import { FolderPreviewView } from "./components/FolderPreviewView";
import { InspectorPanel } from "./components/InspectorPanel";
import { LutCompareModal } from "./components/LutCompareModal";
import { OnboardingModal } from "./components/OnboardingModal";
import { OrganizerModal } from "./components/OrganizerModal";
import { QuickLookModal } from "./components/QuickLookModal";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { audioPlayer } from "./lib/audioPlayer";
import { kindsForTab, tabFromKinds } from "./lib/format";
import { I18nContext, getStrings } from "./lib/i18n";
import {
  SEARCH_PAGE_LIMIT,
  addWatchedFolder,
  copyAssetsToClipboard,
  getAssetDetail,
  getCacheStats,
  getCategoryTree,
  getSettings,
  isTauriRuntime,
  listCollections,
  listFolderChildren,
  listTags,
  listWatchedFolders,
  listenAssetUpdated,
  listenExternalFolderDrop,
  listenIndexProgress,
  listenWatcherDelta,
  mutateCollections,
  mutateTags,
  openDefaultApp,
  pickFolderDialog,
  prioritizeThumbnails,
  purgeOrphanCache,
  recheckFfmpeg,
  reextractAsset,
  removeWatchedFolder,
  revealFolderInExplorer,
  revealInExplorer,
  saveSettings,
  scaffoldStructuredLibrary,
  searchAssets,
  setAssetAsLutSample,
  setLutSpace,
  startNativeDrag,
  triggerRescan,
  updateAssetMeta,
  type AppLanguage,
  type AppSettings,
  type Asset,
  type AssetDetail,
  type AssetKind,
  type CacheStats,
  type CategoryTree,
  type CollectionSummary,
  type FfmpegStatus,
  type FolderListing,
  type IndexProgressEvent,
  type KindTabId,
  type LibraryScope,
  type LibraryViewMode,
  type LutSpace,
  type PurgeResult,
  type SearchFacets,
  type SearchQuery,
  type TagSummary,
  type ThemeMode,
  type WatchedFolderSummary,
} from "./lib/ipc";
import { handleGlobalKeyDown } from "./lib/shortcuts";

const DEFAULT_FACETS: SearchFacets = {
  by_kind: {},
  untagged_count: 0,
  favorite_count: 0,
  missing_count: 0,
};

const DEFAULT_CATEGORY_TREE: CategoryTree = {
  branches: [],
  packs: [],
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  language: "id",
  ffmpeg_path: null,
  lut_sample_path: null,
  lut_sample_preset: "daylight",
  lut_sample_rec709_path: null,
  lut_sample_log_path: null,
  hover_audio: true,
  cache_limit_mb: 2048,
  onboarding_dismissed: true,
};

const DEFAULT_FFMPEG: FfmpegStatus = {
  available: false,
  ffmpeg_path: null,
  ffprobe_path: null,
  version: null,
  source: null,
};

const DEFAULT_PROGRESS: IndexProgressEvent = {
  state: "idle",
  scanned: 0,
  processed: 0,
  total: 0,
  currentFolder: null,
};

function initialQuery(): SearchQuery {
  return {
    text: null,
    kinds: [],
    exts: [],
    tag_ids: [],
    tag_mode: "and",
    collection_id: null,
    favorites_only: false,
    untagged_only: false,
    min_rating: null,
    color_hex: null,
    color_tolerance: 28,
    duration_min_ms: null,
    duration_max_ms: null,
    orientation: null,
    missing_filter: "available_only",
    folder_id: null,
    rel_path_prefix: null,
    exact_dir_only: false,
    pack_name: null,
    sort_by: "mtime_desc",
    offset: 0,
    limit: SEARCH_PAGE_LIMIT,
  };
}

export function App() {
  const inDesktop = isTauriRuntime();

  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (
      !inDesktop &&
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("theme") === "light"
    ) {
      return "light";
    }
    return "dark";
  });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [ffmpegStatus, setFfmpegStatus] =
    useState<FfmpegStatus>(DEFAULT_FFMPEG);
  const [cacheStats, setCacheStats] = useState<CacheStats>({
    thumb_count: 0,
    sprite_count: 0,
    total_bytes: 0,
  });

  const [folders, setFolders] = useState<WatchedFolderSummary[]>([]);
  const [categoryTree, setCategoryTree] = useState<CategoryTree>(
    DEFAULT_CATEGORY_TREE
  );
  const [tags, setTags] = useState<TagSummary[]>([]);
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [totalAssets, setTotalAssets] = useState<number>(0);
  const [facets, setFacets] = useState<SearchFacets>(DEFAULT_FACETS);
  const [query, setQuery] = useState<SearchQuery>(initialQuery);
  const [searchInput, setSearchInput] = useState<string>("");

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [filterBarOpen, setFilterBarOpen] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<LibraryViewMode>("grid");
  const [folderPrefix, setFolderPrefix] = useState<string>("");
  const [folderListing, setFolderListing] = useState<FolderListing | null>(
    null
  );
  const [folderLoading, setFolderLoading] = useState<boolean>(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [cardSize, setCardSize] = useState<number>(230);
  const [gridColumns, setGridColumns] = useState<number>(4);

  const [fontSampleText, setFontSampleText] = useState<string>(
    "Judul Kampanye 2026"
  );
  const [fontSampleSize, setFontSampleSize] = useState<number>(26);
  const [lutSampleVersion, setLutSampleVersion] = useState<number>(1);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectionAnchorId, setSelectionAnchorId] = useState<number | null>(
    null
  );
  const [detail, setDetail] = useState<AssetDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);

  const [quickLookId, setQuickLookId] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const [lutCompareOpen, setLutCompareOpen] = useState<boolean>(false);
  const [organizerOpen, setOrganizerOpen] = useState<boolean>(false);
  const [duplicatesOpen, setDuplicatesOpen] = useState<boolean>(false);
  const [collectionModalOpen, setCollectionModalOpen] =
    useState<boolean>(false);
  const [batchModalMode, setBatchModalMode] = useState<
    "tag" | "collection" | null
  >(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [externalDropHover, setExternalDropHover] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [indexProgress, setIndexProgress] =
    useState<IndexProgressEvent>(DEFAULT_PROGRESS);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tagInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const autoSelectedOnceRef = useRef<boolean>(false);
  const onboardingCheckedRef = useRef<boolean>(false);
  const internalDragActiveRef = useRef<boolean>(false);
  const loadingMoreRef = useRef<boolean>(false);
  const assetsLenRef = useRef<number>(0);
  assetsLenRef.current = assets.length;

  const lang: AppLanguage = settings.language ?? "id";
  const t = useMemo(() => getStrings(lang), [lang]);
  const tRef = useRef(t);
  tRef.current = t;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2800);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute("lang", lang);
  }, [lang]);

  useEffect(() => {
    audioPlayer.setHoverEnabled(settings.hover_audio);
  }, [settings.hover_audio]);

  useEffect(() => {
    return () => {
      audioPlayer.stop();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      setQuery((prev) => {
        const nextText = trimmed.length > 0 ? trimmed : null;
        if (prev.text === nextText) return prev;
        return {
          ...prev,
          text: nextText,
          offset: 0,
          sort_by:
            nextText && prev.sort_by === "mtime_desc"
              ? "relevance"
              : !nextText && prev.sort_by === "relevance"
                ? "mtime_desc"
                : prev.sort_by,
        };
      });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadLibraryMeta = useCallback(async () => {
    const [folderList, tagList, colList, cache, settingsResp, tree] =
      await Promise.all([
        listWatchedFolders(),
        listTags(),
        listCollections(),
        getCacheStats(),
        getSettings(),
        getCategoryTree(),
      ]);
    setFolders(folderList);
    setTags(tagList);
    setCollections(colList);
    setCacheStats(cache);
    setSettings(settingsResp.settings);
    setFfmpegStatus(settingsResp.ffmpeg_status);
    setCategoryTree(tree);
    if (inDesktop) {
      setTheme(settingsResp.settings.theme);
    }
    if (!onboardingCheckedRef.current) {
      onboardingCheckedRef.current = true;
      if (
        folderList.length === 0 &&
        !settingsResp.settings.onboarding_dismissed
      ) {
        setOnboardingOpen(true);
      }
    }
  }, [inDesktop]);

  const runSearch = useCallback(async (q: SearchQuery) => {
    setErrorMsg(null);
    try {
      const page = await searchAssets({
        ...q,
        offset: 0,
        limit: q.limit ?? SEARCH_PAGE_LIMIT,
      });
      setAssets(page.items);
      setTotalAssets(page.total);
      setFacets(page.facets);
      if (!autoSelectedOnceRef.current && page.items.length > 0) {
        autoSelectedOnceRef.current = true;
        setSelectedIds([page.items[0].id]);
        setSelectionAnchorId(page.items[0].id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memuat daftar aset dari basis data lokal"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLibraryMeta().catch((err) => {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memuat metadata pustaka lokal"
      );
    });
  }, [loadLibraryMeta]);

  useEffect(() => {
    void runSearch(query);
  }, [query, runSearch]);

  const queryRef = useRef(query);
  queryRef.current = query;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const folderPrefixRef = useRef(folderPrefix);
  folderPrefixRef.current = folderPrefix;
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;

  const loadFolderChildrenView = useCallback(
    async (prefix: string, q: SearchQuery) => {
      setFolderLoading(true);
      setFolderError(null);
      try {
        const res = await listFolderChildren({
          folder_id: q.folder_id ?? null,
          parent_prefix: prefix,
          kinds: q.kinds ?? [],
          include_missing:
            q.missing_filter === "missing_only" || q.missing_filter === "all",
        });
        setFolderListing(res);
      } catch (err) {
        setFolderError(
          err instanceof Error ? err.message : "Gagal memuat daftar folder"
        );
      } finally {
        setFolderLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (viewMode === "folders") {
      void loadFolderChildrenView(folderPrefix, query);
    }
  }, [
    folderPrefix,
    loadFolderChildrenView,
    query.folder_id,
    query.kinds,
    query.missing_filter,
    viewMode,
  ]);

  const handleLoadMore = useCallback(async () => {
    if (loadingMoreRef.current) return;
    const nextOffset = assetsLenRef.current;
    if (nextOffset >= totalAssets) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await searchAssets({
        ...queryRef.current,
        offset: nextOffset,
        limit: queryRef.current.limit ?? SEARCH_PAGE_LIMIT,
      });
      setTotalAssets(page.total);
      setFacets(page.facets);
      setAssets((prev) => {
        if (page.items.length === 0) return prev;
        const seen = new Set(prev.map((a) => a.id));
        const appended = page.items.filter((a) => !seen.has(a.id));
        return appended.length > 0 ? [...prev, ...appended] : prev;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memuat halaman aset berikutnya"
      );
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [totalAssets]);

  const refreshSingleDetail = useCallback(async (assetId: number) => {
    setLoadingDetail(true);
    try {
      const nextDetail = await getAssetDetail(assetId);
      setDetail(nextDetail);
    } catch {
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (selectedIds.length === 1) {
      void refreshSingleDetail(selectedIds[0]);
    } else {
      setDetail(null);
    }
  }, [selectedIds, refreshSingleDetail]);

  useEffect(() => {
    let unlistenProgress: (() => void) | null = null;
    let unlistenUpdated: (() => void) | null = null;
    let unlistenWatcher: (() => void) | null = null;
    let unlistenDrop: (() => void) | null = null;
    let cancelled = false;

    void listenIndexProgress((payload) => {
      if (cancelled) return;
      setIndexProgress(payload);
      if (payload.state === "idle") {
        void loadLibraryMeta();
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenProgress = fn;
    });

    void listenAssetUpdated((payload) => {
      if (cancelled || payload.assetIds.length === 0) return;
      void runSearch(queryRef.current);
      if (
        selectedIdsRef.current.length === 1 &&
        payload.assetIds.includes(selectedIdsRef.current[0])
      ) {
        void refreshSingleDetail(selectedIdsRef.current[0]);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenUpdated = fn;
    });

    void listenWatcherDelta((delta) => {
      if (cancelled) return;
      void loadLibraryMeta();
      void runSearch(queryRef.current);
      if (viewModeRef.current === "folders") {
        void loadFolderChildrenView(folderPrefixRef.current, queryRef.current);
      }
      const strings = tRef.current.toasts;
      const parts: string[] = [];
      if (delta.added > 0) parts.push(strings.syncAdded(delta.added));
      if (delta.modified > 0) parts.push(strings.syncModified(delta.modified));
      if (delta.missing > 0) parts.push(strings.syncMissing(delta.missing));
      if (parts.length > 0) {
        showToast(`${strings.syncPrefix} ${parts.join(", ")}`);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenWatcher = fn;
    });

    void listenExternalFolderDrop((ev) => {
      if (cancelled || internalDragActiveRef.current) return;
      if (ev.type === "enter") {
        if (ev.paths.length > 0) setExternalDropHover(true);
      } else if (ev.type === "leave") {
        setExternalDropHover(false);
      } else if (ev.type === "drop") {
        setExternalDropHover(false);
        if (ev.paths.length === 0) return;
        void (async () => {
          let addedCount = 0;
          for (const dropPath of ev.paths) {
            try {
              await addWatchedFolder(dropPath);
              addedCount++;
            } catch {
              // Skip non-directory files when user drops mixed items.
            }
          }
          if (addedCount > 0) {
            await loadLibraryMeta();
            await runSearch(queryRef.current);
            showToast(tRef.current.toasts.foldersAddedCount(addedCount));
          }
        })();
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenDrop = fn;
    });

    return () => {
      cancelled = true;
      unlistenProgress?.();
      unlistenUpdated?.();
      unlistenWatcher?.();
      unlistenDrop?.();
    };
  }, [
    loadFolderChildrenView,
    loadLibraryMeta,
    refreshSingleDetail,
    runSearch,
    showToast,
  ]);

  const activeTab: KindTabId = tabFromKinds(query.kinds);
  const activeScope: LibraryScope = query.favorites_only
    ? "favorites"
    : query.untagged_only
      ? "untagged"
      : query.missing_filter === "missing_only"
        ? "missing"
        : "all";

  const totalAllAssets = useMemo(() => {
    const sumKinds = Object.values(facets.by_kind).reduce((a, b) => a + b, 0);
    return sumKinds > 0
      ? sumKinds
      : folders.reduce((sum, f) => sum + f.asset_count, 0);
  }, [facets.by_kind, folders]);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (query.color_hex) n++;
    if (query.duration_min_ms !== null || query.duration_max_ms !== null) n++;
    if (query.orientation) n++;
    if (query.min_rating && query.min_rating > 0) n++;
    if (query.missing_filter && query.missing_filter !== "available_only") n++;
    if (query.rel_path_prefix && viewMode !== "folders") n++;
    if (query.pack_name) n++;
    if (query.tag_ids && query.tag_ids.length > 0) n += query.tag_ids.length;
    return n;
  }, [query, viewMode]);

  const selectedAssets = useMemo(() => {
    const set = new Set(selectedIds);
    return assets.filter((a) => set.has(a.id));
  }, [assets, selectedIds]);

  const canCompareLuts = useMemo(
    () =>
      selectedAssets.length >= 2 &&
      selectedAssets.length <= 6 &&
      selectedAssets.every((a) => a.kind === "lut" || a.kind === "preset"),
    [selectedAssets]
  );

  const quickLookIndex = useMemo(() => {
    if (quickLookId === null) return -1;
    return assets.findIndex((a) => a.id === quickLookId);
  }, [assets, quickLookId]);

  const quickLookAsset =
    quickLookIndex >= 0 ? assets[quickLookIndex] ?? null : null;

  const hasMore = assets.length < totalAssets;

  const handlePatchQuery = useCallback((patch: Partial<SearchQuery>) => {
    setQuery((prev) => ({ ...prev, ...patch, offset: 0 }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchInput("");
    if (viewModeRef.current === "folders") {
      setFolderPrefix("");
      setQuery({ ...initialQuery(), exact_dir_only: true });
    } else {
      setQuery(initialQuery());
    }
  }, []);

  const handleSelectScope = useCallback((scope: LibraryScope) => {
    setViewMode("grid");
    setQuery((prev) => ({
      ...prev,
      kinds: [],
      folder_id: null,
      collection_id: null,
      rel_path_prefix: null,
      exact_dir_only: false,
      pack_name: null,
      favorites_only: scope === "favorites",
      untagged_only: scope === "untagged",
      missing_filter: scope === "missing" ? "missing_only" : "available_only",
      offset: 0,
    }));
  }, []);

  const handleSelectCategoryBranch = useCallback(
    (kinds: AssetKind[], relPathPrefix: string | null) => {
      if (viewModeRef.current === "folders") {
        const nextPrefix = relPathPrefix ?? "";
        setFolderPrefix(nextPrefix);
        setQuery((prev) => ({
          ...prev,
          kinds,
          rel_path_prefix: nextPrefix || null,
          exact_dir_only: true,
          collection_id: null,
          offset: 0,
        }));
        return;
      }
      setQuery((prev) => ({
        ...prev,
        kinds,
        rel_path_prefix: relPathPrefix,
        exact_dir_only: false,
        collection_id: null,
        offset: 0,
      }));
    },
    []
  );

  const handleSelectPack = useCallback((packName: string | null) => {
    setViewMode("grid");
    setQuery((prev) => ({
      ...prev,
      pack_name: packName,
      exact_dir_only: false,
      offset: 0,
    }));
  }, []);

  const handleSelectFolder = useCallback((folderId: number | null) => {
    setQuery((prev) => ({
      ...prev,
      folder_id: folderId,
      collection_id: null,
      exact_dir_only: viewModeRef.current === "folders",
      offset: 0,
    }));
  }, []);

  const handleSelectCollection = useCallback((collectionId: number | null) => {
    setViewMode("grid");
    setQuery((prev) => ({
      ...prev,
      collection_id: collectionId,
      folder_id: null,
      rel_path_prefix: null,
      exact_dir_only: false,
      offset: 0,
    }));
  }, []);

  const handleToggleTagFilter = useCallback((tagId: number) => {
    setQuery((prev) => {
      const current = prev.tag_ids ?? [];
      const next = current.includes(tagId)
        ? current.filter((id) => id !== tagId)
        : [...current, tagId];
      return { ...prev, tag_ids: next, offset: 0 };
    });
  }, []);

  const handleTabChange = useCallback((tab: KindTabId) => {
    if (viewModeRef.current === "folders") {
      setQuery((prev) => ({
        ...prev,
        kinds: kindsForTab(tab),
        exact_dir_only: true,
        offset: 0,
      }));
      return;
    }
    setQuery((prev) => ({
      ...prev,
      kinds: kindsForTab(tab),
      rel_path_prefix: null,
      exact_dir_only: false,
      offset: 0,
    }));
  }, []);

  const handleViewModeChange = useCallback((mode: LibraryViewMode) => {
    if (mode === "folders") {
      const nextPrefix =
        queryRef.current.rel_path_prefix ?? folderPrefixRef.current ?? "";
      setViewMode("folders");
      setFolderPrefix(nextPrefix);
      setQuery((prev) => ({
        ...prev,
        rel_path_prefix: nextPrefix || null,
        exact_dir_only: true,
        collection_id: null,
        offset: 0,
      }));
      return;
    }
    setViewMode("grid");
    setQuery((prev) => ({
      ...prev,
      exact_dir_only: false,
      offset: 0,
    }));
  }, []);

  const handleNavigateFolder = useCallback((nextPrefix: string) => {
    const clean = nextPrefix.replace(/^\/+|\/+$/g, "");
    setViewMode("folders");
    setFolderPrefix(clean);
    setSelectedIds([]);
    setQuery((prev) => ({
      ...prev,
      rel_path_prefix: clean || null,
      exact_dir_only: true,
      collection_id: null,
      offset: 0,
    }));
  }, []);

  const handleOpenFolderInGrid = useCallback((relPrefix: string | null) => {
    setViewMode("grid");
    setQuery((prev) => ({
      ...prev,
      rel_path_prefix: relPrefix || null,
      exact_dir_only: false,
      collection_id: null,
      offset: 0,
    }));
  }, []);

  const handlePreviewAssetFolder = useCallback((relFolder: string) => {
    const clean = relFolder.replace(/^\/+|\/+$/g, "");
    setViewMode("folders");
    setFolderPrefix(clean);
    setQuery((prev) => ({
      ...prev,
      kinds: [],
      folder_id: null,
      collection_id: null,
      pack_name: null,
      rel_path_prefix: clean || null,
      exact_dir_only: true,
      favorites_only: false,
      untagged_only: false,
      missing_filter: "available_only",
      offset: 0,
    }));
  }, []);

  const handleRevealFolderExplorer = useCallback(
    async (absPath: string) => {
      if (!inDesktop) {
        showToast(t.toasts.desktopOnlyExplorer);
        return;
      }
      try {
        await revealFolderInExplorer(absPath);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal membuka folder di Explorer"
        );
      }
    },
    [inDesktop, showToast, t]
  );

  const handleToggleTheme = useCallback(() => {
    const nextTheme: ThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    const nextSettings: AppSettings = { ...settings, theme: nextTheme };
    setSettings(nextSettings);
    void saveSettings(nextSettings).catch(() => {});
  }, [settings, theme]);

  const handleToggleLanguage = useCallback(() => {
    const nextLang: AppLanguage = settings.language === "en" ? "id" : "en";
    const nextSettings: AppSettings = { ...settings, language: nextLang };
    setSettings(nextSettings);
    void saveSettings(nextSettings).catch(() => {});
  }, [settings]);

  const handleToggleHoverAudio = useCallback(() => {
    const nextHover = !settings.hover_audio;
    const nextSettings: AppSettings = { ...settings, hover_audio: nextHover };
    setSettings(nextSettings);
    audioPlayer.setHoverEnabled(nextHover);
    void saveSettings(nextSettings).catch(() => {});
    showToast(nextHover ? t.toasts.hoverOn : t.toasts.hoverOff);
  }, [settings, showToast, t.toasts.hoverOff, t.toasts.hoverOn]);

  const refreshAllViews = useCallback(async () => {
    await loadLibraryMeta();
    await runSearch(queryRef.current);
    if (viewModeRef.current === "folders") {
      await loadFolderChildrenView(folderPrefixRef.current, queryRef.current);
    }
  }, [loadFolderChildrenView, loadLibraryMeta, runSearch]);

  const handleAddFolder = useCallback(async () => {
    if (!inDesktop) {
      const demoFolder = await addWatchedFolder(
        `D:\\Aset Kreatif\\Proyek_${folders.length + 1}`,
        `Proyek ${folders.length + 1}`
      );
      await refreshAllViews();
      showToast(t.toasts.folderAddedPreview(demoFolder.label));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const picked = await pickFolderDialog();
      if (!picked) return;
      const added = await addWatchedFolder(picked);
      await refreshAllViews();
      showToast(t.toasts.folderAdded(added.label));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal menambahkan folder pantauan"
      );
    } finally {
      setBusy(false);
    }
  }, [folders.length, inDesktop, refreshAllViews, showToast, t]);

  const handleScaffoldLibrary = useCallback(
    async (basePath: string, folderName: string) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        const res = await scaffoldStructuredLibrary(basePath, folderName);
        setOnboardingOpen(false);
        await refreshAllViews();
        showToast(t.toasts.libraryScaffolded(res.folder.label));
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal membuat pustaka terstruktur"
        );
      } finally {
        setBusy(false);
      }
    },
    [refreshAllViews, showToast, t]
  );

  const handleConnectExistingFromOnboarding = useCallback(async () => {
    const nextSettings: AppSettings = {
      ...settings,
      onboarding_dismissed: true,
    };
    setSettings(nextSettings);
    await saveSettings(nextSettings).catch(() => {});
    setOnboardingOpen(false);
    await handleAddFolder();
  }, [handleAddFolder, settings]);

  const handleSkipOnboarding = useCallback(async () => {
    const nextSettings: AppSettings = {
      ...settings,
      onboarding_dismissed: true,
    };
    setSettings(nextSettings);
    await saveSettings(nextSettings).catch(() => {});
    setOnboardingOpen(false);
  }, [settings]);

  const handleRescanFolder = useCallback(
    async (folderId?: number) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        await triggerRescan(folderId ?? null);
        await refreshAllViews();
        showToast(t.toasts.rescanDone);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memindai ulang folder"
        );
      } finally {
        setBusy(false);
      }
    },
    [refreshAllViews, showToast, t]
  );

  const handleRemoveFolder = useCallback(
    async (folderId: number) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        await removeWatchedFolder(folderId);
        if (queryRef.current.folder_id === folderId) {
          setQuery((prev) => ({ ...prev, folder_id: null }));
        }
        await refreshAllViews();
        showToast(t.toasts.folderRemoved);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal melepas folder dari indeks"
        );
      } finally {
        setBusy(false);
      }
    },
    [refreshAllViews, showToast, t]
  );

  const handleSelectAsset = useCallback(
    (asset: Asset, event: React.MouseEvent | React.KeyboardEvent) => {
      const isCtrl = event.ctrlKey || event.metaKey;
      const isShift = event.shiftKey;

      if (isShift && selectionAnchorId !== null) {
        const anchorIdx = assets.findIndex((a) => a.id === selectionAnchorId);
        const targetIdx = assets.findIndex((a) => a.id === asset.id);
        if (anchorIdx >= 0 && targetIdx >= 0) {
          const [start, end] =
            anchorIdx <= targetIdx
              ? [anchorIdx, targetIdx]
              : [targetIdx, anchorIdx];
          const rangeIds = assets.slice(start, end + 1).map((a) => a.id);
          setSelectedIds(rangeIds);
          return;
        }
      }

      if (isCtrl) {
        setSelectedIds((prev) =>
          prev.includes(asset.id)
            ? prev.filter((id) => id !== asset.id)
            : [...prev, asset.id]
        );
        setSelectionAnchorId(asset.id);
        return;
      }

      setSelectedIds([asset.id]);
      setSelectionAnchorId(asset.id);
    },
    [assets, selectionAnchorId]
  );

  const handleUpdateMeta = useCallback(
    async (
      assetIds: number[],
      patch: {
        rating?: number | null;
        is_favorite?: boolean | null;
        notes?: string | null;
      }
    ) => {
      if (assetIds.length === 0) return;
      await updateAssetMeta(assetIds, patch);
      await runSearch(queryRef.current);
      if (
        selectedIdsRef.current.length === 1 &&
        assetIds.includes(selectedIdsRef.current[0])
      ) {
        await refreshSingleDetail(selectedIdsRef.current[0]);
      }
    },
    [refreshSingleDetail, runSearch]
  );

  const handleAttachTagByName = useCallback(
    async (assetIds: number[], rawName: string) => {
      const clean = rawName.trim();
      if (!clean || assetIds.length === 0) return;
      let existing = tags.find(
        (item) => item.name.toLowerCase() === clean.toLowerCase()
      );
      let updatedTags = tags;
      if (!existing) {
        updatedTags = await mutateTags({
          action: "create",
          name: clean,
          color_hex: null,
        });
        existing = updatedTags.find(
          (item) => item.name.toLowerCase() === clean.toLowerCase()
        );
      }
      if (existing) {
        updatedTags = await mutateTags({
          action: "attach",
          asset_ids: assetIds,
          tag_ids: [existing.id],
        });
      }
      setTags(updatedTags);
      await runSearch(queryRef.current);
      if (selectedIdsRef.current.length === 1) {
        await refreshSingleDetail(selectedIdsRef.current[0]);
      }
      showToast(t.toasts.tagAdded(clean));
    },
    [refreshSingleDetail, runSearch, showToast, t, tags]
  );

  const handleDetachTag = useCallback(
    async (assetIds: number[], tagId: number) => {
      const updated = await mutateTags({
        action: "detach",
        asset_ids: assetIds,
        tag_ids: [tagId],
      });
      setTags(updated);
      await runSearch(queryRef.current);
      if (selectedIdsRef.current.length === 1) {
        await refreshSingleDetail(selectedIdsRef.current[0]);
      }
    },
    [refreshSingleDetail, runSearch]
  );

  const handleCreateCollection = useCallback(
    async (name: string, isSmart: boolean, queryJson: string | null) => {
      const next = await mutateCollections({
        action: "create",
        name,
        is_smart: isSmart,
        query_json: queryJson,
      });
      setCollections(next);
      showToast(t.toasts.collectionCreated(name));
    },
    [showToast, t]
  );

  const handleDeleteCollection = useCallback(
    async (collectionId: number) => {
      const next = await mutateCollections({
        action: "delete",
        collection_id: collectionId,
      });
      setCollections(next);
      if (queryRef.current.collection_id === collectionId) {
        setQuery((prev) => ({ ...prev, collection_id: null }));
      }
      showToast(t.toasts.collectionDeleted);
    },
    [showToast, t]
  );

  const handleToggleAssetCollection = useCallback(
    async (collectionId: number, assetId: number, attached: boolean) => {
      const next = await mutateCollections({
        action: attached ? "remove_assets" : "add_assets",
        collection_id: collectionId,
        asset_ids: [assetId],
      });
      setCollections(next);
      if (selectedIdsRef.current.length === 1) {
        await refreshSingleDetail(selectedIdsRef.current[0]);
      }
    },
    [refreshSingleDetail]
  );

  const handleBatchAddToCollection = useCallback(
    async (collectionId: number) => {
      if (selectedIds.length === 0) return;
      const next = await mutateCollections({
        action: "add_assets",
        collection_id: collectionId,
        asset_ids: selectedIds,
      });
      setCollections(next);
      showToast(t.toasts.addedToCollection(selectedIds.length));
    },
    [selectedIds, showToast, t]
  );

  const handleCopyFiles = useCallback(
    async (assetIds: number[]) => {
      if (assetIds.length === 0) return;
      try {
        const count = await copyAssetsToClipboard(assetIds);
        showToast(
          count > 0 ? t.toasts.filesCopied(count) : t.toasts.noFilesToCopy
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal menyalin berkas"
        );
      }
    },
    [showToast, t]
  );

  const handleCopyPath = useCallback(
    async (path: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(path);
        }
      } catch {
        // Clipboard API may reject outside secure contexts.
      }
      showToast(t.toasts.pathCopied);
    },
    [showToast, t]
  );

  const handleStartNativeDrag = useCallback(
    async (assetIds: number[]) => {
      if (assetIds.length === 0) return;
      internalDragActiveRef.current = true;
      try {
        const result = await startNativeDrag(assetIds);
        if (result.status === "no_valid_files") {
          showToast(t.toasts.offlineCannotDrag);
        } else if (result.skipped_missing > 0) {
          showToast(
            t.toasts.draggedWithSkipped(
              result.dragged_count,
              result.skipped_missing
            )
          );
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memulai drag-out native"
        );
      } finally {
        internalDragActiveRef.current = false;
      }
    },
    [showToast, t]
  );

  const handleDragHint = useCallback(() => {
    showToast(t.toasts.dragHint);
  }, [showToast, t]);

  const handleRevealExplorer = useCallback(
    async (assetId: number) => {
      await revealInExplorer(assetId);
      if (!inDesktop) {
        showToast(t.toasts.desktopOnlyExplorer);
      }
    },
    [inDesktop, showToast, t]
  );

  const handleOpenDefaultApp = useCallback(
    async (assetId: number) => {
      await openDefaultApp(assetId);
      if (!inDesktop) {
        showToast(t.toasts.desktopOnlyOpen);
      }
    },
    [inDesktop, showToast, t]
  );

  const handleReextractAsset = useCallback(
    async (assetId: number) => {
      await reextractAsset(assetId);
      showToast(t.toasts.reextractScheduled);
    },
    [showToast, t]
  );

  const handleSetLutSpace = useCallback(
    async (assetId: number, space: LutSpace) => {
      const updated = await setLutSpace(assetId, space);
      setDetail(updated);
      setLutSampleVersion((v) => v + 1);
      await loadLibraryMeta();
      await runSearch(queryRef.current);
      showToast(
        t.toasts.lutSpaceUpdated(space === "log" ? "LOG" : "REC.709")
      );
    },
    [loadLibraryMeta, runSearch, showToast, t]
  );

  const handleSetAssetAsLutSample = useCallback(
    async (assetId: number, space: LutSpace) => {
      const resp = await setAssetAsLutSample(assetId, space);
      setSettings(resp.settings);
      setFfmpegStatus(resp.ffmpeg_status);
      setLutSampleVersion((v) => v + 1);
      showToast(
        t.toasts.samplePhotoUpdated(space === "log" ? "Log" : "Rec.709")
      );
    },
    [showToast, t]
  );

  const handleSaveSettings = useCallback(
    async (next: AppSettings) => {
      const resp = await saveSettings(next);
      setSettings(resp.settings);
      setFfmpegStatus(resp.ffmpeg_status);
      setTheme(resp.settings.theme);
      setLutSampleVersion((v) => v + 1);
      showToast(t.toasts.settingsSaved);
    },
    [showToast, t]
  );

  const handleRecheckFfmpeg = useCallback(
    async (ffmpegDirOrExe?: string | null) => {
      const resp = await recheckFfmpeg(ffmpegDirOrExe);
      setSettings(resp.settings);
      setFfmpegStatus(resp.ffmpeg_status);
      if (resp.ffmpeg_status.available) {
        showToast(
          t.toasts.ffmpegRecheckedOk(resp.ffmpeg_status.version ?? "FFmpeg")
        );
      } else {
        showToast(t.toasts.ffmpegRecheckedMissing);
      }
    },
    [showToast, t]
  );

  const handleUpdateLutSamplePath = useCallback(
    (path: string | null, space: LutSpace) => {
      const next: AppSettings = {
        ...settings,
        lut_sample_preset: path ? "custom" : "daylight",
        lut_sample_rec709_path:
          space === "rec709" ? path : settings.lut_sample_rec709_path,
        lut_sample_path: space === "rec709" ? path : settings.lut_sample_path,
        lut_sample_log_path:
          space === "log" ? path : settings.lut_sample_log_path,
      };
      void handleSaveSettings(next);
    },
    [handleSaveSettings, settings]
  );

  const handlePurgeCache = useCallback(async (): Promise<PurgeResult> => {
    const res = await purgeOrphanCache();
    const updatedStats = await getCacheStats();
    setCacheStats(updatedStats);
    return res;
  }, []);

  const handlePrioritize = useCallback((ids: number[]) => {
    void prioritizeThumbnails(ids).catch(() => {});
  }, []);

  const handleRefreshAfterTool = useCallback(
    async (message: string) => {
      await refreshAllViews();
      showToast(message);
    },
    [refreshAllViews, showToast]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      handleGlobalKeyDown(event, {
        isModalOpen: () =>
          quickLookId !== null ||
          settingsOpen ||
          onboardingOpen ||
          lutCompareOpen ||
          organizerOpen ||
          duplicatesOpen ||
          collectionModalOpen ||
          batchModalMode !== null,
        onFocusSearch: () => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        },
        onToggleQuickLook: () => {
          if (quickLookId !== null) {
            setQuickLookId(null);
            return;
          }
          if (selectedIds.length > 0) {
            setQuickLookId(selectedIds[0]);
          }
        },
        onNavigateGrid: (direction) => {
          if (assets.length === 0) return;
          const currentId = selectedIds[0];
          const idx = assets.findIndex((a) => a.id === currentId);
          let nextIdx = idx < 0 ? 0 : idx;
          if (direction === "right")
            nextIdx = Math.min(assets.length - 1, nextIdx + 1);
          if (direction === "left") nextIdx = Math.max(0, nextIdx - 1);
          if (direction === "down")
            nextIdx = Math.min(assets.length - 1, nextIdx + gridColumns);
          if (direction === "up") nextIdx = Math.max(0, nextIdx - gridColumns);
          const target = assets[nextIdx];
          if (target) {
            setSelectedIds([target.id]);
            setSelectionAnchorId(target.id);
          }
        },
        onFocusTagInput: () => {
          if (selectedIds.length >= 2) {
            setBatchModalMode("tag");
            return;
          }
          if (selectedIds.length === 1) {
            setInspectorOpen(true);
            window.setTimeout(() => tagInputRef.current?.focus(), 0);
          }
        },
        onToggleFavorite: () => {
          if (selectedAssets.length === 0) return;
          const nextFav = !selectedAssets.every((a) => a.is_favorite);
          void handleUpdateMeta(
            selectedAssets.map((a) => a.id),
            { is_favorite: nextFav }
          );
        },
        onSetRating: (rating) => {
          if (selectedIds.length === 0) return;
          void handleUpdateMeta(selectedIds, { rating });
        },
        onCopyFiles: () => {
          if (selectedIds.length > 0) {
            void handleCopyFiles(selectedIds);
          }
        },
        onCopyPath: () => {
          if (selectedAssets.length > 0) {
            void handleCopyPath(selectedAssets.map((a) => a.path).join("\n"));
          }
        },
        onRevealExplorer: () => {
          if (selectedIds.length === 1) {
            void handleRevealExplorer(selectedIds[0]);
          }
        },
        onSelectAll: () => {
          setSelectedIds(assets.map((a) => a.id));
        },
        onEscape: () => {
          if (quickLookId !== null) {
            setQuickLookId(null);
          } else if (lutCompareOpen) {
            setLutCompareOpen(false);
          } else if (organizerOpen) {
            setOrganizerOpen(false);
          } else if (duplicatesOpen) {
            setDuplicatesOpen(false);
          } else if (onboardingOpen) {
            setOnboardingOpen(false);
          } else if (batchModalMode !== null) {
            setBatchModalMode(null);
          } else if (collectionModalOpen) {
            setCollectionModalOpen(false);
          } else if (settingsOpen) {
            setSettingsOpen(false);
          } else if (selectedIds.length > 0) {
            setSelectedIds([]);
          }
        },
      });
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    assets,
    batchModalMode,
    collectionModalOpen,
    duplicatesOpen,
    gridColumns,
    handleCopyFiles,
    handleCopyPath,
    handleRevealExplorer,
    handleUpdateMeta,
    lutCompareOpen,
    onboardingOpen,
    organizerOpen,
    quickLookId,
    selectedAssets,
    selectedIds,
    settingsOpen,
  ]);

  return (
    <I18nContext.Provider value={{ lang, t }}>
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <TopBar
          theme={theme}
          language={lang}
          inDesktop={inDesktop}
          searchText={searchInput}
          searchInputRef={searchInputRef}
          activeTab={activeTab}
          viewMode={viewMode}
          fontSampleText={fontSampleText}
          fontSampleSize={fontSampleSize}
          cardSize={cardSize}
          hoverAudio={settings.hover_audio}
          filterBarOpen={filterBarOpen}
          activeFilterCount={activeFilterCount}
          inspectorOpen={inspectorOpen}
          onSearchChange={setSearchInput}
          onTabChange={handleTabChange}
          onViewModeChange={handleViewModeChange}
          onFontSampleTextChange={setFontSampleText}
          onFontSampleSizeChange={setFontSampleSize}
          onCardSizeChange={setCardSize}
          onToggleHoverAudio={handleToggleHoverAudio}
          onToggleLanguage={handleToggleLanguage}
          onToggleTheme={handleToggleTheme}
          onToggleFilterBar={() => setFilterBarOpen((o) => !o)}
          onToggleInspector={() => setInspectorOpen((o) => !o)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <Sidebar
            collapsed={sidebarCollapsed}
            activeScope={activeScope}
            activeFolderId={query.folder_id ?? null}
            activeCollectionId={query.collection_id ?? null}
            activeTagIds={query.tag_ids ?? []}
            activeRelPathPrefix={query.rel_path_prefix ?? null}
            activePackName={query.pack_name ?? null}
            activeKinds={query.kinds ?? []}
            totalAllAssets={totalAllAssets}
            facets={facets}
            categoryTree={categoryTree}
            folders={folders}
            collections={collections}
            tags={tags}
            indexProgress={indexProgress}
            busy={busy}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            onSelectScope={handleSelectScope}
            onSelectCategoryBranch={handleSelectCategoryBranch}
            onSelectPack={handleSelectPack}
            onSelectFolder={handleSelectFolder}
            onAddFolder={() => void handleAddFolder()}
            onRescanFolder={(id) => void handleRescanFolder(id)}
            onRemoveFolder={(id) => void handleRemoveFolder(id)}
            onSelectCollection={handleSelectCollection}
            onOpenCreateCollection={() => setCollectionModalOpen(true)}
            onDeleteCollection={(id) => void handleDeleteCollection(id)}
            onToggleTagFilter={handleToggleTagFilter}
            onOpenFolderBrowser={() => handleViewModeChange("folders")}
            onOpenOrganizer={() => setOrganizerOpen(true)}
            onOpenDuplicates={() => setDuplicatesOpen(true)}
          />

          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <h1 className="sr-only">{t.appHeading}</h1>

            <FilterBar
              open={filterBarOpen}
              hideFolderChip={viewMode === "folders"}
              query={query}
              tags={tags}
              totalResults={
                viewMode === "folders"
                  ? folderListing?.total_asset_count ?? totalAssets
                  : totalAssets
              }
              onPatchQuery={handlePatchQuery}
              onResetFilters={handleResetFilters}
            />

            {viewMode === "folders" && (
              <FolderPreviewView
                listing={folderListing}
                loading={folderLoading}
                errorMsg={folderError}
                hasFolders={folders.length > 0}
                hasDirectAssets={assets.length > 0}
                cardSize={cardSize}
                lutSamplePreset={settings.lut_sample_preset}
                lutSampleVersion={lutSampleVersion}
                onNavigateFolder={handleNavigateFolder}
                onOpenInGrid={handleOpenFolderInGrid}
                onRevealExplorer={(abs) => void handleRevealFolderExplorer(abs)}
                onRetry={() => void loadFolderChildrenView(folderPrefix, query)}
                onAddFolder={() => void handleAddFolder()}
                onResetFilters={handleResetFilters}
              />
            )}

            {(viewMode === "grid" || assets.length > 0) && (
              <AssetGrid
                assets={assets}
                total={totalAssets}
                loading={loading}
                loadingMore={loadingMore}
                hasMore={hasMore}
                errorMsg={errorMsg}
                hasFolders={folders.length > 0}
                selectedIds={selectedIds}
                cardSize={cardSize}
                fontSampleText={fontSampleText}
                fontSampleSize={fontSampleSize}
                ffmpegAvailable={ffmpegStatus.available}
                lutSamplePreset={settings.lut_sample_preset}
                lutSampleVersion={lutSampleVersion}
                onColumnsChange={setGridColumns}
                onSelectAsset={handleSelectAsset}
                onClearSelection={() => setSelectedIds([])}
                onOpenQuickLook={(asset) => setQuickLookId(asset.id)}
                onToggleFavorite={(asset) =>
                  void handleUpdateMeta([asset.id], {
                    is_favorite: !asset.is_favorite,
                  })
                }
                onStartNativeDrag={(ids) => void handleStartNativeDrag(ids)}
                onPrioritizeThumbnails={handlePrioritize}
                onLoadMore={() => void handleLoadMore()}
                onAddFolder={() => void handleAddFolder()}
                onOpenOnboarding={() => setOnboardingOpen(true)}
                onResetFilters={handleResetFilters}
                onRetry={() => void runSearch(query)}
                onCopyFontFamily={(fam) => showToast(t.toasts.fontCopied(fam))}
              />
            )}
          </main>

          {inspectorOpen && (
            <InspectorPanel
              selectedAssets={selectedAssets}
              detail={detail}
              loadingDetail={loadingDetail}
              allTags={tags}
              allCollections={collections}
              lutSamplePreset={settings.lut_sample_preset}
              lutSampleVersion={lutSampleVersion}
              tagInputRef={tagInputRef}
              onOpenQuickLook={(asset) => setQuickLookId(asset.id)}
              onOpenLutCompare={() => setLutCompareOpen(true)}
              onOpenDefaultApp={(id) => void handleOpenDefaultApp(id)}
              onRevealExplorer={(id) => void handleRevealExplorer(id)}
              onPreviewAssetFolder={handlePreviewAssetFolder}
              onCopyFiles={(ids) => void handleCopyFiles(ids)}
              onCopyPath={(p) => void handleCopyPath(p)}
              onReextractAsset={(id) => void handleReextractAsset(id)}
              onSetLutSpace={(id, space) => void handleSetLutSpace(id, space)}
              onSetAssetAsLutSample={(id, space) =>
                void handleSetAssetAsLutSample(id, space)
              }
              onStartNativeDrag={(ids) => void handleStartNativeDrag(ids)}
              onDragHint={handleDragHint}
              onSetRating={(ids, rating) =>
                void handleUpdateMeta(ids, { rating })
              }
              onToggleFavorite={(ids, nextFav) =>
                void handleUpdateMeta(ids, { is_favorite: nextFav })
              }
              onSaveNotes={(id, notes) =>
                void handleUpdateMeta([id], { notes })
              }
              onAttachTagByName={(ids, name) =>
                void handleAttachTagByName(ids, name)
              }
              onDetachTag={(ids, tagId) => void handleDetachTag(ids, tagId)}
              onToggleAssetCollection={(colId, assetId, attached) =>
                void handleToggleAssetCollection(colId, assetId, attached)
              }
              onSearchSimilarColor={(hex) => {
                setFilterBarOpen(true);
                handlePatchQuery({
                  color_hex: hex,
                  color_tolerance: 28,
                  sort_by: "color_distance",
                });
              }}
              onOpenBatchTagModal={() => setBatchModalMode("tag")}
            />
          )}
        </div>

        {externalDropHover && (
          <div
            aria-live="polite"
            className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-[var(--radius-panel)] border-2 border-dashed border-[var(--accent-ink)] bg-[var(--bg-canvas)]/90"
          >
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-4 text-center">
              <FolderPlus
                size={24}
                strokeWidth={1.5}
                className="text-[var(--accent-ink)]"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t.dropFolderTitle}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t.dropFolderSubtitle}
              </p>
            </div>
          </div>
        )}

        <BatchActionBar
          selectedCount={selectedIds.length}
          canCompareLuts={canCompareLuts}
          onOpenLutCompare={() => setLutCompareOpen(true)}
          onOpenTagModal={() => setBatchModalMode("tag")}
          onOpenCollectionModal={() => setBatchModalMode("collection")}
          onToggleFavorite={() => {
            const nextFav = !selectedAssets.every((a) => a.is_favorite);
            void handleUpdateMeta(selectedIds, { is_favorite: nextFav });
          }}
          onCopyFiles={() => void handleCopyFiles(selectedIds)}
          onStartDrag={() => void handleStartNativeDrag(selectedIds)}
          onDragHint={handleDragHint}
          onClearSelection={() => setSelectedIds([])}
        />

        <QuickLookModal
          asset={quickLookAsset}
          hasPrev={quickLookIndex > 0}
          hasNext={quickLookIndex >= 0 && quickLookIndex < assets.length - 1}
          lutSamplePreset={settings.lut_sample_preset}
          lutSampleRec709Path={settings.lut_sample_rec709_path}
          lutSampleLogPath={settings.lut_sample_log_path}
          lutSampleVersion={lutSampleVersion}
          fontSampleText={fontSampleText}
          onClose={() => setQuickLookId(null)}
          onPrev={() => {
            if (quickLookIndex > 0) {
              const prev = assets[quickLookIndex - 1];
              setQuickLookId(prev.id);
              setSelectedIds([prev.id]);
            }
          }}
          onNext={() => {
            if (quickLookIndex >= 0 && quickLookIndex < assets.length - 1) {
              const next = assets[quickLookIndex + 1];
              setQuickLookId(next.id);
              setSelectedIds([next.id]);
            }
          }}
          onToggleFavorite={(asset) =>
            void handleUpdateMeta([asset.id], {
              is_favorite: !asset.is_favorite,
            })
          }
          onOpenDefaultApp={(id) => void handleOpenDefaultApp(id)}
          onRevealExplorer={(id) => void handleRevealExplorer(id)}
          onUpdateLutSamplePath={handleUpdateLutSamplePath}
          onNotify={showToast}
        />

        <LutCompareModal
          open={lutCompareOpen}
          assets={selectedAssets}
          lutSamplePreset={settings.lut_sample_preset}
          lutSampleRec709Path={settings.lut_sample_rec709_path}
          lutSampleLogPath={settings.lut_sample_log_path}
          lutSampleVersion={lutSampleVersion}
          onClose={() => setLutCompareOpen(false)}
          onSetRating={(id, rating) => void handleUpdateMeta([id], { rating })}
          onToggleFavorite={(asset) =>
            void handleUpdateMeta([asset.id], {
              is_favorite: !asset.is_favorite,
            })
          }
        />

        <OnboardingModal
          open={onboardingOpen}
          busy={busy}
          onClose={() => setOnboardingOpen(false)}
          onScaffoldLibrary={handleScaffoldLibrary}
          onConnectExisting={handleConnectExistingFromOnboarding}
          onSkip={handleSkipOnboarding}
        />

        <OrganizerModal
          open={organizerOpen}
          folders={folders}
          onClose={() => setOrganizerOpen(false)}
          onCompleted={handleRefreshAfterTool}
        />

        <DuplicatesModal
          open={duplicatesOpen}
          onClose={() => setDuplicatesOpen(false)}
          onTrashed={handleRefreshAfterTool}
        />

        <SettingsModal
          open={settingsOpen}
          settings={settings}
          ffmpegStatus={ffmpegStatus}
          folders={folders}
          cacheStats={cacheStats}
          lutSampleVersion={lutSampleVersion}
          busy={busy}
          onClose={() => setSettingsOpen(false)}
          onSaveSettings={handleSaveSettings}
          onRecheckFfmpeg={handleRecheckFfmpeg}
          onAddFolder={() => void handleAddFolder()}
          onRescanFolder={(id) => void handleRescanFolder(id)}
          onRemoveFolder={(id) => void handleRemoveFolder(id)}
          onPurgeCache={handlePurgeCache}
          onOpenOnboarding={() => setOnboardingOpen(true)}
        />

        <CollectionModal
          open={collectionModalOpen}
          currentQuery={query}
          onClose={() => setCollectionModalOpen(false)}
          onCreate={(name, isSmart, qJson) =>
            void handleCreateCollection(name, isSmart, qJson)
          }
        />

        <BatchTagModal
          mode={batchModalMode}
          selectedCount={selectedIds.length}
          tags={tags}
          collections={collections}
          onClose={() => setBatchModalMode(null)}
          onAttachTag={(tagName) =>
            void handleAttachTagByName(selectedIds, tagName)
          }
          onAddToCollection={(colId) => void handleBatchAddToCollection(colId)}
        />

        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="fixed right-4 bottom-4 z-50 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-floating)]"
          >
            {toastMsg}
          </div>
        )}
      </div>
    </I18nContext.Provider>
  );
}
