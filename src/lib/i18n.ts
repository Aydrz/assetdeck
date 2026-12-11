import { createContext, useContext } from "react";
import type { AppLanguage, AssetKind, CategoryBranchKey, KindTabId } from "./types";

export interface I18nStrings {
  appHeading: string;
  browserPreviewBadge: string;
  searchLabel: string;
  searchPlaceholder: string;
  clearSearch: string;
  filterTypeNav: string;
  tabs: Record<KindTabId, string>;
  filterBtn: string;
  filterToggleAria: string;
  gridLabel: string;
  gridSliderAria: string;
  hoverPlay: string;
  hoverPlayAria: string;
  switchLight: string;
  switchDark: string;
  switchLanguageAria: string;
  hideInspector: string;
  showInspector: string;
  openSettingsAria: string;
  fontSampleLabel: string;
  fontSamplePlaceholder: string;
  fontSampleDefault: string;
  resetDefault: string;
  sizeLabel: string;

  sidebarNavAria: string;
  libraryHeading: string;
  expandSidebar: string;
  collapseSidebar: string;
  viewModeNavAria: string;
  viewModeGrid: string;
  viewModeFolders: string;
  openFolderBrowserTitle: string;
  folderBreadcrumbAria: string;
  upOneFolderAria: string;
  allFoldersCrumb: string;
  viewAllInGrid: string;
  folderExplorerBtn: string;
  folderSubfoldersBadge: (c: number) => string;
  folderFilesBadge: (c: number) => string;
  folderAssetsCount: (c: string) => string;
  folderMoreCount: (c: number) => string;
  emptyFolderTile: string;
  loadingFoldersLabel: string;
  folderEmptyTitle: string;
  folderEmptyBody: string;
  backToParentBtn: string;
  directFilesHeading: (c: string) => string;
  openFolderPreviewAria: (name: string) => string;
  viewFolderGridAria: (name: string) => string;
  revealFolderAria: (name: string) => string;
  previewAssetFolderBtn: string;
  previewAssetFolderAria: (folder: string) => string;
  metaFolder: string;
  scopeNavAria: string;
  scopeAll: string;
  scopeUntagged: string;
  scopeFavorites: string;
  scopeMissing: string;
  categoriesHeading: string;
  categoryLabels: Record<CategoryBranchKey, string>;
  packsHeading: string;
  toolsHeading: string;
  organizeLibrary: string;
  findDuplicates: string;
  watchedFoldersHeading: string;
  addShort: string;
  addFolderAria: string;
  noFoldersYet: string;
  rescanAria: string;
  rescanTitle: string;
  removeFolderAria: string;
  removeFolderTitle: string;
  indexStatusHeading: string;
  statusScanning: string;
  statusProcessing: string;
  statusReady: string;
  indexProgressAria: string;
  activeAssetsCount: (count: string) => string;
  collectionsHeading: string;
  createShort: string;
  createCollectionAria: string;
  noCollectionsYet: string;
  deleteCollectionAria: string;
  popularTagsHeading: string;
  noTagsYet: string;
  readOnlyFooter: string;

  filterSectionAria: string;
  colorLabel: string;
  colorFilterAria: (hex: string) => string;
  toleranceLabel: string;
  durationLabel: string;
  durationAll: string;
  durationShort: string;
  durationMedium: string;
  durationLong: string;
  durationExtended: string;
  durationChipShort: string;
  durationChipMedium: string;
  durationChipLong: string;
  durationChipExtended: string;
  orientationLabel: string;
  orientationAll: string;
  orientationLandscape: string;
  orientationPortrait: string;
  orientationSquare: string;
  orientation4k: string;
  orientationChip4k: string;
  ratingLabel: string;
  minRatingAria: (star: number) => string;
  statusLabel: string;
  statusAvailable: string;
  statusOffline: string;
  statusAll: string;
  statusChipOffline: string;
  statusChipAll: string;
  tagModeLabel: string;
  sortLabel: string;
  sortNewest: string;
  sortOldest: string;
  sortNameAsc: string;
  sortNameDesc: string;
  sortSizeDesc: string;
  sortRatingDesc: string;
  sortDurationDesc: string;
  sortRelevance: string;
  sortColor: string;
  resultsCount: (count: string) => string;
  removeFilterAria: (label: string) => string;
  resetFilters: string;
  subfolderChipPrefix: string;
  packChipPrefix: string;

  retryBtn: string;
  loadingAssetsAria: string;
  loadingAssetsLabel: string;
  emptyNoFolderTitle: string;
  emptyNoFolderBody: string;
  createStructuredBtn: string;
  addFolderBtn: string;
  emptyNoMatchTitle: string;
  emptyNoMatchBody: string;
  assetListAria: (total: number) => string;
  showingCount: (shown: string, total: string) => string;
  loadingShort: string;
  loadMoreBtn: string;

  offlineBadge: string;
  missingFileTitle: string;
  previewFailed: string;
  processingEllipsis: string;
  dominantColorTitle: (hex: string) => string;
  addFavoriteAria: (name: string) => string;
  removeFavoriteAria: (name: string) => string;
  renderingLut: string;
  renderingPreset: string;
  compareAction: string;
  compareBeforeAfterAria: (name: string) => string;
  setupFfmpegHint: string;
  creatingVideoPoster: string;
  videoPreviewUnavailable: string;
  ffmpegInactive: string;
  monoLabel: string;
  stereoLabel: string;
  audioLabel: string;
  playAudioAria: (name: string) => string;
  pauseAudioAria: (name: string) => string;
  waveformAria: (name: string) => string;
  copyFontAria: (family: string) => string;
  copiedShort: string;
  copyShort: string;

  inspectorAria: string;
  inspectorTitle: string;
  inspectorEmptyBody: string;
  shortcutsHeading: string;
  shortcutSearch: string;
  shortcutQuickLook: string;
  shortcutAddTag: string;
  shortcutFavorite: string;
  shortcutRating: string;
  shortcutCopyFiles: string;
  selectedCountTitle: (count: number) => string;
  totalSizeLabel: (size: string) => string;
  batchTagBtn: string;
  copyFilesBtn: string;
  favoriteBtn: string;
  dragOutBtn: string;
  compareWallBtn: (count: number) => string;
  openQuickLookAria: (name: string) => string;
  quickLookLabel: string;
  openFileBtn: string;
  explorerBtn: string;
  copyPathBtn: string;
  rescanAssetBtn: string;
  errorSectionTitle: string;
  lutSpaceHeading: string;
  lutSpaceHelp: string;
  setSampleRec709Btn: string;
  setSampleLogBtn: string;
  ratingGroupAria: string;
  rateStarAria: (star: number) => string;
  tagHeading: string;
  removeTagAria: (name: string) => string;
  addTagPlaceholder: string;
  addTagAria: string;
  notesHeading: string;
  savedShort: string;
  notesPlaceholder: string;
  techInfoHeading: string;
  metaKind: string;
  metaFormat: string;
  metaSize: string;
  metaDimensions: string;
  metaDuration: string;
  metaSampleRate: string;
  metaBpm: string;
  metaFontFamily: string;
  metaLutSize: string;
  metaColorSpace: string;
  metaPack: string;
  metaAlpha: string;
  metaAlphaYes: string;
  metaStatus: string;
  metaStatusError: string;
  kindNames: Record<AssetKind, string>;

  batchToolbarAria: string;
  selectedCompact: (count: number) => string;
  collectionShort: string;
  clearSelectionAria: string;
  batchTagDialogAria: string;
  batchCollectionDialogAria: string;
  batchTagTitle: (count: number) => string;
  batchCollectionTitle: (count: number) => string;
  closeDialogAria: string;
  tagNameLabel: string;
  tagNamePlaceholder: string;
  applyBtn: string;
  pickExistingTag: string;
  noManualCollections: string;
  assetsSuffix: (count: string) => string;

  createCollectionTitle: string;
  createCollectionDialogAria: string;
  closeCollectionAria: string;
  collectionNameLabel: string;
  collectionNamePlaceholder: string;
  manualCollectionTitle: string;
  manualCollectionDesc: string;
  smartCollectionTitle: string;
  smartCollectionDesc: string;
  cancelBtn: string;
  saveBtn: string;

  quickLookAria: (name: string) => string;
  prevAssetAria: string;
  nextAssetAria: string;
  toggleFavoriteAria: string;
  openShort: string;
  closePreviewAria: string;
  beforeLabel: string;
  afterLabel: string;
  splitLabel: string;
  splitSliderAria: string;
  intensityLabel: string;
  intensitySliderAria: string;
  sampleDaylight: string;
  sampleDusk: string;
  sampleCustom: string;
  changeSampleBtn: string;
  videoOfflineMessage: string;
  playShortAria: string;
  pauseShortAria: string;
  volumeAria: string;
  jumpPositionAria: (pct: number) => string;
  trimInLabel: string;
  trimOutLabel: string;
  trimLoopBtn: string;
  trimResetBtn: string;
  dragTrimBtn: string;
  copyTrimBtn: string;
  testTextLabel: string;
  copyNameBtn: string;
  nameCopiedBtn: string;
  zoomOutAria: string;
  zoomInAria: string;
  checkerboardBtn: string;

  settingsDialogAria: string;
  settingsTitle: string;
  closeSettingsAria: string;
  settingsSavedNotice: string;
  cachePurgedNotice: (count: number, size: string) => string;
  cacheCleanNotice: string;
  ffmpegSectionTitle: string;
  ffmpegDetected: string;
  ffmpegMissing: string;
  ffmpegPlaceholder: string;
  pickBinFolderBtn: string;
  pickFileBtn: string;
  recheckFfmpegBtn: string;
  ffmpegSourceLabels: Record<string, string>;
  lutSamplesHeading: string;
  samplePresetLabel: string;
  rec709SampleLabel: string;
  logSampleLabel: string;
  samplePlaceholder: string;
  pickPhotoBtn: string;
  cacheHeading: string;
  cacheProgressAria: string;
  cacheSummary: (thumbs: string, sprites: string) => string;
  cacheLimitLabel: string;
  cleaningShort: string;
  cleanCacheBtn: string;
  uiPrefsHeading: string;
  themeLabel: string;
  themeDark: string;
  themeLight: string;
  languageLabel: string;
  hoverAudioCheckbox: string;
  wizardSectionHeading: string;
  wizardSectionDesc: string;
  openWizardBtn: string;
  closeBtn: string;
  savingShort: string;
  saveSettingsBtn: string;

  onboardingDialogAria: string;
  onboardingTitle: string;
  onboardingSubtitle: string;
  onboardingStructuredTitle: string;
  onboardingStructuredDesc: string;
  onboardingBasePathLabel: string;
  onboardingBasePathPlaceholder: string;
  onboardingFolderNameLabel: string;
  onboardingFolderNamePlaceholder: string;
  pickBaseFolderBtn: string;
  createLibraryBtn: string;
  creatingLibraryBtn: string;
  onboardingExistingTitle: string;
  onboardingExistingDesc: string;
  connectExistingBtn: string;
  skipForNowBtn: string;

  compareWallDialogAria: string;
  compareWallTitle: (count: number) => string;
  compareSpaceAuto: string;
  holdPeekBefore: string;
  showingBefore: string;
  closeCompareAria: string;

  organizerDialogAria: string;
  organizerTitle: string;
  organizerTabPlan: string;
  organizerTabUndo: string;
  sourceFolderLabel: string;
  sourceFolderPlaceholder: string;
  targetRootLabel: string;
  targetRootPlaceholder: string;
  pickFolderBtn: string;
  modeLabel: string;
  modeCopySafe: string;
  modeMove: string;
  modeMoveNote: string;
  standardizeNamesLabel: string;
  standardizeNamesHint: string;
  previewDryRunBtn: string;
  scanningPlanBtn: string;
  planSummaryFiles: (count: string, size: string) => string;
  planSkippedCount: (count: string) => string;
  planEmptyTitle: string;
  planColSource: string;
  planColClass: string;
  planColTarget: string;
  collisionRenamedBadge: string;
  executeCopyBtn: (count: string) => string;
  executeMoveBtn: (count: string) => string;
  executingBtn: string;
  undoEmptyText: string;
  undoRevertedBadge: string;
  undoBatchBtn: string;
  undoingBtn: string;

  duplicatesDialogAria: string;
  duplicatesTitle: string;
  rescanDuplicatesBtn: string;
  scanningDuplicates: string;
  duplicatesEmptyTitle: string;
  duplicatesEmptyBody: string;
  reclaimableLabel: string;
  duplicatesSummary: (groups: string, copies: string, hashed: string) => string;
  autoSelectDuplicatesBtn: string;
  clearSelectedBtn: string;
  keepBadge: string;
  trashBadge: string;
  groupCopiesLabel: (count: number) => string;
  mustKeepOneHint: string;
  trashConfirmPrompt: (count: number, size: string) => string;
  sendToRecycleBinBtn: (count: number) => string;
  confirmRecycleBinBtn: string;
  movingToRecycleBin: string;

  dropFolderTitle: string;
  dropFolderSubtitle: string;

  toasts: {
    hoverOn: string;
    hoverOff: string;
    folderAdded: (label: string) => string;
    folderAddedPreview: (label: string) => string;
    foldersAddedCount: (count: number) => string;
    rescanDone: string;
    folderRemoved: string;
    tagAdded: (name: string) => string;
    collectionCreated: (name: string) => string;
    collectionDeleted: string;
    addedToCollection: (count: number) => string;
    filesCopied: (count: number) => string;
    noFilesToCopy: string;
    pathCopied: string;
    offlineCannotDrag: string;
    draggedWithSkipped: (dragged: number, skipped: number) => string;
    dragHint: string;
    desktopOnlyExplorer: string;
    desktopOnlyOpen: string;
    reextractScheduled: string;
    settingsSaved: string;
    fontCopied: (family: string) => string;
    lutSpaceUpdated: (space: string) => string;
    samplePhotoUpdated: (space: string) => string;
    ffmpegRecheckedOk: (ver: string) => string;
    ffmpegRecheckedMissing: string;
    libraryScaffolded: (label: string) => string;
    trimCopied: (duration: string) => string;
    trimDragReady: (duration: string) => string;
    trimDragHint: string;
    organizeDone: (succeeded: number, mode: string) => string;
    undoDone: (count: number) => string;
    duplicatesTrashed: (count: number, size: string) => string;
    syncPrefix: string;
    syncAdded: (n: number) => string;
    syncModified: (n: number) => string;
    syncMissing: (n: number) => string;
  };
}

const ID_STRINGS: I18nStrings = {
  appHeading: "Pustaka Aset AssetDeck",
  browserPreviewBadge: "Mode Pratinjau Browser",
  searchLabel: "Cari aset",
  searchPlaceholder: "Cari aset, tag, font",
  clearSearch: "Hapus kata pencarian",
  filterTypeNav: "Filter tipe aset",
  tabs: {
    all: "Semua",
    audio: "Audio",
    video: "Video",
    lut: "LUT",
    preset: "Preset",
    font: "Font",
    visual: "Gambar",
  },
  filterBtn: "Filter",
  filterToggleAria: "Tampilkan atau sembunyikan filter lanjutan",
  gridLabel: "Grid",
  gridSliderAria: "Ukuran kartu grid",
  hoverPlay: "Putar Hover",
  hoverPlayAria: "Aktifkan putar audio saat kursor diarahkan",
  switchLight: "Ganti ke mode terang",
  switchDark: "Ganti ke mode gelap",
  switchLanguageAria: "Ganti bahasa ke English",
  hideInspector: "Sembunyikan panel inspektor",
  showInspector: "Tampilkan panel inspektor",
  openSettingsAria: "Buka pengaturan aplikasi",
  fontSampleLabel: "Teks Sampel",
  fontSamplePlaceholder: "Ketik teks uji untuk semua font",
  fontSampleDefault: "Judul Kampanye 2026",
  resetDefault: "Bawaan",
  sizeLabel: "Ukuran",

  sidebarNavAria: "Navigasi pustaka",
  libraryHeading: "Pustaka",
  expandSidebar: "Bentangkan bilah sisi",
  collapseSidebar: "Lipat bilah sisi",
  viewModeNavAria: "Mode tampilan pustaka",
  viewModeGrid: "Grid",
  viewModeFolders: "Folder",
  openFolderBrowserTitle: "Buka pratinjau folder masing-masing aset",
  folderBreadcrumbAria: "Jejak navigasi folder",
  upOneFolderAria: "Naik ke folder induk",
  allFoldersCrumb: "Semua Folder",
  viewAllInGrid: "Buka di Grid",
  folderExplorerBtn: "Explorer",
  folderSubfoldersBadge: (c) => `${c} subfolder`,
  folderFilesBadge: (c) => `${c} berkas`,
  folderAssetsCount: (c) => `${c} aset`,
  folderMoreCount: (c) => `+${c} lainnya`,
  emptyFolderTile: "Folder kosong",
  loadingFoldersLabel: "Memuat pratinjau folder...",
  folderEmptyTitle: "Belum ada subfolder atau berkas langsung",
  folderEmptyBody:
    "Folder ini belum berisi berkas terindeks atau sedang tersaring oleh tab aktif.",
  backToParentBtn: "Naik ke Induk",
  directFilesHeading: (c) => `Berkas di folder ini (${c})`,
  openFolderPreviewAria: (name) => `Buka pratinjau folder ${name}`,
  viewFolderGridAria: (name) => `Tampilkan seluruh aset ${name} di Grid`,
  revealFolderAria: (name) => `Buka folder ${name} di Explorer`,
  previewAssetFolderBtn: "Preview Folder",
  previewAssetFolderAria: (folder) => `Buka pratinjau folder ${folder}`,
  metaFolder: "Folder",
  scopeNavAria: "Cakupan pustaka",
  scopeAll: "Semua Aset",
  scopeUntagged: "Belum Ditag",
  scopeFavorites: "Favorit",
  scopeMissing: "Luring",
  categoriesHeading: "Kategori & Folder",
  categoryLabels: {
    audio: "Audio",
    video: "Video",
    lut_preset: "LUT & Preset",
    font: "Font",
    image_design: "Gambar & Desain",
  },
  packsHeading: "Paket",
  toolsHeading: "Alat Pustaka",
  organizeLibrary: "Susun Pustaka",
  findDuplicates: "Cari Duplikat",
  watchedFoldersHeading: "Folder Pantauan",
  addShort: "Tambah",
  addFolderAria: "Tambah folder pantauan",
  noFoldersYet: "Belum ada folder terdaftar",
  rescanAria: "Pindai ulang",
  rescanTitle: "Pindai ulang",
  removeFolderAria: "Lepas folder",
  removeFolderTitle: "Lepas folder",
  indexStatusHeading: "Status Indeks",
  statusScanning: "Memindai",
  statusProcessing: "Proses",
  statusReady: "Siap",
  indexProgressAria: "Progres indeks aset",
  activeAssetsCount: (c) => `${c} aset aktif`,
  collectionsHeading: "Koleksi",
  createShort: "Buat",
  createCollectionAria: "Buat koleksi baru",
  noCollectionsYet: "Belum ada koleksi",
  deleteCollectionAria: "Hapus koleksi",
  popularTagsHeading: "Tag Populer",
  noTagsYet: "Belum ada tag",
  readOnlyFooter: "Indeks lokal baca-saja",

  filterSectionAria: "Filter dan pengurutan aset",
  colorLabel: "Warna",
  colorFilterAria: (hex) => `Filter warna ${hex}`,
  toleranceLabel: "Toleransi",
  durationLabel: "Durasi",
  durationAll: "Semua Durasi",
  durationShort: "Di bawah 5 detik",
  durationMedium: "5 hingga 30 detik",
  durationLong: "30 detik hingga 2 menit",
  durationExtended: "Di atas 2 menit",
  durationChipShort: "Durasi < 5 dtk",
  durationChipMedium: "Durasi 5-30 dtk",
  durationChipLong: "Durasi 30-120 dtk",
  durationChipExtended: "Durasi > 2 mnt",
  orientationLabel: "Orientasi",
  orientationAll: "Semua",
  orientationLandscape: "Lanskap",
  orientationPortrait: "Potret",
  orientationSquare: "Persegi",
  orientation4k: "4K ke atas",
  orientationChip4k: "Resolusi 4K",
  ratingLabel: "Rating",
  minRatingAria: (star) => `Minimal rating ${star} bintang`,
  statusLabel: "Status",
  statusAvailable: "Tersedia",
  statusOffline: "Luring",
  statusAll: "Semua",
  statusChipOffline: "Status Luring",
  statusChipAll: "Semua Status",
  tagModeLabel: "Mode Tag",
  sortLabel: "Urutkan",
  sortNewest: "Terbaru",
  sortOldest: "Terlama",
  sortNameAsc: "Nama A ke Z",
  sortNameDesc: "Nama Z ke A",
  sortSizeDesc: "Ukuran Terbesar",
  sortRatingDesc: "Rating Tertinggi",
  sortDurationDesc: "Durasi Terpanjang",
  sortRelevance: "Relevansi",
  sortColor: "Kemiripan Warna",
  resultsCount: (c) => `${c} hasil`,
  removeFilterAria: (label) => `Hapus filter ${label}`,
  resetFilters: "Reset Filter",
  subfolderChipPrefix: "Folder",
  packChipPrefix: "Paket",

  retryBtn: "Coba Lagi",
  loadingAssetsAria: "Memuat pustaka aset",
  loadingAssetsLabel: "Memuat daftar aset lokal",
  emptyNoFolderTitle: "Belum ada folder pantauan",
  emptyNoFolderBody:
    "Buat pustaka terstruktur baru atau hubungkan folder aset yang sudah ada tanpa mengubah berkas asli.",
  createStructuredBtn: "Buat Pustaka",
  addFolderBtn: "Tambah Folder",
  emptyNoMatchTitle: "Tidak ada aset yang cocok",
  emptyNoMatchBody:
    "Ubah kata pencarian atau bersihkan filter aktif untuk melihat seluruh isi pustaka.",
  assetListAria: (total) => `Daftar aset (${total} item)`,
  showingCount: (shown, total) => `Menampilkan ${shown} dari ${total} aset`,
  loadingShort: "Memuat",
  loadMoreBtn: "Muat Lagi",

  offlineBadge: "Luring",
  missingFileTitle: "Berkas tidak ditemukan di disk",
  previewFailed: "Gagal memuat pratinjau",
  processingEllipsis: "Memproses...",
  dominantColorTitle: (hex) => `Warna dominan ${hex}`,
  addFavoriteAria: (name) => `Tandai ${name} sebagai favorit`,
  removeFavoriteAria: (name) => `Hapus ${name} dari favorit`,
  renderingLut: "Merender LUT...",
  renderingPreset: "Merender Preset...",
  compareAction: "Bandingkan",
  compareBeforeAfterAria: (name) => `Bandingkan Sebelum dan Sesudah untuk ${name}`,
  setupFfmpegHint: "Atur FFmpeg di Pengaturan",
  creatingVideoPoster: "Membuat poster video...",
  videoPreviewUnavailable: "Pratinjau video belum tersedia",
  ffmpegInactive: "FFmpeg tidak aktif",
  monoLabel: "Mono",
  stereoLabel: "Stereo",
  audioLabel: "Audio",
  playAudioAria: (name) => `Putar pratinjau ${name}`,
  pauseAudioAria: (name) => `Jeda ${name}`,
  waveformAria: (name) => `Gelombang audio ${name}`,
  copyFontAria: (family) => `Salin nama font ${family}`,
  copiedShort: "Disalin",
  copyShort: "Salin",

  inspectorAria: "Inspektor aset",
  inspectorTitle: "Inspektor Aset",
  inspectorEmptyBody:
    "Pilih satu aset di grid untuk melihat metadata teknis, palet warna dominan, tag, dan catatan.",
  shortcutsHeading: "Pintasan Cepat",
  shortcutSearch: "Cari Aset",
  shortcutQuickLook: "Pratinjau Penuh",
  shortcutAddTag: "Tambah Tag",
  shortcutFavorite: "Favorit",
  shortcutRating: "Rating",
  shortcutCopyFiles: "Salin File",
  selectedCountTitle: (c) => `${c} aset terpilih`,
  totalSizeLabel: (size) => `Total ukuran ${size}`,
  batchTagBtn: "Tag Massal",
  copyFilesBtn: "Salin File",
  favoriteBtn: "Favorit",
  dragOutBtn: "Seret Keluar",
  compareWallBtn: (c) => `Bandingkan (${c})`,
  openQuickLookAria: (name) => `Buka pratinjau penuh untuk ${name}`,
  quickLookLabel: "Quick Look",
  openFileBtn: "Buka File",
  explorerBtn: "Explorer",
  copyPathBtn: "Salin Jalur",
  rescanAssetBtn: "Pindai Ulang",
  errorSectionTitle: "Gagal Membaca Aset",
  lutSpaceHeading: "Ruang Warna LUT",
  lutSpaceHelp: "Pilih ruang warna input agar foto sampel LUT sesuai.",
  setSampleRec709Btn: "Jadikan Sampel Rec.709",
  setSampleLogBtn: "Jadikan Sampel Log",
  ratingGroupAria: "Rating bintang",
  rateStarAria: (s) => `Beri rating ${s} bintang`,
  tagHeading: "Tag",
  removeTagAria: (name) => `Lepas tag ${name}`,
  addTagPlaceholder: "Tambah tag baru",
  addTagAria: "Tambahkan tag",
  notesHeading: "Catatan",
  savedShort: "Tersimpan",
  notesPlaceholder: "Tulis catatan produksi atau kata kunci",
  techInfoHeading: "Info Teknis",
  metaKind: "Jenis",
  metaFormat: "Format",
  metaSize: "Ukuran",
  metaDimensions: "Dimensi",
  metaDuration: "Durasi",
  metaSampleRate: "Sample Rate",
  metaBpm: "Tempo",
  metaFontFamily: "Keluarga Font",
  metaLutSize: "Ukuran LUT",
  metaColorSpace: "Ruang Warna",
  metaPack: "Paket",
  metaAlpha: "Kanal Alpha",
  metaAlphaYes: "Ya (Alpha)",
  metaStatus: "Status",
  metaStatusError: "Galat",
  kindNames: {
    image: "Gambar",
    vector: "Vektor",
    raw: "RAW",
    psd: "PSD",
    audio: "Audio",
    video: "Video",
    lut: "LUT",
    preset: "Preset",
    font: "Font",
  },

  batchToolbarAria: "Aksi massal untuk aset terpilih",
  selectedCompact: (c) => `${c} terpilih`,
  collectionShort: "Koleksi",
  clearSelectionAria: "Batalkan seleksi massal",
  batchTagDialogAria: "Tambah tag massal",
  batchCollectionDialogAria: "Masukkan ke koleksi",
  batchTagTitle: (c) => `Tag Massal (${c} aset)`,
  batchCollectionTitle: (c) => `Tambah ke Koleksi (${c} aset)`,
  closeDialogAria: "Tutup dialog",
  tagNameLabel: "Nama Tag",
  tagNamePlaceholder: "Ketik nama tag",
  applyBtn: "Terapkan",
  pickExistingTag: "Pilih dari tag yang ada",
  noManualCollections:
    "Belum ada koleksi manual. Buat koleksi baru melalui bilah sisi.",
  assetsSuffix: (c) => `${c} aset`,

  createCollectionTitle: "Buat Koleksi",
  createCollectionDialogAria: "Buat koleksi baru",
  closeCollectionAria: "Tutup dialog koleksi",
  collectionNameLabel: "Nama Koleksi",
  collectionNamePlaceholder: "Contoh: SFX Transisi Klien",
  manualCollectionTitle: "Koleksi Manual",
  manualCollectionDesc: "Kelompokkan aset pilihan secara manual",
  smartCollectionTitle: "Koleksi Pintar",
  smartCollectionDesc: "Simpan filter aktif sebagai daftar otomatis",
  cancelBtn: "Batal",
  saveBtn: "Simpan",

  quickLookAria: (name) => `Pratinjau ${name}`,
  prevAssetAria: "Aset sebelumnya",
  nextAssetAria: "Aset berikutnya",
  toggleFavoriteAria: "Ubah status favorit",
  openShort: "Buka",
  closePreviewAria: "Tutup pratinjau",
  beforeLabel: "Sebelum",
  afterLabel: "Sesudah",
  splitLabel: "Pembelah",
  splitSliderAria: "Posisi pembelah Sebelum dan Sesudah",
  intensityLabel: "Intensitas",
  intensitySliderAria: "Intensitas LUT",
  sampleDaylight: "Siang",
  sampleDusk: "Senja",
  sampleCustom: "Kustom",
  changeSampleBtn: "Ganti Sampel",
  videoOfflineMessage:
    "Berkas video sedang luring. Sambungkan drive sumber untuk memutarnya.",
  playShortAria: "Putar audio",
  pauseShortAria: "Jeda audio",
  volumeAria: "Volume pemutar audio",
  jumpPositionAria: (pct) => `Lompat ke posisi ${pct}%`,
  trimInLabel: "Masuk",
  trimOutLabel: "Keluar",
  trimLoopBtn: "Ulang Potongan",
  trimResetBtn: "Reset",
  dragTrimBtn: "Seret Potongan",
  copyTrimBtn: "Salin Potongan",
  testTextLabel: "Teks Uji",
  copyNameBtn: "Salin Nama",
  nameCopiedBtn: "Nama Disalin",
  zoomOutAria: "Perkecil pratinjau",
  zoomInAria: "Perbesar pratinjau",
  checkerboardBtn: "Papan Catur",

  settingsDialogAria: "Pengaturan AssetDeck",
  settingsTitle: "Pengaturan",
  closeSettingsAria: "Tutup pengaturan",
  settingsSavedNotice: "Pengaturan tersimpan",
  cachePurgedNotice: (count, size) =>
    `Cache dibersihkan: ${count} berkas (${size})`,
  cacheCleanNotice: "Tidak ada cache yatim tersisa",
  ffmpegSectionTitle: "Diagnostik FFmpeg",
  ffmpegDetected: "FFmpeg terdeteksi",
  ffmpegMissing: "FFmpeg belum terdeteksi",
  ffmpegPlaceholder: "Deteksi otomatis dari PATH atau folder bin",
  pickBinFolderBtn: "Pilih Folder bin/",
  pickFileBtn: "Pilih File",
  recheckFfmpegBtn: "Cek Ulang",
  ffmpegSourceLabels: {
    custom: "Jalur Kustom",
    local_bin: "Folder bin/ Lokal",
    path: "Sistem PATH",
  },
  lutSamplesHeading: "Foto Sampel LUT & Preset",
  samplePresetLabel: "Preset Foto",
  rec709SampleLabel: "Foto Sampel Rec.709",
  logSampleLabel: "Foto Sampel Log",
  samplePlaceholder: "Gunakan foto sampel bawaan",
  pickPhotoBtn: "Pilih Foto",
  cacheHeading: "Cache Thumbnail & Sprite",
  cacheProgressAria: "Penggunaan ruang cache",
  cacheSummary: (thumbs, sprites) =>
    `${thumbs} thumbnail, ${sprites} sprite video`,
  cacheLimitLabel: "Batas (MB)",
  cleaningShort: "Membersihkan",
  cleanCacheBtn: "Bersihkan Cache",
  uiPrefsHeading: "Preferensi Antarmuka",
  themeLabel: "Tema",
  themeDark: "Gelap",
  themeLight: "Terang",
  languageLabel: "Bahasa",
  hoverAudioCheckbox: "Putar audio saat hover",
  wizardSectionHeading: "Pustaka Terstruktur",
  wizardSectionDesc:
    "Buat folder induk rapi atau hubungkan folder aset lama kapan saja.",
  openWizardBtn: "Buka Wizard Pustaka",
  closeBtn: "Tutup",
  savingShort: "Menyimpan",
  saveSettingsBtn: "Simpan Pengaturan",

  onboardingDialogAria: "Wizard Pustaka AssetDeck",
  onboardingTitle: "Siapkan Pustaka Aset",
  onboardingSubtitle:
    "Pilih cara memulai pustaka lokal Anda. Semua berkas asli tetap aman di disk.",
  onboardingStructuredTitle: "Buat Pustaka Terstruktur",
  onboardingStructuredDesc:
    "Buat 5 folder kategori bernomor otomatis dan langsung pantau perubahan.",
  onboardingBasePathLabel: "Lokasi Folder Induk",
  onboardingBasePathPlaceholder: "Pilih folder tujuan di disk",
  onboardingFolderNameLabel: "Nama Pustaka",
  onboardingFolderNamePlaceholder: "AssetDeck Library",
  pickBaseFolderBtn: "Pilih Lokasi",
  createLibraryBtn: "Buat Pustaka",
  creatingLibraryBtn: "Membuat...",
  onboardingExistingTitle: "Hubungkan Folder Lama",
  onboardingExistingDesc:
    "Indeks folder aset yang sudah ada secara baca-saja tanpa memindahkan satu berkas pun.",
  connectExistingBtn: "Hubungkan Folder",
  skipForNowBtn: "Nanti Saja",

  compareWallDialogAria: "Dinding Perbandingan LUT dan Preset",
  compareWallTitle: (c) => `Bandingkan LUT & Preset (${c})`,
  compareSpaceAuto: "Otomatis",
  holdPeekBefore: "Tahan: Sebelum",
  showingBefore: "Menampilkan Sebelum",
  closeCompareAria: "Tutup dinding perbandingan",

  organizerDialogAria: "Susun Pustaka dan Seragamkan Nama",
  organizerTitle: "Susun Pustaka",
  organizerTabPlan: "Pratinjau & Susun",
  organizerTabUndo: "Riwayat Undo",
  sourceFolderLabel: "Folder Sumber",
  sourceFolderPlaceholder: "Pilih folder berantakan untuk dirapikan",
  targetRootLabel: "Pustaka Tujuan",
  targetRootPlaceholder: "Pilih folder induk pustaka tujuan",
  pickFolderBtn: "Pilih Folder",
  modeLabel: "Mode Operasi",
  modeCopySafe: "Salin (Aman)",
  modeMove: "Pindah",
  modeMoveNote: "Berkas sumber dipindahkan dan riwayat Undo dicatat otomatis.",
  standardizeNamesLabel: "Seragamkan Nama",
  standardizeNamesHint: "Contoh: LUT-LOG_Pack_Nama.cube, SFX_Nama.wav",
  previewDryRunBtn: "Pratinjau Dry-Run",
  scanningPlanBtn: "Memindai...",
  planSummaryFiles: (count, size) => `${count} berkas siap (${size})`,
  planSkippedCount: (count) => `${count} dilewati`,
  planEmptyTitle: "Belum ada pratinjau. Pilih folder sumber dan tujuan, lalu klik Pratinjau Dry-Run.",
  planColSource: "Asal",
  planColClass: "Klasifikasi",
  planColTarget: "Subfolder & Nama Baru",
  collisionRenamedBadge: "Hindari Bentrok",
  executeCopyBtn: (count) => `Jalankan Salin (${count})`,
  executeMoveBtn: (count) => `Jalankan Pindah (${count})`,
  executingBtn: "Menjalankan...",
  undoEmptyText: "Belum ada riwayat penyusunan yang tercatat.",
  undoRevertedBadge: "Sudah Dibatalkan",
  undoBatchBtn: "Batalkan Batch",
  undoingBtn: "Membatalkan...",

  duplicatesDialogAria: "Pencari Duplikat Cerdas",
  duplicatesTitle: "Cari Duplikat",
  rescanDuplicatesBtn: "Pindai Ulang",
  scanningDuplicates: "Memeriksa hash BLAKE3...",
  duplicatesEmptyTitle: "Tidak ada berkas duplikat",
  duplicatesEmptyBody: "Seluruh aset terindeks di pustaka Anda memiliki isi unik.",
  reclaimableLabel: "Ruang Dapat Dihemat",
  duplicatesSummary: (groups, copies, hashed) =>
    `${groups} grup, ${copies} salinan berlebih (${hashed} berkas diperiksa)`,
  autoSelectDuplicatesBtn: "Pilih Duplikat",
  clearSelectedBtn: "Bersihkan Pilihan",
  keepBadge: "Simpan",
  trashBadge: "Buang",
  groupCopiesLabel: (c) => `${c} salinan`,
  mustKeepOneHint: "Minimal 1 salinan per grup harus tetap disimpan.",
  trashConfirmPrompt: (count, size) =>
    `Kirim ${count} duplikat (${size}) ke Recycle Bin Windows. Berkas masih dapat dipulihkan dari Recycle Bin.`,
  sendToRecycleBinBtn: (c) => `Kirim ke Recycle Bin (${c})`,
  confirmRecycleBinBtn: "Konfirmasi Recycle Bin",
  movingToRecycleBin: "Mengirim...",

  dropFolderTitle: "Lepaskan folder untuk menambahkannya ke pustaka",
  dropFolderSubtitle: "Berkas sumber tidak disalin atau dipindahkan",

  toasts: {
    hoverOn: "Putar hover aktif",
    hoverOff: "Putar hover dimatikan",
    folderAdded: (label) => `Folder ${label} ditambahkan`,
    folderAddedPreview: (label) => `Folder ${label} ditambahkan (pratinjau)`,
    foldersAddedCount: (c) => `${c} folder pantauan ditambahkan`,
    rescanDone: "Pemindaian ulang selesai",
    folderRemoved: "Folder dilepas dari indeks",
    tagAdded: (name) => `Tag #${name} ditambahkan`,
    collectionCreated: (name) => `Koleksi ${name} dibuat`,
    collectionDeleted: "Koleksi dihapus",
    addedToCollection: (c) => `${c} aset masuk ke koleksi`,
    filesCopied: (c) => `${c} berkas disalin ke clipboard`,
    noFilesToCopy: "Tidak ada berkas tersedia untuk disalin",
    pathCopied: "Jalur berkas disalin",
    offlineCannotDrag: "Berkas luring tidak dapat diseret keluar",
    draggedWithSkipped: (d, s) =>
      `${d} berkas diseret (${s} luring dilewati)`,
    dragHint: "Tahan dan seret tombol ini atau kartu aset ke aplikasi target",
    desktopOnlyExplorer: "Explorer native aktif di aplikasi desktop",
    desktopOnlyOpen: "Buka aplikasi bawaan aktif di aplikasi desktop",
    reextractScheduled: "Ekstraksi ulang dijadwalkan",
    settingsSaved: "Pengaturan tersimpan",
    fontCopied: (fam) => `Font ${fam} disalin`,
    lutSpaceUpdated: (space) => `Ruang warna LUT diubah ke ${space}`,
    samplePhotoUpdated: (space) => `Foto sampel ${space} diperbarui`,
    ffmpegRecheckedOk: (ver) => `FFmpeg siap: ${ver}`,
    ffmpegRecheckedMissing: "FFmpeg belum ditemukan di jalur tersebut",
    libraryScaffolded: (label) => `Pustaka ${label} siap digunakan`,
    trimCopied: (dur) => `Potongan audio (${dur}) disalin ke clipboard`,
    trimDragReady: (dur) => `Potongan audio (${dur}) siap diseret`,
    trimDragHint: "Tahan dan seret tombol ini untuk menempel potongan WAV",
    organizeDone: (n, mode) => `${n} berkas selesai di${mode}`,
    undoDone: (n) => `${n} berkas dikembalikan seperti semula`,
    duplicatesTrashed: (n, size) =>
      `${n} duplikat dikirim ke Recycle Bin (${size})`,
    syncPrefix: "Sinkron folder:",
    syncAdded: (n) => `+${n} baru`,
    syncModified: (n) => `${n} diubah`,
    syncMissing: (n) => `${n} luring`,
  },
};

const EN_STRINGS: I18nStrings = {
  appHeading: "AssetDeck Asset Library",
  browserPreviewBadge: "Browser Preview Mode",
  searchLabel: "Search assets",
  searchPlaceholder: "Search assets, tags, fonts",
  clearSearch: "Clear search query",
  filterTypeNav: "Filter asset type",
  tabs: {
    all: "All",
    audio: "Audio",
    video: "Video",
    lut: "LUT",
    preset: "Presets",
    font: "Fonts",
    visual: "Images",
  },
  filterBtn: "Filters",
  filterToggleAria: "Show or hide advanced filters",
  gridLabel: "Grid",
  gridSliderAria: "Grid card size",
  hoverPlay: "Hover Play",
  hoverPlayAria: "Play audio on waveform hover",
  switchLight: "Switch to light mode",
  switchDark: "Switch to dark mode",
  switchLanguageAria: "Switch language to Bahasa Indonesia",
  hideInspector: "Hide inspector panel",
  showInspector: "Show inspector panel",
  openSettingsAria: "Open app settings",
  fontSampleLabel: "Sample Text",
  fontSamplePlaceholder: "Type preview text for all fonts",
  fontSampleDefault: "Campaign Headline 2026",
  resetDefault: "Default",
  sizeLabel: "Size",

  sidebarNavAria: "Library navigation",
  libraryHeading: "Library",
  expandSidebar: "Expand sidebar",
  collapseSidebar: "Collapse sidebar",
  viewModeNavAria: "Library view mode",
  viewModeGrid: "Grid",
  viewModeFolders: "Folders",
  openFolderBrowserTitle: "Open folder preview for each asset category",
  folderBreadcrumbAria: "Folder navigation breadcrumb",
  upOneFolderAria: "Go up to parent folder",
  allFoldersCrumb: "All Folders",
  viewAllInGrid: "Open in Grid",
  folderExplorerBtn: "Explorer",
  folderSubfoldersBadge: (c) => (c === 1 ? "1 subfolder" : `${c} subfolders`),
  folderFilesBadge: (c) => (c === 1 ? "1 file" : `${c} files`),
  folderAssetsCount: (c) => `${c} assets`,
  folderMoreCount: (c) => `+${c} more`,
  emptyFolderTile: "Empty folder",
  loadingFoldersLabel: "Loading folder previews...",
  folderEmptyTitle: "No subfolders or direct files here",
  folderEmptyBody:
    "This folder has no indexed assets yet or is filtered out by the active tab.",
  backToParentBtn: "Up to Parent",
  directFilesHeading: (c) => `Direct files in this folder (${c})`,
  openFolderPreviewAria: (name) => `Open preview for folder ${name}`,
  viewFolderGridAria: (name) => `View all assets in ${name} in Grid`,
  revealFolderAria: (name) => `Open folder ${name} in Explorer`,
  previewAssetFolderBtn: "Preview Folder",
  previewAssetFolderAria: (folder) => `Preview folder ${folder}`,
  metaFolder: "Folder",
  scopeNavAria: "Library scope",
  scopeAll: "All Assets",
  scopeUntagged: "Untagged",
  scopeFavorites: "Favorites",
  scopeMissing: "Offline",
  categoriesHeading: "Categories & Folders",
  categoryLabels: {
    audio: "Audio",
    video: "Video",
    lut_preset: "LUT & Presets",
    font: "Fonts",
    image_design: "Images & Design",
  },
  packsHeading: "Packs",
  toolsHeading: "Library Tools",
  organizeLibrary: "Organize Library",
  findDuplicates: "Find Duplicates",
  watchedFoldersHeading: "Watched Folders",
  addShort: "Add",
  addFolderAria: "Add watched folder",
  noFoldersYet: "No folders added yet",
  rescanAria: "Rescan",
  rescanTitle: "Rescan",
  removeFolderAria: "Remove folder",
  removeFolderTitle: "Remove folder",
  indexStatusHeading: "Index Status",
  statusScanning: "Scanning",
  statusProcessing: "Working",
  statusReady: "Ready",
  indexProgressAria: "Asset indexing progress",
  activeAssetsCount: (c) => `${c} active assets`,
  collectionsHeading: "Collections",
  createShort: "New",
  createCollectionAria: "Create new collection",
  noCollectionsYet: "No collections yet",
  deleteCollectionAria: "Delete collection",
  popularTagsHeading: "Popular Tags",
  noTagsYet: "No tags yet",
  readOnlyFooter: "Read-only local index",

  filterSectionAria: "Asset filters and sorting",
  colorLabel: "Color",
  colorFilterAria: (hex) => `Filter color ${hex}`,
  toleranceLabel: "Tolerance",
  durationLabel: "Duration",
  durationAll: "All Durations",
  durationShort: "Under 5 seconds",
  durationMedium: "5 to 30 seconds",
  durationLong: "30 seconds to 2 minutes",
  durationExtended: "Over 2 minutes",
  durationChipShort: "Duration < 5s",
  durationChipMedium: "Duration 5-30s",
  durationChipLong: "Duration 30-120s",
  durationChipExtended: "Duration > 2m",
  orientationLabel: "Orientation",
  orientationAll: "All",
  orientationLandscape: "Landscape",
  orientationPortrait: "Portrait",
  orientationSquare: "Square",
  orientation4k: "4K and above",
  orientationChip4k: "4K Resolution",
  ratingLabel: "Rating",
  minRatingAria: (star) => `Minimum rating ${star} stars`,
  statusLabel: "Status",
  statusAvailable: "Available",
  statusOffline: "Offline",
  statusAll: "All",
  statusChipOffline: "Status Offline",
  statusChipAll: "All Statuses",
  tagModeLabel: "Tag Mode",
  sortLabel: "Sort",
  sortNewest: "Newest",
  sortOldest: "Oldest",
  sortNameAsc: "Name A to Z",
  sortNameDesc: "Name Z to A",
  sortSizeDesc: "Largest Size",
  sortRatingDesc: "Highest Rating",
  sortDurationDesc: "Longest Duration",
  sortRelevance: "Relevance",
  sortColor: "Color Similarity",
  resultsCount: (c) => `${c} results`,
  removeFilterAria: (label) => `Remove filter ${label}`,
  resetFilters: "Reset Filters",
  subfolderChipPrefix: "Folder",
  packChipPrefix: "Pack",

  retryBtn: "Try Again",
  loadingAssetsAria: "Loading asset library",
  loadingAssetsLabel: "Loading local asset list",
  emptyNoFolderTitle: "No watched folders yet",
  emptyNoFolderBody:
    "Create a structured library or connect an existing folder without modifying original files.",
  createStructuredBtn: "Create Library",
  addFolderBtn: "Add Folder",
  emptyNoMatchTitle: "No matching assets",
  emptyNoMatchBody:
    "Change your search terms or clear active filters to view the full library.",
  assetListAria: (total) => `Asset list (${total} items)`,
  showingCount: (shown, total) => `Showing ${shown} of ${total} assets`,
  loadingShort: "Loading",
  loadMoreBtn: "Load More",

  offlineBadge: "Offline",
  missingFileTitle: "File not found on disk",
  previewFailed: "Preview failed",
  processingEllipsis: "Processing...",
  dominantColorTitle: (hex) => `Dominant color ${hex}`,
  addFavoriteAria: (name) => `Mark ${name} as favorite`,
  removeFavoriteAria: (name) => `Remove ${name} from favorites`,
  renderingLut: "Rendering LUT...",
  renderingPreset: "Rendering Preset...",
  compareAction: "Compare",
  compareBeforeAfterAria: (name) => `Compare Before and After for ${name}`,
  setupFfmpegHint: "Set up FFmpeg in Settings",
  creatingVideoPoster: "Generating video poster...",
  videoPreviewUnavailable: "Video preview unavailable",
  ffmpegInactive: "FFmpeg inactive",
  monoLabel: "Mono",
  stereoLabel: "Stereo",
  audioLabel: "Audio",
  playAudioAria: (name) => `Play preview for ${name}`,
  pauseAudioAria: (name) => `Pause ${name}`,
  waveformAria: (name) => `Audio waveform ${name}`,
  copyFontAria: (family) => `Copy font name ${family}`,
  copiedShort: "Copied",
  copyShort: "Copy",

  inspectorAria: "Asset inspector",
  inspectorTitle: "Asset Inspector",
  inspectorEmptyBody:
    "Select an asset in the grid to inspect technical metadata, dominant colors, tags, and notes.",
  shortcutsHeading: "Keyboard Shortcuts",
  shortcutSearch: "Search Assets",
  shortcutQuickLook: "Quick Look",
  shortcutAddTag: "Add Tag",
  shortcutFavorite: "Favorite",
  shortcutRating: "Rating",
  shortcutCopyFiles: "Copy Files",
  selectedCountTitle: (c) => `${c} assets selected`,
  totalSizeLabel: (size) => `Total size ${size}`,
  batchTagBtn: "Batch Tag",
  copyFilesBtn: "Copy Files",
  favoriteBtn: "Favorite",
  dragOutBtn: "Drag Out",
  compareWallBtn: (c) => `Compare (${c})`,
  openQuickLookAria: (name) => `Open full preview for ${name}`,
  quickLookLabel: "Quick Look",
  openFileBtn: "Open File",
  explorerBtn: "Explorer",
  copyPathBtn: "Copy Path",
  rescanAssetBtn: "Rescan Asset",
  errorSectionTitle: "Extraction Error",
  lutSpaceHeading: "LUT Color Space",
  lutSpaceHelp: "Choose input space to render on the matching sample photo.",
  setSampleRec709Btn: "Use as Rec.709 Sample",
  setSampleLogBtn: "Use as Log Sample",
  ratingGroupAria: "Star rating",
  rateStarAria: (s) => `Rate ${s} stars`,
  tagHeading: "Tags",
  removeTagAria: (name) => `Remove tag ${name}`,
  addTagPlaceholder: "Add new tag",
  addTagAria: "Add tag",
  notesHeading: "Notes",
  savedShort: "Saved",
  notesPlaceholder: "Write production notes or keywords",
  techInfoHeading: "Technical Info",
  metaKind: "Kind",
  metaFormat: "Format",
  metaSize: "Size",
  metaDimensions: "Dimensions",
  metaDuration: "Duration",
  metaSampleRate: "Sample Rate",
  metaBpm: "Tempo",
  metaFontFamily: "Font Family",
  metaLutSize: "LUT Grid",
  metaColorSpace: "Color Space",
  metaPack: "Pack",
  metaAlpha: "Alpha Channel",
  metaAlphaYes: "Yes (Alpha)",
  metaStatus: "Status",
  metaStatusError: "Error",
  kindNames: {
    image: "Image",
    vector: "Vector",
    raw: "RAW",
    psd: "PSD",
    audio: "Audio",
    video: "Video",
    lut: "LUT",
    preset: "Preset",
    font: "Font",
  },

  batchToolbarAria: "Batch actions for selected assets",
  selectedCompact: (c) => `${c} selected`,
  collectionShort: "Collection",
  clearSelectionAria: "Clear selection",
  batchTagDialogAria: "Add batch tag",
  batchCollectionDialogAria: "Add to collection",
  batchTagTitle: (c) => `Batch Tag (${c} assets)`,
  batchCollectionTitle: (c) => `Add to Collection (${c} assets)`,
  closeDialogAria: "Close dialog",
  tagNameLabel: "Tag Name",
  tagNamePlaceholder: "Type tag name",
  applyBtn: "Apply",
  pickExistingTag: "Pick from existing tags",
  noManualCollections:
    "No manual collections yet. Create one from the sidebar.",
  assetsSuffix: (c) => `${c} assets`,

  createCollectionTitle: "Create Collection",
  createCollectionDialogAria: "Create new collection",
  closeCollectionAria: "Close collection dialog",
  collectionNameLabel: "Collection Name",
  collectionNamePlaceholder: "Example: Client Transition SFX",
  manualCollectionTitle: "Manual Collection",
  manualCollectionDesc: "Group selected assets by hand",
  smartCollectionTitle: "Smart Collection",
  smartCollectionDesc: "Save active filters as a live list",
  cancelBtn: "Cancel",
  saveBtn: "Save",

  quickLookAria: (name) => `Preview ${name}`,
  prevAssetAria: "Previous asset",
  nextAssetAria: "Next asset",
  toggleFavoriteAria: "Toggle favorite status",
  openShort: "Open",
  closePreviewAria: "Close preview",
  beforeLabel: "Before",
  afterLabel: "After",
  splitLabel: "Split",
  splitSliderAria: "Before and After split position",
  intensityLabel: "Intensity",
  intensitySliderAria: "LUT intensity",
  sampleDaylight: "Daylight",
  sampleDusk: "Dusk",
  sampleCustom: "Custom",
  changeSampleBtn: "Change Sample",
  videoOfflineMessage:
    "This video file is offline. Reconnect the source drive to play it.",
  playShortAria: "Play audio",
  pauseShortAria: "Pause audio",
  volumeAria: "Audio player volume",
  jumpPositionAria: (pct) => `Jump to ${pct}%`,
  trimInLabel: "In",
  trimOutLabel: "Out",
  trimLoopBtn: "Loop Trim",
  trimResetBtn: "Reset",
  dragTrimBtn: "Drag Trim",
  copyTrimBtn: "Copy Trim",
  testTextLabel: "Test Text",
  copyNameBtn: "Copy Name",
  nameCopiedBtn: "Name Copied",
  zoomOutAria: "Zoom out preview",
  zoomInAria: "Zoom in preview",
  checkerboardBtn: "Checkerboard",

  settingsDialogAria: "AssetDeck Settings",
  settingsTitle: "Settings",
  closeSettingsAria: "Close settings",
  settingsSavedNotice: "Settings saved",
  cachePurgedNotice: (count, size) =>
    `Cache cleaned: ${count} files (${size})`,
  cacheCleanNotice: "No orphan cache remaining",
  ffmpegSectionTitle: "FFmpeg Diagnostics",
  ffmpegDetected: "FFmpeg detected",
  ffmpegMissing: "FFmpeg not detected",
  ffmpegPlaceholder: "Auto-detect from PATH or local bin folder",
  pickBinFolderBtn: "Pick bin/ Folder",
  pickFileBtn: "Pick File",
  recheckFfmpegBtn: "Recheck",
  ffmpegSourceLabels: {
    custom: "Custom Path",
    local_bin: "Local bin/",
    path: "System PATH",
  },
  lutSamplesHeading: "LUT & Preset Sample Photos",
  samplePresetLabel: "Sample Preset",
  rec709SampleLabel: "Rec.709 Sample Photo",
  logSampleLabel: "Log Sample Photo",
  samplePlaceholder: "Use built-in calibration photo",
  pickPhotoBtn: "Pick Photo",
  cacheHeading: "Thumbnail & Sprite Cache",
  cacheProgressAria: "Cache storage usage",
  cacheSummary: (thumbs, sprites) =>
    `${thumbs} thumbnails, ${sprites} video sprites`,
  cacheLimitLabel: "Limit (MB)",
  cleaningShort: "Cleaning",
  cleanCacheBtn: "Clean Cache",
  uiPrefsHeading: "Interface Preferences",
  themeLabel: "Theme",
  themeDark: "Dark",
  themeLight: "Light",
  languageLabel: "Language",
  hoverAudioCheckbox: "Play audio on hover",
  wizardSectionHeading: "Structured Library",
  wizardSectionDesc:
    "Create a tidy category tree or link existing folders anytime.",
  openWizardBtn: "Open Library Wizard",
  closeBtn: "Close",
  savingShort: "Saving",
  saveSettingsBtn: "Save Settings",

  onboardingDialogAria: "AssetDeck Library Wizard",
  onboardingTitle: "Set Up Your Asset Library",
  onboardingSubtitle:
    "Choose how to start your local vault. Original files stay untouched unless you choose Move.",
  onboardingStructuredTitle: "Create Structured Library",
  onboardingStructuredDesc:
    "Create 5 numbered category folders automatically and start watching them right away.",
  onboardingBasePathLabel: "Parent Folder",
  onboardingBasePathPlaceholder: "Choose a destination folder on disk",
  onboardingFolderNameLabel: "Library Folder Name",
  onboardingFolderNamePlaceholder: "AssetDeck Library",
  pickBaseFolderBtn: "Pick Location",
  createLibraryBtn: "Create Library",
  creatingLibraryBtn: "Creating...",
  onboardingExistingTitle: "Connect Existing Folder",
  onboardingExistingDesc:
    "Index your current folders read-only with zero file moves or copies.",
  connectExistingBtn: "Connect Folder",
  skipForNowBtn: "Skip for Now",

  compareWallDialogAria: "LUT and Preset Comparison Wall",
  compareWallTitle: (c) => `Compare LUT & Presets (${c})`,
  compareSpaceAuto: "Auto",
  holdPeekBefore: "Hold: Before",
  showingBefore: "Showing Before",
  closeCompareAria: "Close comparison wall",

  organizerDialogAria: "Library Organizer and Naming Standardizer",
  organizerTitle: "Organize Library",
  organizerTabPlan: "Dry-Run & Organize",
  organizerTabUndo: "Undo History",
  sourceFolderLabel: "Source Folder",
  sourceFolderPlaceholder: "Pick an unorganized folder to sort",
  targetRootLabel: "Target Library Root",
  targetRootPlaceholder: "Pick destination library folder",
  pickFolderBtn: "Pick Folder",
  modeLabel: "Operation Mode",
  modeCopySafe: "Copy (Safe)",
  modeMove: "Move",
  modeMoveNote: "Source files move to target folders with a saved Undo batch.",
  standardizeNamesLabel: "Standardize Filenames",
  standardizeNamesHint: "Example: LUT-LOG_Pack_Name.cube, SFX_Name.wav",
  previewDryRunBtn: "Preview Dry-Run",
  scanningPlanBtn: "Scanning...",
  planSummaryFiles: (count, size) => `${count} files planned (${size})`,
  planSkippedCount: (count) => `${count} skipped`,
  planEmptyTitle: "No preview yet. Pick a source and target folder, then run Preview Dry-Run.",
  planColSource: "Source",
  planColClass: "Classification",
  planColTarget: "Subfolder & New Name",
  collisionRenamedBadge: "Renamed",
  executeCopyBtn: (count) => `Run Copy (${count})`,
  executeMoveBtn: (count) => `Run Move (${count})`,
  executingBtn: "Running...",
  undoEmptyText: "No organization history recorded yet.",
  undoRevertedBadge: "Reverted",
  undoBatchBtn: "Undo Batch",
  undoingBtn: "Reverting...",

  duplicatesDialogAria: "Smart Duplicate Finder",
  duplicatesTitle: "Find Duplicates",
  rescanDuplicatesBtn: "Rescan",
  scanningDuplicates: "Checking BLAKE3 hashes...",
  duplicatesEmptyTitle: "No duplicate files found",
  duplicatesEmptyBody: "Every indexed asset in your library has unique file content.",
  reclaimableLabel: "Reclaimable Space",
  duplicatesSummary: (groups, copies, hashed) =>
    `${groups} groups, ${copies} extra copies (${hashed} files hashed)`,
  autoSelectDuplicatesBtn: "Select Duplicates",
  clearSelectedBtn: "Clear Selection",
  keepBadge: "Keep",
  trashBadge: "Trash",
  groupCopiesLabel: (c) => `${c} copies`,
  mustKeepOneHint: "At least 1 copy per group stays protected.",
  trashConfirmPrompt: (count, size) =>
    `Send ${count} duplicate files (${size}) to the Windows Recycle Bin. You can still restore them from the Recycle Bin.`,
  sendToRecycleBinBtn: (c) => `Send to Recycle Bin (${c})`,
  confirmRecycleBinBtn: "Confirm Recycle Bin",
  movingToRecycleBin: "Sending...",

  dropFolderTitle: "Drop folder to add it to your library",
  dropFolderSubtitle: "Source files are neither copied nor moved",

  toasts: {
    hoverOn: "Hover play enabled",
    hoverOff: "Hover play disabled",
    folderAdded: (label) => `Folder ${label} added`,
    folderAddedPreview: (label) => `Folder ${label} added (preview)`,
    foldersAddedCount: (c) => `${c} watched folders added`,
    rescanDone: "Rescan complete",
    folderRemoved: "Folder removed from index",
    tagAdded: (name) => `Tag #${name} added`,
    collectionCreated: (name) => `Collection ${name} created`,
    collectionDeleted: "Collection deleted",
    addedToCollection: (c) => `${c} assets added to collection`,
    filesCopied: (c) => `${c} files copied to clipboard`,
    noFilesToCopy: "No available files to copy",
    pathCopied: "File path copied",
    offlineCannotDrag: "Offline files cannot be dragged out",
    draggedWithSkipped: (d, s) =>
      `${d} files dragged (${s} offline skipped)`,
    dragHint: "Hold and drag this button or an asset card into your target app",
    desktopOnlyExplorer: "Native Explorer reveal runs in the desktop app",
    desktopOnlyOpen: "Open in default app runs in the desktop app",
    reextractScheduled: "Re-extraction queued",
    settingsSaved: "Settings saved",
    fontCopied: (fam) => `Font ${fam} copied`,
    lutSpaceUpdated: (space) => `LUT color space set to ${space}`,
    samplePhotoUpdated: (space) => `${space} sample photo updated`,
    ffmpegRecheckedOk: (ver) => `FFmpeg ready: ${ver}`,
    ffmpegRecheckedMissing: "FFmpeg was not found at that location",
    libraryScaffolded: (label) => `Library ${label} is ready`,
    trimCopied: (dur) => `Trimmed clip (${dur}) copied to clipboard`,
    trimDragReady: (dur) => `Trimmed clip (${dur}) ready to drag`,
    trimDragHint: "Hold and drag this button to drop the trimmed WAV clip",
    organizeDone: (n, mode) => `${n} files finished (${mode})`,
    undoDone: (n) => `${n} files restored to original locations`,
    duplicatesTrashed: (n, size) =>
      `${n} duplicates sent to Recycle Bin (${size})`,
    syncPrefix: "Folder sync:",
    syncAdded: (n) => `+${n} new`,
    syncModified: (n) => `${n} updated`,
    syncMissing: (n) => `${n} offline`,
  },
};

export function getStrings(lang: AppLanguage): I18nStrings {
  return lang === "en" ? EN_STRINGS : ID_STRINGS;
}

export interface I18nContextValue {
  lang: AppLanguage;
  t: I18nStrings;
}

export const I18nContext = createContext<I18nContextValue>({
  lang: "id",
  t: ID_STRINGS,
});

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
