import { deltaE76, hexToRgb, rgbToLab } from "./format";
import type {
  AppSettings,
  AppSettingsResponse,
  Asset,
  AssetColor,
  AssetDetail,
  AssetKind,
  AssetMetaPatch,
  AudioTrimResult,
  CacheStats,
  CategoryBranch,
  CategoryBranchKey,
  CategoryTree,
  Collection,
  CollectionMutation,
  CollectionSummary,
  DragResult,
  DuplicateGroup,
  DuplicateReport,
  FolderListing,
  FolderPreviewNode,
  LutSamplePreset,
  LutSpace,
  OrganizeExecuteRequest,
  OrganizeExecutionResult,
  OrganizePlan,
  OrganizePlanItem,
  OrganizePlanRequest,
  PurgeResult,
  RemoveSummary,
  ScaffoldResult,
  ScanSummary,
  SearchFacets,
  SearchPage,
  SearchQuery,
  Tag,
  TagMutation,
  TagSummary,
  TrashDuplicatesResult,
  UndoBatchSummary,
  UndoExecutionResult,
  WatchedFolder,
  WatchedFolderSummary,
} from "./types";

export const SAMPLE_PHOTOS: Record<
  "daylight" | "dusk",
  Record<LutSpace, string>
> = {
  daylight: {
    rec709: "/samples/sample_rec709.jpg",
    log: "/samples/sample_log.jpg",
  },
  dusk: {
    rec709: "/samples/sample_dusk_rec709.jpg",
    log: "/samples/sample_dusk_log.jpg",
  },
};

function createToneWavDataUrl(freqHz: number, durationSec = 1.6): string {
  const sampleRate = 8000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const bytesPerSample = 2;
  const dataSize = numSamples * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t * 18) * Math.exp(-t * 2.4);
    const val = Math.sin(2 * Math.PI * freqHz * t) * 0.22 * env;
    view.setInt16(
      44 + i * 2,
      Math.max(-32767, Math.min(32767, Math.round(val * 32767))),
      true
    );
  }

  const bytes = new Uint8Array(buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(bin)}`;
}

function makeWaveform(seed: number, style: "whoosh" | "pad" | "hit"): number[] {
  const peaks: number[] = [];
  for (let i = 0; i < 96; i++) {
    const t = i / 95;
    let env = 0.5;
    if (style === "whoosh") {
      env = Math.exp(-Math.pow((t - 0.52) / 0.24, 2));
    } else if (style === "hit") {
      env = Math.exp(-t * 3.8) * 0.95 + 0.08;
    } else {
      env =
        0.35 +
        0.45 * Math.sin(t * Math.PI) +
        0.14 * Math.sin(t * 17 + seed);
    }
    const ripple = 0.72 + 0.28 * Math.abs(Math.sin(i * 0.9 + seed * 3.1));
    peaks.push(Math.max(14, Math.min(250, Math.round(env * ripple * 245))));
  }
  return peaks;
}

function colorsFromHexes(hexes: string[]): AssetColor[] {
  const ratios = [0.38, 0.24, 0.16, 0.12, 0.1];
  return hexes.slice(0, 5).map((hex, rank) => {
    const rgb = hexToRgb(hex) ?? [128, 128, 128];
    const [lab_l, lab_a, lab_b] = rgbToLab(rgb[0], rgb[1], rgb[2]);
    return {
      rank,
      hex: hex.toUpperCase(),
      lab_l,
      lab_a,
      lab_b,
      ratio: ratios[rank] ?? 0.1,
    };
  });
}

type PreviewLookId =
  | "slog3-teal-amber"
  | "kodak-warm-709"
  | "slog3-fuji-chrome"
  | "xmp-editorial-matte"
  | "xmp-bluehour-cinema";

const LOOK_BY_ASSET_ID: Record<number, PreviewLookId> = {
  7: "slog3-teal-amber",
  8: "kodak-warm-709",
  9: "slog3-fuji-chrome",
  10: "xmp-editorial-matte",
  11: "xmp-bluehour-cinema",
};

const loadedImages = new Map<string, Promise<HTMLImageElement | null>>();
const gradedCache = new Map<string, string>();

function loadBrowserImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return Promise.resolve(null);
  }
  const existing = loadedImages.get(url);
  if (existing) return existing;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  loadedImages.set(url, promise);
  return promise;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function applySCurve(v: number, strength: number): number {
  const s = v * v * (3 - 2 * v);
  return v + (s - v) * strength;
}

function decodeSLog3Approx(v: number): number {
  // Approximate S-Log3-to-Rec.709 display transform for browser preview.
  const lifted = (v - 0.095) / 0.72;
  const clamped = clamp01(lifted);
  return clamp01(Math.pow(clamped, 1.38) * 1.06);
}

function gradePixel(
  r0: number,
  g0: number,
  b0: number,
  look: PreviewLookId,
  fromLog: boolean
): [number, number, number] {
  let r = r0;
  let g = g0;
  let b = b0;

  if (fromLog) {
    r = decodeSLog3Approx(r);
    g = decodeSLog3Approx(g);
    b = decodeSLog3Approx(b);
  }

  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  switch (look) {
    case "slog3-teal-amber": {
      r = applySCurve(r, 0.55);
      g = applySCurve(g, 0.5);
      b = applySCurve(b, 0.55);
      const shadow = 1 - clamp01(luma * 1.6);
      const hi = clamp01((luma - 0.35) * 1.45);
      r = clamp01(r - shadow * 0.1 + hi * 0.15);
      g = clamp01(g + shadow * 0.05 + hi * 0.04);
      b = clamp01(b + shadow * 0.13 - hi * 0.12);
      break;
    }
    case "kodak-warm-709": {
      r = applySCurve(r, 0.42);
      g = applySCurve(g, 0.38);
      b = applySCurve(b, 0.34);
      const hi = clamp01((luma - 0.25) * 1.3);
      r = clamp01(r * 1.08 + hi * 0.07);
      g = clamp01(g * 1.02 + hi * 0.03);
      b = clamp01(b * 0.88 + 0.02);
      break;
    }
    case "slog3-fuji-chrome": {
      r = applySCurve(r, 0.48);
      g = applySCurve(g, 0.52);
      b = applySCurve(b, 0.46);
      const sat = 1.18;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = clamp01(l + (r - l) * sat * 0.96);
      g = clamp01(l + (g - l) * sat * 1.06 + 0.02);
      b = clamp01(l + (b - l) * sat * 1.02 + 0.01);
      break;
    }
    case "xmp-editorial-matte": {
      // Lifted matte black floor, soft warm highlights, muted foliage.
      r = clamp01(0.065 + applySCurve(r, 0.25) * 0.88 + 0.03);
      g = clamp01(0.06 + applySCurve(g, 0.22) * 0.86);
      b = clamp01(0.075 + applySCurve(b, 0.2) * 0.83);
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = clamp01(l + (r - l) * 0.84);
      g = clamp01(l + (g - l) * 0.78);
      b = clamp01(l + (b - l) * 0.86);
      break;
    }
    case "xmp-bluehour-cinema": {
      r = applySCurve(r, 0.45);
      g = applySCurve(g, 0.45);
      b = applySCurve(b, 0.52);
      const shadow = 1 - clamp01(luma * 1.5);
      const hi = clamp01((luma - 0.55) * 1.8);
      r = clamp01(r - shadow * 0.07 + hi * 0.14);
      g = clamp01(g - shadow * 0.01 + hi * 0.05);
      b = clamp01(b + shadow * 0.15 - hi * 0.06);
      break;
    }
  }
  return [r, g, b];
}

export async function renderPreviewGradedPhoto(
  sampleUrl: string,
  assetId: number,
  intensity: number,
  sampleSpace: LutSpace
): Promise<string> {
  const clamped = clamp01(intensity);
  if (clamped <= 0.01) return sampleUrl;

  const look = LOOK_BY_ASSET_ID[assetId] ?? "slog3-teal-amber";
  const bucket = Math.round(clamped * 20);
  const cacheKey = `${sampleUrl}|${look}|${sampleSpace}|${bucket}`;
  const cached = gradedCache.get(cacheKey);
  if (cached) return cached;

  if (
    typeof document === "undefined" ||
    (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent))
  ) {
    return sampleUrl;
  }
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null;
  try {
    canvas = document.createElement("canvas");
    ctx = canvas.getContext("2d");
  } catch {
    return sampleUrl;
  }
  if (!ctx) return sampleUrl;

  const img = await loadBrowserImage(sampleUrl);
  if (!img || img.naturalWidth === 0) return sampleUrl;

  const w = Math.min(720, img.naturalWidth);
  const h = Math.round((w / img.naturalWidth) * img.naturalHeight);
  canvas.width = w;
  canvas.height = h;
  ctx.drawImage(img, 0, 0, w, h);

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, w, h);
  } catch {
    return sampleUrl;
  }

  const data = imageData.data;
  const fromLog =
    sampleSpace === "log" &&
    (look === "slog3-teal-amber" || look === "slog3-fuji-chrome");

  for (let i = 0; i < data.length; i += 4) {
    const r0 = data[i] / 255;
    const g0 = data[i + 1] / 255;
    const b0 = data[i + 2] / 255;
    const [rg, gg, bg] = gradePixel(r0, g0, b0, look, fromLog);
    data[i] = Math.round((r0 + (rg - r0) * clamped) * 255);
    data[i + 1] = Math.round((g0 + (gg - g0) * clamped) * 255);
    data[i + 2] = Math.round((b0 + (bg - b0) * clamped) * 255);
  }
  ctx.putImageData(imageData, 0, 0);

  const outUrl = canvas.toDataURL("image/jpeg", 0.88);
  gradedCache.set(cacheKey, outUrl);
  return outUrl;
}

export interface PreviewMediaMap {
  thumbs: Record<string, string>;
  sprites: Record<string, string>;
  files: Record<number, string>;
}

export const PREVIEW_MEDIA: PreviewMediaMap = {
  thumbs: {
    "a100000000000000000000000000000000000000000000000000000000000001":
      "/samples/sample_dusk_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000002":
      "/logo-dark.svg",
    "a100000000000000000000000000000000000000000000000000000000000003":
      "/samples/sample_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000004":
      "/samples/sample_dusk_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000005":
      "/samples/sample_dusk_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000006":
      "/samples/sample_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000007":
      "/samples/sample_log.jpg",
    "a100000000000000000000000000000000000000000000000000000000000008":
      "/samples/sample_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000009":
      "/samples/sample_log.jpg",
    "a100000000000000000000000000000000000000000000000000000000000010":
      "/samples/sample_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000011":
      "/samples/sample_dusk_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000019":
      "/samples/sample_rec709.jpg",
  },
  sprites: {
    "a100000000000000000000000000000000000000000000000000000000000005":
      "/samples/sample_dusk_rec709.jpg",
    "a100000000000000000000000000000000000000000000000000000000000006":
      "/samples/sample_rec709.jpg",
  },
  files: {
    12: createToneWavDataUrl(440, 2.1),
    13: createToneWavDataUrl(440, 2.1),
    14: createToneWavDataUrl(180, 3.4),
    15: createToneWavDataUrl(330, 4.0),
  },
};

const STRUCTURED_SUBDIRS = [
  "01. Audio/SFX",
  "01. Audio/BGM",
  "01. Audio/Ambience",
  "02. Video/B-Roll",
  "02. Video/Overlay & Transisi",
  "02. Video/Motion Graphics",
  "03. LUT & Preset/LUT Log",
  "03. LUT & Preset/LUT Rec709",
  "03. LUT & Preset/Preset Lightroom",
  "04. Font/Display",
  "04. Font/Sans & Serif",
  "04. Font/Mono & Script",
  "05. Gambar & Desain/Foto & PNG",
  "05. Gambar & Desain/SVG & Ikon",
  "05. Gambar & Desain/RAW & PSD",
  "05. Gambar & Desain/Tekstur & Mockup",
];

interface PreviewStore {
  folders: WatchedFolder[];
  assets: Asset[];
  colorsByAsset: Map<number, AssetColor[]>;
  tags: Tag[];
  assetTagLinks: Map<number, Set<number>>;
  collections: Collection[];
  collectionAssetLinks: Map<number, Set<number>>;
  settings: AppSettings;
  cacheStats: CacheStats;
  undoBatches: UndoBatchSummary[];
  customSampleUrls: Partial<Record<LutSpace, string>>;
  nextTagId: number;
  nextCollectionId: number;
  nextFolderId: number;
}

function createInitialPreviewStore(): PreviewStore {
  const now = 1765420000000;
  const params =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const isEmptyPreview = params.get("preview") === "empty";
  const initialLang = params.get("lang") === "en" ? "en" : "id";

  if (isEmptyPreview) {
    return {
      folders: [],
      assets: [],
      colorsByAsset: new Map(),
      tags: [],
      assetTagLinks: new Map(),
      collections: [],
      collectionAssetLinks: new Map(),
      settings: {
        theme: "dark",
        language: initialLang,
        ffmpeg_path: null,
        lut_sample_path: null,
        lut_sample_preset: "daylight",
        lut_sample_rec709_path: null,
        lut_sample_log_path: null,
        hover_audio: true,
        cache_limit_mb: 2048,
        onboarding_dismissed: false,
      },
      cacheStats: { thumb_count: 0, sprite_count: 0, total_bytes: 0 },
      undoBatches: [],
      customSampleUrls: {},
      nextTagId: 1,
      nextCollectionId: 1,
      nextFolderId: 1,
    };
  }

  const folders: WatchedFolder[] = [
    {
      id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library",
      label: "AssetDeck Library",
      enabled: true,
      last_scan_at: now - 180_000,
      created_at: now - 86_400_000,
    },
    {
      id: 2,
      path: "D:\\Aset Kreatif\\Arsip Klien 2026",
      label: "Arsip Klien 2026",
      enabled: true,
      last_scan_at: now - 300_000,
      created_at: now - 72_000_000,
    },
  ];

  const assets: Asset[] = [
    {
      id: 1,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\05. Gambar & Desain\\RAW & PSD\\SonyA7\\DSC04812_Senja_Pelabuhan.ARW",
      rel_path:
        "05. Gambar & Desain/RAW & PSD/SonyA7/DSC04812_Senja_Pelabuhan.ARW",
      filename: "DSC04812_Senja_Pelabuhan.ARW",
      ext: "arw",
      kind: "raw",
      size_bytes: 46_820_112,
      mtime_ms: now - 1_200_000,
      width: 6000,
      height: 4000,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "SonyA7",
      audio_bpm: null,
      content_hash: "blake3_arw_001",
      has_alpha: false,
      dominant_hex: "#2B4162",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000001",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 5,
      is_favorite: true,
      notes: "Foto liputan jembatan biru Sony A7 IV ISO 200 f/2.8",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 3_600_000,
      updated_at: now - 1_200_000,
    },
    {
      id: 2,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\05. Gambar & Desain\\SVG & Ikon\\Brand\\Mark_Dek_Slate.svg",
      rel_path: "05. Gambar & Desain/SVG & Ikon/Brand/Mark_Dek_Slate.svg",
      filename: "Mark_Dek_Slate.svg",
      ext: "svg",
      kind: "vector",
      size_bytes: 4_820,
      mtime_ms: now - 5_400_000,
      width: 512,
      height: 512,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Brand",
      audio_bpm: null,
      content_hash: "blake3_svg_002",
      has_alpha: true,
      dominant_hex: "#405881",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000002",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: true,
      notes: "Simbol vektor transparan untuk penutup video",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 5_400_000,
      updated_at: now - 1_800_000,
    },
    {
      id: 3,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\05. Gambar & Desain\\Foto & PNG\\Liputan\\Videographer_Dermaga_Daylight.JPG",
      rel_path:
        "05. Gambar & Desain/Foto & PNG/Liputan/Videographer_Dermaga_Daylight.JPG",
      filename: "Videographer_Dermaga_Daylight.JPG",
      ext: "jpg",
      kind: "image",
      size_bytes: 8_240_500,
      mtime_ms: now - 7_200_000,
      width: 4000,
      height: 2500,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Liputan",
      audio_bpm: null,
      content_hash: "blake3_dup_photo_8240500",
      has_alpha: false,
      dominant_hex: "#586E59",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000003",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "Foto siang luar ruang untuk sampel kalibrasi warna",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 7_200_000,
      updated_at: now - 2_000_000,
    },
    {
      id: 4,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\05. Gambar & Desain\\RAW & PSD\\Broadcast\\Template_LowerThird_Berita.psd",
      rel_path:
        "05. Gambar & Desain/RAW & PSD/Broadcast/Template_LowerThird_Berita.psd",
      filename: "Template_LowerThird_Berita.psd",
      ext: "psd",
      kind: "psd",
      size_bytes: 64_112_900,
      mtime_ms: now - 9_600_000,
      width: 3840,
      height: 2160,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Broadcast",
      audio_bpm: null,
      content_hash: "blake3_psd_004",
      has_alpha: true,
      dominant_hex: "#1E2738",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000004",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 3,
      is_favorite: false,
      notes: "Master layer grafis 4K dengan garis batas aman",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 9_600_000,
      updated_at: now - 3_000_000,
    },
    {
      id: 5,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\02. Video\\B-Roll\\Drone\\Broll_Drone_Jembatan_4K.mp4",
      rel_path: "02. Video/B-Roll/Drone/Broll_Drone_Jembatan_4K.mp4",
      filename: "Broll_Drone_Jembatan_4K.mp4",
      ext: "mp4",
      kind: "video",
      size_bytes: 148_400_000,
      mtime_ms: now - 2_400_000,
      width: 3840,
      height: 2160,
      duration_ms: 12_400,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Drone",
      audio_bpm: null,
      content_hash: "blake3_vid_005",
      has_alpha: false,
      dominant_hex: "#1E354D",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000005",
      sprite_frames: 10,
      waveform_peaks: null,
      rating: 5,
      is_favorite: true,
      notes: "Cuplikan drone 60 fps D-Log siap masuk lini masa",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 2_400_000,
      updated_at: now - 900_000,
    },
    {
      id: 6,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\02. Video\\Overlay & Transisi\\FilmPack\\Overlay_FilmBurn_Transisi.mov",
      rel_path:
        "02. Video/Overlay & Transisi/FilmPack/Overlay_FilmBurn_Transisi.mov",
      filename: "Overlay_FilmBurn_Transisi.mov",
      ext: "mov",
      kind: "video",
      size_bytes: 82_900_000,
      mtime_ms: now - 6_100_000,
      width: 1920,
      height: 1080,
      duration_ms: 4_800,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "FilmPack",
      audio_bpm: null,
      content_hash: "blake3_vid_006",
      has_alpha: true,
      dominant_hex: "#C2410C",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000006",
      sprite_frames: 10,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "ProRes 4444 dengan kanal alpha untuk transisi adegan",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 6_100_000,
      updated_at: now - 1_500_000,
    },
    {
      id: 7,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\03. LUT & Preset\\LUT Log\\CinemaPack\\SLog3_Teal_Amber_Konser.cube",
      rel_path:
        "03. LUT & Preset/LUT Log/CinemaPack/SLog3_Teal_Amber_Konser.cube",
      filename: "SLog3_Teal_Amber_Konser.cube",
      ext: "cube",
      kind: "lut",
      size_bytes: 942_120,
      mtime_ms: now - 4_000_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: 33,
      lut_space: "log",
      pack_name: "CinemaPack",
      audio_bpm: null,
      content_hash: "blake3_lut_007",
      has_alpha: false,
      dominant_hex: "#0F766E",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000007",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 5,
      is_favorite: true,
      notes: "LUT 33 kubik untuk rekaman Sony S-Log3 malam hari",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 4_000_000,
      updated_at: now - 1_100_000,
    },
    {
      id: 8,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\03. LUT & Preset\\LUT Rec709\\CinemaPack\\Kodak_Warm_Documenter.cube",
      rel_path:
        "03. LUT & Preset/LUT Rec709/CinemaPack/Kodak_Warm_Documenter.cube",
      filename: "Kodak_Warm_Documenter.cube",
      ext: "cube",
      kind: "lut",
      size_bytes: 312_400,
      mtime_ms: now - 11_200_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: 17,
      lut_space: "rec709",
      pack_name: "CinemaPack",
      audio_bpm: null,
      content_hash: "blake3_lut_008",
      has_alpha: false,
      dominant_hex: "#7A5B43",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000008",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "Nada kulit hangat untuk rekaman Rec.709 wawancara",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 11_200_000,
      updated_at: now - 4_200_000,
    },
    {
      id: 9,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\03. LUT & Preset\\LUT Log\\CinemaPack\\Fuji_Clean_Daylight_SLog3.cube",
      rel_path:
        "03. LUT & Preset/LUT Log/CinemaPack/Fuji_Clean_Daylight_SLog3.cube",
      filename: "Fuji_Clean_Daylight_SLog3.cube",
      ext: "cube",
      kind: "lut",
      size_bytes: 948_600,
      mtime_ms: now - 4_500_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: 33,
      lut_space: "log",
      pack_name: "CinemaPack",
      audio_bpm: null,
      content_hash: "blake3_lut_009",
      has_alpha: false,
      dominant_hex: "#4C7055",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000009",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: true,
      notes: "Konversi S-Log3 ke warna hijau bersih luar ruang",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 4_500_000,
      updated_at: now - 1_400_000,
    },
    {
      id: 10,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\03. LUT & Preset\\Preset Lightroom\\EditorialPack\\Editorial_Matte_Film.xmp",
      rel_path:
        "03. LUT & Preset/Preset Lightroom/EditorialPack/Editorial_Matte_Film.xmp",
      filename: "Editorial_Matte_Film.xmp",
      ext: "xmp",
      kind: "preset",
      size_bytes: 18_420,
      mtime_ms: now - 3_200_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: "rec709",
      pack_name: "EditorialPack",
      audio_bpm: null,
      content_hash: "blake3_xmp_010",
      has_alpha: false,
      dominant_hex: "#9A7D60",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000010",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 5,
      is_favorite: true,
      notes: "Preset Lightroom matte dengan bayangan lembut untuk potret",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 3_200_000,
      updated_at: now - 900_000,
    },
    {
      id: 11,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\03. LUT & Preset\\Preset Lightroom\\EditorialPack\\BlueHour_Cinema_Bridge.xmp",
      rel_path:
        "03. LUT & Preset/Preset Lightroom/EditorialPack/BlueHour_Cinema_Bridge.xmp",
      filename: "BlueHour_Cinema_Bridge.xmp",
      ext: "xmp",
      kind: "preset",
      size_bytes: 21_100,
      mtime_ms: now - 5_000_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: "rec709",
      pack_name: "EditorialPack",
      audio_bpm: null,
      content_hash: "blake3_xmp_011",
      has_alpha: false,
      dominant_hex: "#2E4D73",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000011",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "Preset Camera Raw untuk jam biru dan lampu kota",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 5_000_000,
      updated_at: now - 2_200_000,
    },
    {
      id: 12,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\01. Audio\\SFX\\WhooshPack\\Whoosh_Cepat_Transisi.wav",
      rel_path: "01. Audio/SFX/WhooshPack/Whoosh_Cepat_Transisi.wav",
      filename: "Whoosh_Cepat_Transisi.wav",
      ext: "wav",
      kind: "audio",
      size_bytes: 1_420_000,
      mtime_ms: now - 1_800_000,
      width: null,
      height: null,
      duration_ms: 2_100,
      sample_rate: 48_000,
      channels: 2,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "WhooshPack",
      audio_bpm: null,
      content_hash: "blake3_dup_whoosh_1420000",
      has_alpha: false,
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: makeWaveform(1, "whoosh"),
      rating: 5,
      is_favorite: true,
      notes: "Efek sapuan cepat untuk perpindahan teks judul",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 1_800_000,
      updated_at: now - 600_000,
    },
    {
      id: 13,
      folder_id: 2,
      path: "D:\\Aset Kreatif\\Arsip Klien 2026\\01. Audio\\SFX\\Cadangan\\Whoosh_Cepat_Transisi_Copy.wav",
      rel_path: "01. Audio/SFX/Cadangan/Whoosh_Cepat_Transisi_Copy.wav",
      filename: "Whoosh_Cepat_Transisi_Copy.wav",
      ext: "wav",
      kind: "audio",
      size_bytes: 1_420_000,
      mtime_ms: now - 1_900_000,
      width: null,
      height: null,
      duration_ms: 2_100,
      sample_rate: 48_000,
      channels: 2,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Cadangan",
      audio_bpm: null,
      content_hash: "blake3_dup_whoosh_1420000",
      has_alpha: false,
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: makeWaveform(1, "whoosh"),
      rating: 0,
      is_favorite: false,
      notes: "",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 1_900_000,
      updated_at: now - 1_900_000,
    },
    {
      id: 14,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\01. Audio\\SFX\\ImpactPack\\Sub_Boom_Impact.wav",
      rel_path: "01. Audio/SFX/ImpactPack/Sub_Boom_Impact.wav",
      filename: "Sub_Boom_Impact.wav",
      ext: "wav",
      kind: "audio",
      size_bytes: 2_310_400,
      mtime_ms: now - 4_800_000,
      width: null,
      height: null,
      duration_ms: 3_400,
      sample_rate: 48_000,
      channels: 2,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "ImpactPack",
      audio_bpm: null,
      content_hash: "blake3_sfx_014",
      has_alpha: false,
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: makeWaveform(2, "hit"),
      rating: 4,
      is_favorite: false,
      notes: "Hentakan rendah untuk pembuka logo",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 4_800_000,
      updated_at: now - 2_400_000,
    },
    {
      id: 15,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\01. Audio\\BGM\\StudioBGM\\House_Groove_Liputan.mp3",
      rel_path: "01. Audio/BGM/StudioBGM/House_Groove_Liputan.mp3",
      filename: "House_Groove_Liputan.mp3",
      ext: "mp3",
      kind: "audio",
      size_bytes: 4_890_000,
      mtime_ms: now - 14_000_000,
      width: null,
      height: null,
      duration_ms: 68_500,
      sample_rate: 44_100,
      channels: 2,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "StudioBGM",
      audio_bpm: 122,
      content_hash: "blake3_bgm_015",
      has_alpha: false,
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: makeWaveform(3, "pad"),
      rating: 4,
      is_favorite: false,
      notes: "Musik latar tempo 122 BPM untuk video produk",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 14_000_000,
      updated_at: now - 7_000_000,
    },
    {
      id: 16,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\04. Font\\Sans & Serif\\Geist\\Geist-Variable.ttf",
      rel_path: "04. Font/Sans & Serif/Geist/Geist-Variable.ttf",
      filename: "Geist-Variable.ttf",
      ext: "ttf",
      kind: "font",
      size_bytes: 169_056,
      mtime_ms: now - 3_000_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: "Geist",
      font_style: "Variable Regular",
      lut_size: null,
      lut_space: null,
      pack_name: "Geist",
      audio_bpm: null,
      content_hash: "blake3_font_016",
      has_alpha: false,
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 5,
      is_favorite: true,
      notes: "Font utama judul grafis dan antarmuka",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 3_000_000,
      updated_at: now - 800_000,
    },
    {
      id: 17,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\AssetDeck Library\\04. Font\\Mono & Script\\Geist\\GeistMono-Variable.ttf",
      rel_path: "04. Font/Mono & Script/Geist/GeistMono-Variable.ttf",
      filename: "GeistMono-Variable.ttf",
      ext: "ttf",
      kind: "font",
      size_bytes: 171_948,
      mtime_ms: now - 8_200_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: "Geist Mono",
      font_style: "Variable Mono",
      lut_size: null,
      lut_space: null,
      pack_name: "Geist",
      audio_bpm: null,
      content_hash: "blake3_font_017",
      has_alpha: false,
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "Font angka timecode dan kredit teknis",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 8_200_000,
      updated_at: now - 3_400_000,
    },
    {
      id: 18,
      folder_id: 2,
      path: "D:\\Aset Kreatif\\Arsip Klien 2026\\02. Video\\B-Roll\\Drone\\Clip_Header_Rusak.mov",
      rel_path: "02. Video/B-Roll/Drone/Clip_Header_Rusak.mov",
      filename: "Clip_Header_Rusak.mov",
      ext: "mov",
      kind: "video",
      size_bytes: 12_400_000,
      mtime_ms: now - 16_000_000,
      width: null,
      height: null,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Drone",
      audio_bpm: null,
      content_hash: "blake3_err_018",
      has_alpha: false,
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 0,
      is_favorite: false,
      notes: "",
      is_missing: false,
      index_status: "error",
      error_msg:
        "FFprobe gagal membaca header kontainer MOV (moov atom tidak ditemukan)",
      created_at: now - 16_000_000,
      updated_at: now - 16_000_000,
    },
    {
      id: 19,
      folder_id: 2,
      path: "D:\\Aset Kreatif\\Arsip Klien 2026\\05. Gambar & Desain\\Foto & PNG\\Cadangan\\Videographer_Dermaga_Backup.JPG",
      rel_path:
        "05. Gambar & Desain/Foto & PNG/Cadangan/Videographer_Dermaga_Backup.JPG",
      filename: "Videographer_Dermaga_Backup.JPG",
      ext: "jpg",
      kind: "image",
      size_bytes: 8_240_500,
      mtime_ms: now - 7_500_000,
      width: 4000,
      height: 2500,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Cadangan",
      audio_bpm: null,
      content_hash: "blake3_dup_photo_8240500",
      has_alpha: false,
      dominant_hex: "#586E59",
      thumb_key:
        "a100000000000000000000000000000000000000000000000000000000000019",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 0,
      is_favorite: false,
      notes: "",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 7_500_000,
      updated_at: now - 7_500_000,
    },
    {
      id: 20,
      folder_id: 2,
      path: "E:\\Arsip Eksternal\\Clip_Cadangan_KameraB.mp4",
      rel_path: "02. Video/B-Roll/Arsip/Clip_Cadangan_KameraB.mp4",
      filename: "Clip_Cadangan_KameraB.mp4",
      ext: "mp4",
      kind: "video",
      size_bytes: 215_000_000,
      mtime_ms: now - 25_000_000,
      width: 3840,
      height: 2160,
      duration_ms: 21_000,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      lut_space: null,
      pack_name: "Arsip",
      audio_bpm: null,
      content_hash: null,
      has_alpha: false,
      dominant_hex: "#405881",
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 2,
      is_favorite: false,
      notes: "Tersimpan di SSD eksternal cadangan",
      is_missing: true,
      index_status: "ready",
      error_msg: null,
      created_at: now - 25_000_000,
      updated_at: now - 10_000_000,
    },
  ];

  const colorsByAsset = new Map<number, AssetColor[]>([
    [
      1,
      colorsFromHexes(["#2B4162", "#131C2E", "#C4824C", "#F2B872", "#8CA4C4"]),
    ],
    [
      2,
      colorsFromHexes(["#405881", "#8BA8D6", "#0F766E", "#2DD4BF", "#181C27"]),
    ],
    [
      3,
      colorsFromHexes(["#586E59", "#C5B49A", "#4A5A6A", "#8B7D6B", "#D8DFE6"]),
    ],
    [
      4,
      colorsFromHexes(["#1E2738", "#141923", "#2DD4BF", "#405881", "#94A3B8"]),
    ],
    [
      5,
      colorsFromHexes(["#1E354D", "#111D2C", "#F0A960", "#5B7EA1", "#232C3B"]),
    ],
    [
      6,
      colorsFromHexes(["#C2410C", "#F59E0B", "#121016", "#4C1D24", "#EA580C"]),
    ],
    [
      7,
      colorsFromHexes(["#0F766E", "#122733", "#E69C57", "#2AA89C", "#D49876"]),
    ],
    [
      8,
      colorsFromHexes(["#7A5B43", "#2B211A", "#E3BA86", "#D9873D", "#636B45"]),
    ],
    [
      9,
      colorsFromHexes(["#4C7055", "#273A2D", "#D6DFD8", "#9AAEA0", "#6B8E73"]),
    ],
    [
      10,
      colorsFromHexes(["#9A7D60", "#3D352E", "#C8B6A2", "#6A5D52", "#E2D7CA"]),
    ],
    [
      11,
      colorsFromHexes(["#2E4D73", "#1A2B42", "#E0A464", "#5C7BA0", "#22344D"]),
    ],
  ]);

  const tags: Tag[] = [
    { id: 1, name: "sfx", color_hex: "#8BA8D6" },
    { id: 2, name: "bgm", color_hex: "#2DD4BF" },
    { id: 3, name: "lut-log", color_hex: "#E09F5A" },
    { id: 4, name: "lut-rec709", color_hex: "#2DD4BF" },
    { id: 5, name: "preset-xmp", color_hex: "#8BA8D6" },
    { id: 6, name: "4k", color_hex: "#94A3B8" },
  ];

  const assetTagLinks = new Map<number, Set<number>>([
    [1, new Set([6])],
    [5, new Set([6])],
    [7, new Set([3])],
    [8, new Set([4])],
    [9, new Set([3])],
    [10, new Set([5])],
    [11, new Set([5])],
    [12, new Set([1])],
    [14, new Set([1])],
    [15, new Set([2])],
  ]);

  const collections: Collection[] = [
    {
      id: 1,
      name: "Paket Liputan 2026",
      is_smart: false,
      query_json: null,
      sort_order: 0,
      created_at: now - 50_000_000,
    },
    {
      id: 2,
      name: "Audio SFX",
      is_smart: true,
      query_json: JSON.stringify({ kinds: ["audio"], tag_ids: [1] }),
      sort_order: 1,
      created_at: now - 40_000_000,
    },
  ];

  const collectionAssetLinks = new Map<number, Set<number>>([
    [1, new Set([1, 5, 7, 10, 12, 16])],
  ]);

  return {
    folders,
    assets,
    colorsByAsset,
    tags,
    assetTagLinks,
    collections,
    collectionAssetLinks,
    settings: {
      theme: "dark",
      language: initialLang,
      ffmpeg_path: "C:\\ffmpeg\\bin\\ffmpeg.exe",
      lut_sample_path: null,
      lut_sample_preset: "daylight",
      lut_sample_rec709_path: null,
      lut_sample_log_path: null,
      hover_audio: true,
      cache_limit_mb: 2048,
      onboarding_dismissed: true,
    },
    cacheStats: {
      thumb_count: 12,
      sprite_count: 2,
      total_bytes: 18_420_800,
    },
    undoBatches: [
      {
        batch_id: "batch_1765412000",
        created_at: now - 7_200_000,
        mode: "copy",
        source_dir: "D:\\Unduhan Mentah\\Pack_Cinema_2026",
        target_root: "D:\\Aset Kreatif\\AssetDeck Library",
        item_count: 14,
        reverted: false,
      },
    ],
    customSampleUrls: {},
    nextTagId: 7,
    nextCollectionId: 3,
    nextFolderId: 3,
  };
}

let store: PreviewStore = createInitialPreviewStore();

export function resetPreviewStore(): void {
  store = createInitialPreviewStore();
}

export function getPreviewSampleUrl(
  space: LutSpace = "rec709",
  preset?: LutSamplePreset
): string {
  const effectivePreset = preset ?? store.settings.lut_sample_preset;
  if (effectivePreset === "custom" && store.customSampleUrls[space]) {
    return store.customSampleUrls[space]!;
  }
  const key = effectivePreset === "dusk" ? "dusk" : "daylight";
  return SAMPLE_PHOTOS[key][space];
}

function getTagNamesForAsset(assetId: number): string[] {
  const ids = store.assetTagLinks.get(assetId);
  if (!ids) return [];
  return store.tags.filter((t) => ids.has(t.id)).map((t) => t.name);
}

function normalizeSlash(p: string): string {
  return p.replace(/\\/g, "/");
}

function evaluateQuery(rawQuery: SearchQuery): Asset[] {
  let query: SearchQuery = { ...rawQuery };
  if (query.collection_id) {
    const col = store.collections.find((c) => c.id === query.collection_id);
    if (col?.is_smart && col.query_json) {
      try {
        const smart = JSON.parse(col.query_json) as SearchQuery;
        query = {
          ...smart,
          ...query,
          collection_id: null,
          kinds:
            query.kinds && query.kinds.length > 0 ? query.kinds : smart.kinds,
          tag_ids:
            query.tag_ids && query.tag_ids.length > 0
              ? query.tag_ids
              : smart.tag_ids,
        };
      } catch {
        // Ignore malformed smart collection JSON.
      }
    }
  }

  const targetRgb = query.color_hex ? hexToRgb(query.color_hex) : null;
  const targetLab = targetRgb
    ? rgbToLab(targetRgb[0], targetRgb[1], targetRgb[2])
    : null;
  const tol = query.color_tolerance ?? 28;
  const searchTokens = (query.text ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const relPrefix = query.rel_path_prefix
    ? normalizeSlash(query.rel_path_prefix).replace(/^\/+|\/+$/g, "").toLowerCase()
    : null;
  const packFilter = query.pack_name ? query.pack_name.toLowerCase() : null;

  const missingFilter = query.missing_filter ?? "available_only";
  const matched = store.assets.filter((asset) => {
    if (missingFilter === "available_only" && asset.is_missing) return false;
    if (missingFilter === "missing_only" && !asset.is_missing) return false;
    if (query.folder_id && asset.folder_id !== query.folder_id) return false;
    if (query.favorites_only && !asset.is_favorite) return false;
    if (query.untagged_only) {
      const link = store.assetTagLinks.get(asset.id);
      if (link && link.size > 0) return false;
    }
    if (
      query.kinds &&
      query.kinds.length > 0 &&
      !query.kinds.includes(asset.kind)
    ) {
      return false;
    }
    if (
      query.exts &&
      query.exts.length > 0 &&
      !query.exts.includes(asset.ext.toLowerCase())
    ) {
      return false;
    }
    if (relPrefix) {
      const normalizedRel = normalizeSlash(asset.rel_path)
        .replace(/^\/+|\/+$/g, "")
        .toLowerCase();
      if (query.exact_dir_only) {
        if (!normalizedRel.startsWith(`${relPrefix}/`)) return false;
        const rest = normalizedRel.slice(relPrefix.length + 1);
        if (rest.includes("/")) return false;
      } else {
        if (
          normalizedRel !== relPrefix &&
          !normalizedRel.startsWith(`${relPrefix}/`)
        ) {
          return false;
        }
      }
    } else if (query.exact_dir_only) {
      const normalizedRel = normalizeSlash(asset.rel_path).replace(
        /^\/+|\/+$/g,
        ""
      );
      if (normalizedRel.includes("/")) return false;
    }
    if (packFilter) {
      if ((asset.pack_name ?? "").toLowerCase() !== packFilter) return false;
    }
    if (query.min_rating && asset.rating < query.min_rating) return false;
    if (query.collection_id) {
      const colAssets = store.collectionAssetLinks.get(query.collection_id);
      if (!colAssets || !colAssets.has(asset.id)) return false;
    }
    if (query.tag_ids && query.tag_ids.length > 0) {
      const assetTags = store.assetTagLinks.get(asset.id) ?? new Set<number>();
      if (query.tag_mode === "or") {
        if (!query.tag_ids.some((tid) => assetTags.has(tid))) return false;
      } else {
        if (!query.tag_ids.every((tid) => assetTags.has(tid))) return false;
      }
    }
    if (
      query.duration_min_ms !== undefined &&
      query.duration_min_ms !== null
    ) {
      if ((asset.duration_ms ?? -1) < query.duration_min_ms) return false;
    }
    if (
      query.duration_max_ms !== undefined &&
      query.duration_max_ms !== null
    ) {
      if (
        asset.duration_ms === null ||
        asset.duration_ms > query.duration_max_ms
      ) {
        return false;
      }
    }
    if (query.orientation) {
      const w = asset.width ?? 0;
      const h = asset.height ?? 0;
      if (w <= 0 || h <= 0) return false;
      if (query.orientation === "landscape" && !(w > h)) return false;
      if (query.orientation === "portrait" && !(h > w)) return false;
      if (
        query.orientation === "square" &&
        Math.abs(w - h) > Math.max(w, h) * 0.08
      ) {
        return false;
      }
      if (query.orientation === "four_k" && !(w >= 3840 || h >= 2160)) {
        return false;
      }
    }
    if (targetLab) {
      const palette = store.colorsByAsset.get(asset.id) ?? [];
      if (palette.length === 0) return false;
      const minDist = Math.min(
        ...palette.map((c) => deltaE76(targetLab, [c.lab_l, c.lab_a, c.lab_b]))
      );
      if (minDist > tol) return false;
    }
    if (searchTokens.length > 0) {
      const haystack = [
        asset.filename,
        asset.rel_path,
        asset.ext,
        asset.font_family ?? "",
        asset.pack_name ?? "",
        asset.notes,
        ...getTagNamesForAsset(asset.id),
      ]
        .join(" ")
        .toLowerCase();
      if (!searchTokens.every((tok) => haystack.includes(tok))) return false;
    }
    return true;
  });

  const sortBy = query.sort_by ?? "mtime_desc";
  matched.sort((a, b) => {
    switch (sortBy) {
      case "mtime_asc":
        return a.mtime_ms - b.mtime_ms;
      case "name_asc":
        return a.filename.localeCompare(b.filename);
      case "name_desc":
        return b.filename.localeCompare(a.filename);
      case "size_desc":
        return b.size_bytes - a.size_bytes;
      case "rating_desc":
        return b.rating - a.rating || b.mtime_ms - a.mtime_ms;
      case "duration_desc":
        return (b.duration_ms ?? 0) - (a.duration_ms ?? 0);
      case "color_distance": {
        if (!targetLab) return b.mtime_ms - a.mtime_ms;
        const distOf = (id: number) => {
          const cols = store.colorsByAsset.get(id) ?? [];
          if (cols.length === 0) return 999;
          return Math.min(
            ...cols.map((c) => deltaE76(targetLab, [c.lab_l, c.lab_a, c.lab_b]))
          );
        };
        return distOf(a.id) - distOf(b.id);
      }
      case "relevance":
      case "mtime_desc":
      default:
        return b.mtime_ms - a.mtime_ms;
    }
  });

  return matched;
}

const BRANCH_DEFS: Array<{ key: CategoryBranchKey; kinds: AssetKind[] }> = [
  { key: "audio", kinds: ["audio"] },
  { key: "video", kinds: ["video"] },
  { key: "lut_preset", kinds: ["lut", "preset"] },
  { key: "font", kinds: ["font"] },
  { key: "image_design", kinds: ["image", "vector", "raw", "psd"] },
];

export const previewBackend = {
  listWatchedFolders(): WatchedFolderSummary[] {
    return store.folders.map((f) => {
      const inFolder = store.assets.filter((a) => a.folder_id === f.id);
      return {
        id: f.id,
        path: f.path,
        label: f.label,
        enabled: f.enabled,
        asset_count: inFolder.length,
        missing_count: inFolder.filter((a) => a.is_missing).length,
        online: true,
        last_scan_at: f.last_scan_at,
      };
    });
  },

  addWatchedFolder(path: string, label?: string | null): WatchedFolder {
    const cleanLabel =
      label?.trim() ||
      path.split(/[\\/]/).filter(Boolean).pop() ||
      "Folder Baru";
    const folder: WatchedFolder = {
      id: store.nextFolderId++,
      path,
      label: cleanLabel,
      enabled: true,
      last_scan_at: Date.now(),
      created_at: Date.now(),
    };
    store.folders = [...store.folders, folder];
    return folder;
  },

  removeWatchedFolder(folderId: number): RemoveSummary {
    const removed = store.assets.filter((a) => a.folder_id === folderId).length;
    store.folders = store.folders.filter((f) => f.id !== folderId);
    store.assets = store.assets.filter((a) => a.folder_id !== folderId);
    return { folder_id: folderId, removed_assets: removed };
  },

  triggerRescan(folderId?: number | null): ScanSummary[] {
    const targets = folderId
      ? store.folders.filter((f) => f.id === folderId)
      : store.folders;
    const now = Date.now();
    return targets.map((f) => {
      f.last_scan_at = now;
      const count = store.assets.filter((a) => a.folder_id === f.id).length;
      return {
        folder_id: f.id,
        scanned_total: count,
        inserted: 0,
        updated: 0,
        unchanged: count,
        marked_missing: 0,
        restored: 0,
        offline: false,
      };
    });
  },

  searchAssets(query: SearchQuery): SearchPage {
    const matched = evaluateQuery(query);
    const by_kind: Record<string, number> = {};
    for (const a of store.assets) {
      if (!a.is_missing) {
        by_kind[a.kind] = (by_kind[a.kind] ?? 0) + 1;
      }
    }
    const facets: SearchFacets = {
      by_kind,
      untagged_count: store.assets.filter((a) => {
        if (a.is_missing) return false;
        const set = store.assetTagLinks.get(a.id);
        return !set || set.size === 0;
      }).length,
      favorite_count: store.assets.filter(
        (a) => !a.is_missing && a.is_favorite
      ).length,
      missing_count: store.assets.filter((a) => a.is_missing).length,
    };

    const offset = Math.max(0, query.offset ?? 0);
    const limit = Math.min(500, Math.max(1, query.limit ?? 500));
    return {
      items: matched.slice(offset, offset + limit).map((a) => ({ ...a })),
      total: matched.length,
      facets,
    };
  },

  getAssetDetail(assetId: number): AssetDetail {
    const asset = store.assets.find((a) => a.id === assetId);
    if (!asset) {
      throw new Error(`Aset #${assetId} tidak ditemukan`);
    }
    const tagIds = store.assetTagLinks.get(assetId) ?? new Set<number>();
    const tags = store.tags.filter((t) => tagIds.has(t.id));
    const collections = store.collections.filter((c) => {
      if (c.is_smart) return false;
      return store.collectionAssetLinks.get(c.id)?.has(assetId) ?? false;
    });
    return {
      asset: { ...asset },
      colors: (store.colorsByAsset.get(assetId) ?? []).map((c) => ({ ...c })),
      tags,
      collections,
    };
  },

  listTags(): TagSummary[] {
    return store.tags.map((t) => {
      let count = 0;
      for (const link of store.assetTagLinks.values()) {
        if (link.has(t.id)) count++;
      }
      return { ...t, asset_count: count };
    });
  },

  mutateTags(req: TagMutation): TagSummary[] {
    switch (req.action) {
      case "create": {
        const clean = req.name.trim();
        if (
          clean &&
          !store.tags.some(
            (t) => t.name.toLowerCase() === clean.toLowerCase()
          )
        ) {
          store.tags.push({
            id: store.nextTagId++,
            name: clean,
            color_hex: req.color_hex,
          });
        }
        break;
      }
      case "rename": {
        const tag = store.tags.find((t) => t.id === req.tag_id);
        if (tag && req.name.trim()) tag.name = req.name.trim();
        break;
      }
      case "delete": {
        store.tags = store.tags.filter((t) => t.id !== req.tag_id);
        for (const set of store.assetTagLinks.values()) {
          set.delete(req.tag_id);
        }
        break;
      }
      case "attach": {
        for (const aid of req.asset_ids) {
          let set = store.assetTagLinks.get(aid);
          if (!set) {
            set = new Set<number>();
            store.assetTagLinks.set(aid, set);
          }
          for (const tid of req.tag_ids) set.add(tid);
        }
        break;
      }
      case "detach": {
        for (const aid of req.asset_ids) {
          const set = store.assetTagLinks.get(aid);
          if (!set) continue;
          for (const tid of req.tag_ids) set.delete(tid);
        }
        break;
      }
    }
    return this.listTags();
  },

  listCollections(): CollectionSummary[] {
    return store.collections.map((c) => {
      let asset_count = 0;
      if (c.is_smart && c.query_json) {
        try {
          asset_count = evaluateQuery(
            JSON.parse(c.query_json) as SearchQuery
          ).length;
        } catch {
          asset_count = 0;
        }
      } else {
        asset_count = store.collectionAssetLinks.get(c.id)?.size ?? 0;
      }
      return {
        id: c.id,
        name: c.name,
        is_smart: c.is_smart,
        query_json: c.query_json,
        sort_order: c.sort_order,
        asset_count,
      };
    });
  },

  mutateCollections(req: CollectionMutation): CollectionSummary[] {
    switch (req.action) {
      case "create": {
        const id = store.nextCollectionId++;
        store.collections.push({
          id,
          name: req.name.trim() || "Koleksi Baru",
          is_smart: req.is_smart,
          query_json: req.query_json,
          sort_order: store.collections.length,
          created_at: Date.now(),
        });
        if (!req.is_smart) {
          store.collectionAssetLinks.set(id, new Set<number>());
        }
        break;
      }
      case "rename": {
        const col = store.collections.find((c) => c.id === req.collection_id);
        if (col && req.name.trim()) col.name = req.name.trim();
        break;
      }
      case "update_smart_query": {
        const col = store.collections.find((c) => c.id === req.collection_id);
        if (col) col.query_json = req.query_json;
        break;
      }
      case "delete": {
        store.collections = store.collections.filter(
          (c) => c.id !== req.collection_id
        );
        store.collectionAssetLinks.delete(req.collection_id);
        break;
      }
      case "add_assets": {
        let set = store.collectionAssetLinks.get(req.collection_id);
        if (!set) {
          set = new Set<number>();
          store.collectionAssetLinks.set(req.collection_id, set);
        }
        for (const aid of req.asset_ids) set.add(aid);
        break;
      }
      case "remove_assets": {
        const set = store.collectionAssetLinks.get(req.collection_id);
        if (set) {
          for (const aid of req.asset_ids) set.delete(aid);
        }
        break;
      }
    }
    return this.listCollections();
  },

  updateAssetMeta(assetIds: number[], patch: AssetMetaPatch): number {
    let count = 0;
    const idSet = new Set(assetIds);
    for (const a of store.assets) {
      if (!idSet.has(a.id)) continue;
      if (patch.rating !== undefined && patch.rating !== null) {
        a.rating = Math.max(0, Math.min(5, patch.rating));
      }
      if (patch.is_favorite !== undefined && patch.is_favorite !== null) {
        a.is_favorite = patch.is_favorite;
      }
      if (patch.notes !== undefined && patch.notes !== null) {
        a.notes = patch.notes;
      }
      a.updated_at = Date.now();
      count++;
    }
    return count;
  },

  startNativeDrag(assetIds: number[]): DragResult {
    const valid = store.assets.filter(
      (a) => assetIds.includes(a.id) && !a.is_missing
    ).length;
    const skipped = assetIds.length - valid;
    return {
      status: valid > 0 ? "dropped" : "no_valid_files",
      dragged_count: valid,
      skipped_missing: Math.max(0, skipped),
    };
  },

  startNativeDragPaths(paths: string[]): DragResult {
    return {
      status: paths.length > 0 ? "dropped" : "no_valid_files",
      dragged_count: paths.length,
      skipped_missing: 0,
    };
  },

  copyAssetsToClipboard(assetIds: number[]): number {
    return store.assets.filter(
      (a) => assetIds.includes(a.id) && !a.is_missing
    ).length;
  },

  copyPathsToClipboard(paths: string[]): number {
    return paths.length;
  },

  getCacheStats(): CacheStats {
    return { ...store.cacheStats };
  },

  purgeOrphanCache(): PurgeResult {
    const freed = Math.min(store.cacheStats.total_bytes, 2_450_000);
    store.cacheStats.total_bytes = Math.max(
      0,
      store.cacheStats.total_bytes - freed
    );
    return { removed_files: freed > 0 ? 3 : 0, freed_bytes: freed };
  },

  getSettings(): AppSettingsResponse {
    const hasCustom = Boolean(store.settings.ffmpeg_path);
    return {
      settings: { ...store.settings },
      ffmpeg_status: {
        available: hasCustom,
        ffmpeg_path: store.settings.ffmpeg_path,
        ffprobe_path: store.settings.ffmpeg_path
          ? store.settings.ffmpeg_path.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1")
          : null,
        version: hasCustom ? "ffmpeg 7.1 (preview)" : null,
        source: hasCustom ? "custom" : null,
      },
    };
  },

  saveSettings(settings: AppSettings): AppSettingsResponse {
    store.settings = {
      ...settings,
      lut_sample_path: settings.lut_sample_rec709_path ?? settings.lut_sample_path,
    };
    return this.getSettings();
  },

  recheckFfmpeg(ffmpegDirOrExe?: string | null): AppSettingsResponse {
    if (ffmpegDirOrExe !== undefined && ffmpegDirOrExe !== null) {
      const clean = ffmpegDirOrExe.trim();
      store.settings.ffmpeg_path = clean
        ? clean.toLowerCase().endsWith(".exe")
          ? clean
          : `${clean.replace(/[\\/]+$/, "")}\\ffmpeg.exe`
        : null;
    }
    return this.getSettings();
  },

  setLutSpace(assetId: number, lutSpace: LutSpace): AssetDetail {
    const asset = store.assets.find((a) => a.id === assetId);
    if (!asset) {
      throw new Error(`Aset #${assetId} tidak ditemukan`);
    }
    asset.lut_space = lutSpace;
    asset.updated_at = Date.now();
    const logTag = store.tags.find((t) => t.name === "lut-log");
    const recTag = store.tags.find((t) => t.name === "lut-rec709");
    let link = store.assetTagLinks.get(assetId);
    if (!link) {
      link = new Set<number>();
      store.assetTagLinks.set(assetId, link);
    }
    if (logTag) link.delete(logTag.id);
    if (recTag) link.delete(recTag.id);
    const chosen = lutSpace === "log" ? logTag : recTag;
    if (chosen) link.add(chosen.id);
    return this.getAssetDetail(assetId);
  },

  setAssetAsLutSample(assetId: number, space: LutSpace): AppSettingsResponse {
    const asset = store.assets.find((a) => a.id === assetId);
    if (!asset) {
      throw new Error(`Aset #${assetId} tidak ditemukan`);
    }
    const thumb = asset.thumb_key ? PREVIEW_MEDIA.thumbs[asset.thumb_key] : null;
    if (thumb) {
      store.customSampleUrls[space] = thumb;
    }
    store.settings.lut_sample_preset = "custom";
    if (space === "log") {
      store.settings.lut_sample_log_path = asset.path;
    } else {
      store.settings.lut_sample_rec709_path = asset.path;
      store.settings.lut_sample_path = asset.path;
    }
    return this.getSettings();
  },

  async previewLutDataUrl(
    assetId: number,
    intensity: number,
    samplePreset?: LutSamplePreset | null,
    sampleSpace?: LutSpace | null
  ): Promise<string> {
    const asset = store.assets.find((a) => a.id === assetId);
    const space: LutSpace = sampleSpace ?? asset?.lut_space ?? "rec709";
    const sampleUrl = getPreviewSampleUrl(space, samplePreset ?? undefined);
    return renderPreviewGradedPhoto(sampleUrl, assetId, intensity, space);
  },

  scaffoldStructuredLibrary(
    basePath: string,
    folderName?: string | null
  ): ScaffoldResult {
    const cleanBase = basePath.trim().replace(/[\\/]+$/, "") || "D:\\Aset Kreatif";
    const cleanName = folderName?.trim() || "AssetDeck Library";
    const rootPath = `${cleanBase}\\${cleanName}`;
    const folder = this.addWatchedFolder(rootPath, cleanName);
    store.settings.onboarding_dismissed = true;
    return {
      root_path: rootPath,
      folder,
      created_dirs: STRUCTURED_SUBDIRS.map((sub) => `${rootPath}\\${sub.replace(/\//g, "\\")}`),
    };
  },

  getCategoryTree(): CategoryTree {
    const active = store.assets.filter((a) => !a.is_missing);
    const branches: CategoryBranch[] = BRANCH_DEFS.map((def) => {
      const items = active.filter((a) => def.kinds.includes(a.kind));
      const subMap = new Map<
        string,
        { name: string; rel_path_prefix: string; asset_count: number }
      >();
      for (const item of items) {
        const parts = normalizeSlash(item.rel_path).split("/").filter(Boolean);
        if (parts.length >= 2) {
          const name = parts[1];
          const prefix = `${parts[0]}/${parts[1]}`;
          const prev = subMap.get(prefix);
          if (prev) {
            prev.asset_count++;
          } else {
            subMap.set(prefix, { name, rel_path_prefix: prefix, asset_count: 1 });
          }
        }
      }
      return {
        key: def.key,
        kinds: def.kinds,
        asset_count: items.length,
        subfolders: Array.from(subMap.values()).sort(
          (a, b) => b.asset_count - a.asset_count
        ),
      };
    });

    const packMap = new Map<string, number>();
    for (const item of active) {
      if (item.pack_name) {
        packMap.set(item.pack_name, (packMap.get(item.pack_name) ?? 0) + 1);
      }
    }
    const packs = Array.from(packMap.entries())
      .map(([name, asset_count]) => ({ name, asset_count }))
      .sort((a, b) => b.asset_count - a.asset_count);

    return { branches, packs };
  },

  listFolderChildren(params?: {
    folder_id?: number | null;
    parent_prefix?: string | null;
    kinds?: AssetKind[];
    include_missing?: boolean;
  }): FolderListing {
    const parent = normalizeSlash(params?.parent_prefix ?? "").replace(
      /^\/+|\/+$/g,
      ""
    );
    const parentSegs = parent.split("/").filter(Boolean);
    const kindsSet =
      params?.kinds && params.kinds.length > 0 ? new Set(params.kinds) : null;
    const includeMissing = params?.include_missing ?? false;

    const targetFolders =
      params?.folder_id != null
        ? store.folders.filter((f) => f.id === params.folder_id)
        : store.folders.filter((f) => f.enabled);

    let currentAbsPath: string | null = null;
    let currentFolderId: number | null = params?.folder_id ?? null;
    if (targetFolders.length === 1) {
      currentFolderId = targetFolders[0].id;
      currentAbsPath = parent
        ? `${targetFolders[0].path}\\${parent.replace(/\//g, "\\")}`
        : targetFolders[0].path;
    } else if (parent && targetFolders.length > 0) {
      currentFolderId = targetFolders[0].id;
      currentAbsPath = `${targetFolders[0].path}\\${parent.replace(/\//g, "\\")}`;
    }

    const previewScore = (a: Asset): number => {
      if (a.index_status === "ready" && a.thumb_key && a.kind !== "lut" && a.kind !== "preset") {
        return 45;
      }
      if (a.index_status === "ready" && (a.kind === "lut" || a.kind === "preset")) {
        return 40;
      }
      if (a.kind === "audio" && a.waveform_peaks) return 32;
      if (a.kind === "font") return 28;
      if (a.kind === "lut" || a.kind === "preset") return 20;
      return 12;
    };

    const buckets = new Map<
      string,
      {
        node: FolderPreviewNode;
        subDirs: Set<string>;
        candidates: Asset[];
      }
    >();

    let directAssetCount = 0;
    let totalAssetCount = 0;

    for (const asset of store.assets) {
      if (!includeMissing && asset.is_missing) continue;
      if (params?.folder_id != null && asset.folder_id !== params.folder_id) {
        continue;
      }
      if (kindsSet && !kindsSet.has(asset.kind)) continue;

      const rSegs = normalizeSlash(asset.rel_path).split("/").filter(Boolean);
      if (rSegs.length <= parentSegs.length) continue;
      const prefixOk = parentSegs.every(
        (seg, idx) => seg.toLowerCase() === rSegs[idx].toLowerCase()
      );
      if (!prefixOk) continue;

      const rest = rSegs.slice(parentSegs.length);
      totalAssetCount++;
      if (rest.length === 1) {
        directAssetCount++;
        continue;
      }

      const childName = rest[0];
      const childPrefix = parent ? `${parent}/${childName}` : childName;
      const key = childPrefix.toLowerCase();
      let entry = buckets.get(key);
      if (!entry) {
        const wf = store.folders.find((f) => f.id === asset.folder_id);
        entry = {
          node: {
            name: childName,
            rel_path_prefix: childPrefix,
            folder_id: asset.folder_id,
            abs_path: wf
              ? `${wf.path}\\${childPrefix.replace(/\//g, "\\")}`
              : null,
            asset_count: 0,
            direct_asset_count: 0,
            subfolder_count: 0,
            total_bytes: 0,
            kind_counts: {},
            preview_assets: [],
          },
          subDirs: new Set<string>(),
          candidates: [],
        };
        buckets.set(key, entry);
      }

      entry.node.asset_count++;
      entry.node.total_bytes += asset.size_bytes;
      entry.node.kind_counts[asset.kind] =
        (entry.node.kind_counts[asset.kind] ?? 0) + 1;
      if (rest.length === 2) {
        entry.node.direct_asset_count++;
      } else {
        entry.subDirs.add(rest[1].toLowerCase());
      }
      entry.candidates.push(asset);
    }

    const collator = new Intl.Collator(undefined, {
      numeric: true,
      sensitivity: "base",
    });

    const children: FolderPreviewNode[] = Array.from(buckets.values())
      .map(({ node, subDirs, candidates }) => {
        candidates.sort((a, b) => {
          const diff = previewScore(b) - previewScore(a);
          return diff !== 0 ? diff : a.id - b.id;
        });
        const picked: Asset[] = [];
        const seenKinds = new Set<string>();
        for (const cand of candidates) {
          if (picked.length >= 4) break;
          if (!seenKinds.has(cand.kind)) {
            seenKinds.add(cand.kind);
            picked.push({ ...cand });
          }
        }
        if (picked.length < 4) {
          const pickedIds = new Set(picked.map((p) => p.id));
          for (const cand of candidates) {
            if (picked.length >= 4) break;
            if (!pickedIds.has(cand.id)) {
              picked.push({ ...cand });
            }
          }
        }
        return {
          ...node,
          subfolder_count: subDirs.size,
          preview_assets: picked,
        };
      })
      .sort((a, b) => collator.compare(a.name, b.name));

    return {
      parent_prefix: parent,
      current_abs_path: currentAbsPath,
      current_folder_id: currentFolderId,
      direct_asset_count: directAssetCount,
      total_asset_count: totalAssetCount,
      children,
    };
  },

  planLibraryOrganization(req: OrganizePlanRequest): OrganizePlan {
    const src = req.source_dir.trim() || "D:\\Unduhan Mentah\\Campur";
    const dst = req.target_root.trim() || "D:\\Aset Kreatif\\AssetDeck Library";
    const std = req.standardize_names;

    const samples: Array<{
      srcName: string;
      sub: string;
      stdName: string;
      kind: AssetKind;
      cls: string;
      bytes: number;
      pack: string | null;
      collision: boolean;
    }> = [
      {
        srcName: "Sony SLog3 Teal Amber FINAL (1).cube",
        sub: "03. LUT & Preset/LUT Log",
        stdName: "LUT-LOG_CinemaPack_Teal_Amber.cube",
        kind: "lut",
        cls: "LUT Log",
        bytes: 942_120,
        pack: "CinemaPack",
        collision: false,
      },
      {
        srcName: "Kodak 2383 Rec709 Copy.cube",
        sub: "03. LUT & Preset/LUT Rec709",
        stdName: "LUT-709_CinemaPack_Kodak_2383.cube",
        kind: "lut",
        cls: "LUT Rec709",
        bytes: 318_400,
        pack: "CinemaPack",
        collision: false,
      },
      {
        srcName: "Editorial Matte V2.xmp",
        sub: "03. LUT & Preset/Preset Lightroom",
        stdName: "XMP_Editorial_Matte_V2.xmp",
        kind: "preset",
        cls: "Preset Lightroom",
        bytes: 18_420,
        pack: "Editorial",
        collision: false,
      },
      {
        srcName: "Whoosh Fast Transition (2).wav",
        sub: "01. Audio/SFX",
        stdName: "SFX_Whoosh_Fast_Transition_02.wav",
        kind: "audio",
        cls: "SFX",
        bytes: 1_420_000,
        pack: "WhooshPack",
        collision: true,
      },
      {
        srcName: "House Groove 122bpm Master.mp3",
        sub: "01. Audio/BGM",
        stdName: "BGM_House_Groove_122bpm.mp3",
        kind: "audio",
        cls: "BGM",
        bytes: 4_890_000,
        pack: "StudioBGM",
        collision: false,
      },
      {
        srcName: "Drone Bridge 4K60.mp4",
        sub: "02. Video/B-Roll",
        stdName: "VID_Drone_Bridge_4K60.mp4",
        kind: "video",
        cls: "B-Roll",
        bytes: 148_400_000,
        pack: "Drone",
        collision: false,
      },
    ];

    const items: OrganizePlanItem[] = samples.map((s) => {
      const filename = std ? s.stdName : s.srcName;
      return {
        source_path: `${src}\\${s.srcName}`,
        target_path: `${dst}\\${s.sub.replace(/\//g, "\\")}\\${filename}`,
        target_subfolder: s.sub,
        new_filename: filename,
        kind: s.kind,
        classification: s.cls,
        size_bytes: s.bytes,
        pack_name: s.pack,
        collision_renamed: s.collision,
      };
    });

    return {
      source_dir: src,
      target_root: dst,
      mode: req.mode,
      standardize_names: req.standardize_names,
      items,
      total_files: items.length,
      total_bytes: items.reduce((acc, i) => acc + i.size_bytes, 0),
      skipped_unsupported: 2,
    };
  },

  executeLibraryOrganization(
    req: OrganizeExecuteRequest
  ): OrganizeExecutionResult {
    const batchId = `batch_${Date.now()}`;
    store.undoBatches = [
      {
        batch_id: batchId,
        created_at: Date.now(),
        mode: req.mode,
        source_dir: req.source_dir,
        target_root: req.target_root,
        item_count: req.items.length,
        reverted: false,
      },
      ...store.undoBatches,
    ];
    return {
      batch_id: batchId,
      mode: req.mode,
      succeeded: req.items.length,
      failed: 0,
      errors: [],
      target_folder_id: store.folders[0]?.id ?? null,
    };
  },

  listUndoBatches(): UndoBatchSummary[] {
    return store.undoBatches.map((b) => ({ ...b }));
  },

  undoOrganizationBatch(batchId: string): UndoExecutionResult {
    const target = store.undoBatches.find((b) => b.batch_id === batchId);
    if (!target) {
      return {
        batch_id: batchId,
        reverted_count: 0,
        failed_count: 1,
        errors: ["Batch tidak ditemukan"],
      };
    }
    target.reverted = true;
    return {
      batch_id: batchId,
      reverted_count: target.item_count,
      failed_count: 0,
      errors: [],
    };
  },

  exportAudioTrim(
    assetId: number,
    startMs: number,
    endMs: number
  ): AudioTrimResult {
    const asset = store.assets.find((a) => a.id === assetId);
    const dur = Math.max(100, Math.round(endMs - startMs));
    const sr = asset?.sample_rate ?? 48_000;
    const ch = asset?.channels ?? 2;
    const sizeBytes = 44 + Math.round((dur / 1000) * sr * ch * 2);
    const base = (asset?.filename ?? `audio_${assetId}`).replace(/\.[^.]+$/, "");
    return {
      path: `C:\\Users\\Preview\\AppData\\Local\\AssetDeck\\cache\\trims\\${base}_${Math.round(startMs)}_${Math.round(endMs)}.wav`,
      duration_ms: dur,
      sample_rate: sr,
      channels: ch,
      size_bytes: sizeBytes,
    };
  },

  findDuplicates(): DuplicateReport {
    const byHash = new Map<string, Asset[]>();
    let hashedFiles = 0;
    for (const a of store.assets) {
      if (a.is_missing || !a.content_hash) continue;
      hashedFiles++;
      const list = byHash.get(a.content_hash) ?? [];
      list.push({ ...a });
      byHash.set(a.content_hash, list);
    }

    const groups: DuplicateGroup[] = [];
    for (const [hash, list] of byHash.entries()) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.created_at - b.created_at);
      const sizeBytes = list[0].size_bytes;
      groups.push({
        content_hash: hash,
        size_bytes: sizeBytes,
        reclaimable_bytes: sizeBytes * (list.length - 1),
        assets: list,
      });
    }
    groups.sort((a, b) => b.reclaimable_bytes - a.reclaimable_bytes);

    return {
      groups,
      total_groups: groups.length,
      total_duplicate_files: groups.reduce(
        (acc, g) => acc + (g.assets.length - 1),
        0
      ),
      total_reclaimable_bytes: groups.reduce(
        (acc, g) => acc + g.reclaimable_bytes,
        0
      ),
      hashed_files: hashedFiles,
    };
  },

  trashDuplicateAssets(assetIds: number[]): TrashDuplicatesResult {
    const reqSet = new Set(assetIds);
    const byHash = new Map<string, Asset[]>();
    for (const a of store.assets) {
      if (a.is_missing || !a.content_hash) continue;
      const list = byHash.get(a.content_hash) ?? [];
      list.push(a);
      byHash.set(a.content_hash, list);
    }

    const approvedToDelete = new Set<number>();
    const skipped: number[] = [];
    let freed = 0;

    for (const id of reqSet) {
      const target = store.assets.find((a) => a.id === id);
      if (!target || !target.content_hash) {
        skipped.push(id);
        continue;
      }
      const group = byHash.get(target.content_hash) ?? [];
      const remaining = group.filter(
        (item) => item.id !== id && !approvedToDelete.has(item.id)
      );
      if (remaining.length === 0) {
        skipped.push(id);
        continue;
      }
      approvedToDelete.add(id);
      freed += target.size_bytes;
    }

    if (approvedToDelete.size > 0) {
      store.assets = store.assets.filter((a) => !approvedToDelete.has(a.id));
    }

    return {
      trashed_count: approvedToDelete.size,
      freed_bytes: freed,
      skipped_ids: skipped,
      errors: [],
    };
  },
};
