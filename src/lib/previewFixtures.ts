import { deltaE76, hexToRgb, rgbToLab } from "./format";
import type {
  AppSettings,
  AppSettingsResponse,
  Asset,
  AssetColor,
  AssetDetail,
  AssetMetaPatch,
  CacheStats,
  Collection,
  CollectionMutation,
  CollectionSummary,
  DragResult,
  PurgeResult,
  RemoveSummary,
  ScanSummary,
  SearchFacets,
  SearchPage,
  SearchQuery,
  Tag,
  TagMutation,
  TagSummary,
  WatchedFolder,
  WatchedFolderSummary,
} from "./types";

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

function createToneWavDataUrl(freqHz: number): string {
  const sampleRate = 8000;
  const durationSec = 1.2;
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
    const env = Math.min(1, t * 18) * Math.exp(-t * 3.2);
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

function makeAnamorphicHarborRawSvg(): string {
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">
      <defs>
        <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#131c2e"/>
          <stop offset="48%" stop-color="#2b4162"/>
          <stop offset="68%" stop-color="#c4824c"/>
          <stop offset="72%" stop-color="#1d2b3f"/>
          <stop offset="100%" stop-color="#0f1726"/>
        </linearGradient>
        <linearGradient id="streak" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#f2b872" stop-opacity="0"/>
          <stop offset="50%" stop-color="#f2b872" stop-opacity="0.85"/>
          <stop offset="100%" stop-color="#f2b872" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect width="480" height="320" fill="url(#dusk)"/>
      <rect y="0" width="480" height="24" fill="#0b0e14"/>
      <rect y="296" width="480" height="24" fill="#0b0e14"/>
      <path d="M46 218 V120 L132 82 M46 144 H116 M78 218 V106 M78 134 L46 164 M78 164 L46 194" stroke="#111827" stroke-width="5" fill="none"/>
      <path d="M320 218 V146 L392 118 M352 218 V134 M320 162 H380" stroke="#111827" stroke-width="4" fill="none"/>
      <rect x="0" y="214" width="480" height="10" fill="#111827"/>
      <rect x="148" y="206" width="84" height="10" fill="#182235"/>
      <rect x="236" y="196" width="42" height="20" fill="#151f30"/>
      <rect x="96" y="212" width="150" height="3" fill="url(#streak)"/>
      <rect x="280" y="212" width="110" height="2.5" fill="url(#streak)"/>
      <rect x="130" y="236" width="110" height="2.5" fill="url(#streak)" opacity="0.6"/>
      <rect x="155" y="252" width="76" height="2" fill="url(#streak)" opacity="0.45"/>
      <rect x="304" y="242" width="68" height="2" fill="url(#streak)" opacity="0.5"/>
      <rect x="18" y="268" width="444" height="1" fill="#8ca4c4" opacity="0.16"/>
    </svg>
  `);
}

function makeAerialBridgeSvg(): string {
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270">
      <defs>
        <linearGradient id="river" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#111d2c"/>
          <stop offset="55%" stop-color="#1e354d"/>
          <stop offset="100%" stop-color="#101b29"/>
        </linearGradient>
      </defs>
      <rect width="480" height="270" fill="url(#river)"/>
      <g stroke="#5b7ea1" stroke-opacity="0.16" stroke-width="1">
        <path d="M0 44 Q120 34 240 48 T480 40" fill="none"/>
        <path d="M0 112 Q140 124 280 108 T480 118" fill="none"/>
        <path d="M0 218 Q160 206 320 222 T480 212" fill="none"/>
      </g>
      <polygon points="0,162 480,74 480,126 0,214" fill="#232c3b"/>
      <line x1="0" y1="188" x2="480" y2="100" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="10 8" opacity="0.7"/>
      <line x1="0" y1="164" x2="480" y2="76" stroke="#cbd5e1" stroke-width="1.5" opacity="0.45"/>
      <line x1="0" y1="212" x2="480" y2="124" stroke="#cbd5e1" stroke-width="1.5" opacity="0.45"/>
      <g stroke="#d8e3f0" stroke-width="1.2" opacity="0.5">
        <line x1="214" y1="42" x2="96" y2="152"/>
        <line x1="214" y1="42" x2="146" y2="142"/>
        <line x1="214" y1="42" x2="276" y2="118"/>
        <line x1="214" y1="42" x2="334" y2="106"/>
      </g>
      <rect x="206" y="34" width="16" height="176" rx="3" fill="#405881" transform="rotate(-10 214 122)"/>
      <circle cx="92" cy="171" r="3" fill="#f0a960"/>
      <circle cx="176" cy="156" r="3" fill="#f0a960"/>
      <circle cx="294" cy="134" r="3" fill="#f0a960"/>
      <circle cx="392" cy="116" r="3" fill="#f0a960"/>
    </svg>
  `);
}

function makeFilmBurnOverlaySvg(): string {
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270">
      <defs>
        <radialGradient id="burnA" cx="72%" cy="38%" r="58%">
          <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.92"/>
          <stop offset="42%" stop-color="#c2410c" stop-opacity="0.62"/>
          <stop offset="100%" stop-color="#141118" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="burnB" cx="22%" cy="74%" r="44%">
          <stop offset="0%" stop-color="#ea580c" stop-opacity="0.72"/>
          <stop offset="60%" stop-color="#4c1d24" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#141118" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="480" height="270" fill="#121016"/>
      <rect width="480" height="270" fill="url(#burnA)"/>
      <rect width="480" height="270" fill="url(#burnB)"/>
      <rect x="0" y="0" width="28" height="270" fill="#090a0e"/>
      <rect x="452" y="0" width="28" height="270" fill="#090a0e"/>
      <g fill="#222633">
        <rect x="7" y="18" width="14" height="22" rx="3"/>
        <rect x="7" y="64" width="14" height="22" rx="3"/>
        <rect x="7" y="110" width="14" height="22" rx="3"/>
        <rect x="7" y="156" width="14" height="22" rx="3"/>
        <rect x="7" y="202" width="14" height="22" rx="3"/>
        <rect x="459" y="18" width="14" height="22" rx="3"/>
        <rect x="459" y="64" width="14" height="22" rx="3"/>
        <rect x="459" y="110" width="14" height="22" rx="3"/>
        <rect x="459" y="156" width="14" height="22" rx="3"/>
        <rect x="459" y="202" width="14" height="22" rx="3"/>
      </g>
      <rect x="34" y="16" width="412" height="238" rx="4" fill="none" stroke="#f8fafc" stroke-opacity="0.14"/>
    </svg>
  `);
}

function makeStudioCameraCutoutSvg(): string {
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">
      <defs>
        <linearGradient id="body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#3a4252"/>
          <stop offset="100%" stop-color="#1c212c"/>
        </linearGradient>
        <radialGradient id="glass" cx="38%" cy="34%" r="64%">
          <stop offset="0%" stop-color="#8ba8d6" stop-opacity="0.72"/>
          <stop offset="48%" stop-color="#1e3a4c"/>
          <stop offset="100%" stop-color="#0d131c"/>
        </radialGradient>
      </defs>
      <g transform="translate(88,52)">
        <rect x="24" y="38" width="256" height="172" rx="18" fill="url(#body)" stroke="#64748b" stroke-opacity="0.45" stroke-width="2"/>
        <path d="M98 38 L118 12 H186 L206 38 Z" fill="#2c3342" stroke="#64748b" stroke-opacity="0.45" stroke-width="2"/>
        <rect x="44" y="24" width="32" height="14" rx="4" fill="#c97b52"/>
        <circle cx="164" cy="126" r="64" fill="#11151d" stroke="#94a3b8" stroke-opacity="0.45" stroke-width="3"/>
        <circle cx="164" cy="126" r="50" fill="#1a2230" stroke="#475569" stroke-width="2"/>
        <circle cx="164" cy="126" r="38" fill="url(#glass)"/>
        <circle cx="148" cy="110" r="9" fill="#f1f5f9" opacity="0.5"/>
        <circle cx="248" cy="70" r="6" fill="#2dd4bf"/>
      </g>
    </svg>
  `);
}

function makeBroadcastLowerThirdPsdSvg(): string {
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">
      <rect width="480" height="320" fill="#141923"/>
      <rect x="24" y="20" width="432" height="280" fill="none" stroke="#64748b" stroke-opacity="0.32" stroke-dasharray="6 4"/>
      <rect x="44" y="36" width="392" height="248" fill="none" stroke="#64748b" stroke-opacity="0.2" stroke-dasharray="4 4"/>
      <rect x="348" y="44" width="76" height="20" rx="4" fill="#232c3d"/>
      <rect x="358" y="51" width="56" height="6" rx="2" fill="#94a3b8"/>
      <g transform="translate(52,202)">
        <rect x="0" y="0" width="296" height="64" rx="8" fill="#1e2738" stroke="#8ba8d6" stroke-opacity="0.45"/>
        <rect x="14" y="14" width="6" height="36" rx="3" fill="#2dd4bf"/>
        <rect x="32" y="16" width="164" height="12" rx="3" fill="#f1f5f9"/>
        <rect x="32" y="36" width="118" height="8" rx="2" fill="#94a3b8"/>
        <rect x="234" y="20" width="48" height="22" rx="4" fill="#405881"/>
      </g>
    </svg>
  `);
}

function makeDekSlateVectorSvg(): string {
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">
      <g transform="translate(150,70)">
        <path d="M18 158 V46 L46 18 H158 L116 60 H60 V116 Z" fill="#8ba8d6"/>
        <path d="M32 172 L172 32 V84 L84 172 Z" fill="#405881"/>
        <path d="M114 172 L172 114 V172 Z" fill="#2dd4bf"/>
      </g>
    </svg>
  `);
}

function makeColorCheckerLutSvg(
  patches: string[],
  ramp: [string, string, string],
  label: string
): string {
  const rects = patches
    .slice(0, 12)
    .map((hex, i) => {
      const col = i % 6;
      const row = Math.floor(i / 6);
      const x = 30 + col * 72;
      const y = 132 + row * 72;
      return `<rect x="${x}" y="${y}" width="60" height="58" rx="6" fill="${hex}" stroke="#ffffff" stroke-opacity="0.16"/>`;
    })
    .join("");
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300">
      <defs>
        <linearGradient id="lutRamp" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="${ramp[0]}"/>
          <stop offset="50%" stop-color="${ramp[1]}"/>
          <stop offset="100%" stop-color="${ramp[2]}"/>
        </linearGradient>
      </defs>
      <rect width="480" height="300" fill="#131720"/>
      <rect x="30" y="28" width="420" height="58" rx="8" fill="url(#lutRamp)"/>
      <g>
        <rect x="30" y="98" width="70" height="18" rx="3" fill="#181c22"/>
        <rect x="100" y="98" width="70" height="18" rx="3" fill="#3b4252"/>
        <rect x="170" y="98" width="70" height="18" rx="3" fill="#64748b"/>
        <rect x="240" y="98" width="70" height="18" rx="3" fill="#94a3b8"/>
        <rect x="310" y="98" width="70" height="18" rx="3" fill="#cbd5e1"/>
        <rect x="380" y="98" width="70" height="18" rx="3" fill="#f1f5f9"/>
      </g>
      ${rects}
      <text x="450" y="286" fill="#94a3b8" font-size="11" font-family="monospace" text-anchor="end">${label}</text>
    </svg>
  `);
}

function makeBridgeSpriteSvg(): string {
  const frames: string[] = [];
  for (let i = 0; i < 10; i++) {
    const x = i * 320;
    const shift = i * 16;
    const sec = (i * 1.2).toFixed(1);
    frames.push(`
      <g>
        <rect x="${x}" y="0" width="320" height="180" fill="#132234"/>
        <polygon points="${x},118 ${x + 320},54 ${x + 320},92 ${x},156" fill="#253042"/>
        <rect x="${x + 120 + shift * 0.6}" y="22" width="12" height="122" rx="2" fill="#405881"/>
        <circle cx="${x + 70 + shift}" cy="108" r="3" fill="#f0a960"/>
        <circle cx="${x + 190 + shift * 0.4}" cy="84" r="3" fill="#f0a960"/>
        <rect x="${x + 10}" y="10" width="52" height="18" rx="4" fill="#0d1017" opacity="0.78"/>
        <text x="${x + 36}" y="23" fill="#f1f5f9" font-size="10" font-family="monospace" text-anchor="middle">00:0${sec}</text>
      </g>
    `);
  }
  return svgToDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3200 180" width="3200" height="180">${frames.join("")}</svg>`
  );
}

function makeFilmBurnSpriteSvg(): string {
  const frames: string[] = [];
  for (let i = 0; i < 10; i++) {
    const x = i * 320;
    const cx = x + 48 + i * 26;
    const r = 46 + (i % 4) * 14;
    const sec = (i * 0.5).toFixed(1);
    frames.push(`
      <g>
        <rect x="${x}" y="0" width="320" height="180" fill="#121016"/>
        <circle cx="${cx}" cy="90" r="${r}" fill="#ea580c" opacity="0.65"/>
        <circle cx="${cx + 22}" cy="76" r="${Math.round(r * 0.55)}" fill="#f59e0b" opacity="0.8"/>
        <rect x="${x}" y="0" width="14" height="180" fill="#090a0e"/>
        <rect x="${x + 306}" y="0" width="14" height="180" fill="#090a0e"/>
        <rect x="${x + 20}" y="10" width="52" height="18" rx="4" fill="#0d1017" opacity="0.78"/>
        <text x="${x + 46}" y="23" fill="#f1f5f9" font-size="10" font-family="monospace" text-anchor="middle">00:0${sec}</text>
      </g>
    `);
  }
  return svgToDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3200 180" width="3200" height="180">${frames.join("")}</svg>`
  );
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
      env = 0.35 + 0.45 * Math.sin(t * Math.PI) + 0.14 * Math.sin(t * 17 + seed);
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

export const PREVIEW_LUT_BEFORE_SVG = makeColorCheckerLutSvg(
  [
    "#735a4b",
    "#c49c87",
    "#60758c",
    "#5b6d54",
    "#7d7291",
    "#63948b",
    "#c97c42",
    "#4f6590",
    "#b05b62",
    "#5e4c6d",
    "#8da356",
    "#d4a448",
  ],
  ["#283342", "#69798c", "#c8d0db"],
  "S-LOG3 NETRAL"
);

export const PREVIEW_LUT_AFTER_MAP: Record<number, string> = {
  7: makeColorCheckerLutSvg(
    [
      "#594238",
      "#d49876",
      "#295e6a",
      "#36635b",
      "#485c75",
      "#2aa89c",
      "#e0843c",
      "#254f70",
      "#ba4b4d",
      "#364059",
      "#588560",
      "#e8a446",
    ],
    ["#122733", "#1f6a73", "#e69c57"],
    "TEAL AMBER 33"
  ),
  8: makeColorCheckerLutSvg(
    [
      "#6e4b35",
      "#d9aa82",
      "#4c6070",
      "#636b45",
      "#786066",
      "#6e8c78",
      "#d9873d",
      "#45526b",
      "#b85c4f",
      "#594148",
      "#9ba14f",
      "#e3b154",
    ],
    ["#2b211a", "#7a5b43", "#e3ba86"],
    "KODAK WARM 17"
  ),
};

export interface PreviewMediaMap {
  thumbs: Record<string, string>;
  sprites: Record<string, string>;
  files: Record<number, string>;
}

export const PREVIEW_MEDIA: PreviewMediaMap = {
  thumbs: {
    "a100000000000000000000000000000000000000000000000000000000000001":
      makeAnamorphicHarborRawSvg(),
    "a100000000000000000000000000000000000000000000000000000000000002":
      makeDekSlateVectorSvg(),
    "a100000000000000000000000000000000000000000000000000000000000003":
      makeStudioCameraCutoutSvg(),
    "a100000000000000000000000000000000000000000000000000000000000004":
      makeBroadcastLowerThirdPsdSvg(),
    "a100000000000000000000000000000000000000000000000000000000000005":
      makeAerialBridgeSvg(),
    "a100000000000000000000000000000000000000000000000000000000000006":
      makeFilmBurnOverlaySvg(),
    "a100000000000000000000000000000000000000000000000000000000000007":
      PREVIEW_LUT_AFTER_MAP[7],
    "a100000000000000000000000000000000000000000000000000000000000008":
      PREVIEW_LUT_AFTER_MAP[8],
  },
  sprites: {
    "a100000000000000000000000000000000000000000000000000000000000005":
      makeBridgeSpriteSvg(),
    "a100000000000000000000000000000000000000000000000000000000000006":
      makeFilmBurnSpriteSvg(),
  },
  files: {
    9: createToneWavDataUrl(440),
    10: createToneWavDataUrl(330),
    11: createToneWavDataUrl(528),
  },
};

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
  nextTagId: number;
  nextCollectionId: number;
  nextFolderId: number;
}

function createInitialPreviewStore(): PreviewStore {
  const now = 1765420000000;
  const isEmptyPreview =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("preview") === "empty";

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
        ffmpeg_path: null,
        lut_sample_path: null,
        hover_audio: true,
        cache_limit_mb: 2048,
      },
      cacheStats: { thumb_count: 0, sprite_count: 0, total_bytes: 0 },
      nextTagId: 1,
      nextCollectionId: 1,
      nextFolderId: 1,
    };
  }

  const folders: WatchedFolder[] = [
    {
      id: 1,
      path: "D:\\Aset Kreatif\\SFX & Audio",
      label: "SFX & Audio",
      enabled: true,
      last_scan_at: now - 300_000,
      created_at: now - 86_400_000,
    },
    {
      id: 2,
      path: "D:\\Aset Kreatif\\B-Roll & LUT",
      label: "B-Roll & LUT",
      enabled: true,
      last_scan_at: now - 240_000,
      created_at: now - 80_000_000,
    },
    {
      id: 3,
      path: "D:\\Aset Kreatif\\Foto RAW & Desain",
      label: "Foto RAW & Desain",
      enabled: true,
      last_scan_at: now - 180_000,
      created_at: now - 72_000_000,
    },
  ];

  const assets: Asset[] = [
    {
      id: 1,
      folder_id: 3,
      path: "D:\\Aset Kreatif\\Foto RAW & Desain\\DSC04812_Senja_Pelabuhan.ARW",
      rel_path: "SonyA7\\DSC04812_Senja_Pelabuhan.ARW",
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
      dominant_hex: "#2B4162",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000001",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 5,
      is_favorite: true,
      notes: "Foto liputan pelabuhan Sony A7 IV ISO 200 f/2.8",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 3_600_000,
      updated_at: now - 1_200_000,
    },
    {
      id: 2,
      folder_id: 3,
      path: "D:\\Aset Kreatif\\Foto RAW & Desain\\Mark_Dek_Slate.svg",
      rel_path: "Vektor\\Mark_Dek_Slate.svg",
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
      dominant_hex: "#405881",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000002",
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
      folder_id: 3,
      path: "D:\\Aset Kreatif\\Foto RAW & Desain\\Kamera_Studio_Cutout.png",
      rel_path: "Studio\\Kamera_Studio_Cutout.png",
      filename: "Kamera_Studio_Cutout.png",
      ext: "png",
      kind: "image",
      size_bytes: 8_240_500,
      mtime_ms: now - 7_200_000,
      width: 2400,
      height: 3000,
      duration_ms: null,
      sample_rate: null,
      channels: null,
      font_family: null,
      font_style: null,
      lut_size: null,
      dominant_hex: "#3A4252",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000003",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "Objek kamera transparan siap tempel untuk poster",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 7_200_000,
      updated_at: now - 2_000_000,
    },
    {
      id: 4,
      folder_id: 3,
      path: "D:\\Aset Kreatif\\Foto RAW & Desain\\Template_LowerThird_Berita.psd",
      rel_path: "PSD\\Template_LowerThird_Berita.psd",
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
      dominant_hex: "#1E2738",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000004",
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
      folder_id: 2,
      path: "D:\\Aset Kreatif\\B-Roll & LUT\\Broll_Drone_Jembatan_4K.mp4",
      rel_path: "Drone\\Broll_Drone_Jembatan_4K.mp4",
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
      dominant_hex: "#1E354D",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000005",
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
      folder_id: 2,
      path: "D:\\Aset Kreatif\\B-Roll & LUT\\Overlay_FilmBurn_Transisi.mov",
      rel_path: "Overlay\\Overlay_FilmBurn_Transisi.mov",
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
      dominant_hex: "#C2410C",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000006",
      sprite_frames: 10,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "Pakai mode Screen untuk transisi potongan adegan",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 6_100_000,
      updated_at: now - 1_500_000,
    },
    {
      id: 7,
      folder_id: 2,
      path: "D:\\Aset Kreatif\\B-Roll & LUT\\SLog3_Teal_Amber_Konser.cube",
      rel_path: "LUT\\SLog3_Teal_Amber_Konser.cube",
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
      dominant_hex: "#1F6A73",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000007",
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
      folder_id: 2,
      path: "D:\\Aset Kreatif\\B-Roll & LUT\\Kodak_Warm_Documenter.cube",
      rel_path: "LUT\\Kodak_Warm_Documenter.cube",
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
      dominant_hex: "#7A5B43",
      thumb_key: "a100000000000000000000000000000000000000000000000000000000000008",
      sprite_frames: 0,
      waveform_peaks: null,
      rating: 4,
      is_favorite: false,
      notes: "Nada kulit hangat untuk wawancara dalam ruang",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 11_200_000,
      updated_at: now - 4_200_000,
    },
    {
      id: 9,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\SFX & Audio\\Whoosh_Cepat_Transisi.wav",
      rel_path: "Transisi\\Whoosh_Cepat_Transisi.wav",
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
      id: 10,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\SFX & Audio\\Sub_Boom_Impact.wav",
      rel_path: "Impact\\Sub_Boom_Impact.wav",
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
      id: 11,
      folder_id: 1,
      path: "D:\\Aset Kreatif\\SFX & Audio\\Ambient_Ruang_Liputan.mp3",
      rel_path: "BGM\\Ambient_Ruang_Liputan.mp3",
      filename: "Ambient_Ruang_Liputan.mp3",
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
      dominant_hex: null,
      thumb_key: null,
      sprite_frames: 0,
      waveform_peaks: makeWaveform(3, "pad"),
      rating: 3,
      is_favorite: false,
      notes: "",
      is_missing: false,
      index_status: "ready",
      error_msg: null,
      created_at: now - 14_000_000,
      updated_at: now - 7_000_000,
    },
    {
      id: 12,
      folder_id: 3,
      path: "D:\\Aset Kreatif\\Foto RAW & Desain\\Geist-Variable.ttf",
      rel_path: "Font\\Geist-Variable.ttf",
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
      id: 13,
      folder_id: 3,
      path: "D:\\Aset Kreatif\\Foto RAW & Desain\\GeistMono-Variable.ttf",
      rel_path: "Font\\GeistMono-Variable.ttf",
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
      id: 14,
      folder_id: 2,
      path: "E:\\Arsip Eksternal\\Clip_Cadangan_KameraB.mp4",
      rel_path: "Arsip\\Clip_Cadangan_KameraB.mp4",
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
    [1, colorsFromHexes(["#2B4162", "#131C2E", "#C4824C", "#F2B872", "#8CA4C4"])],
    [2, colorsFromHexes(["#405881", "#8BA8D6", "#0F766E", "#2DD4BF", "#181C27"])],
    [3, colorsFromHexes(["#3A4252", "#1C212C", "#8BA8D6", "#C97B52", "#2DD4BF"])],
    [4, colorsFromHexes(["#1E2738", "#141923", "#2DD4BF", "#405881", "#94A3B8"])],
    [5, colorsFromHexes(["#1E354D", "#111D2C", "#F0A960", "#5B7EA1", "#232C3B"])],
    [6, colorsFromHexes(["#C2410C", "#F59E0B", "#121016", "#4C1D24", "#EA580C"])],
    [7, colorsFromHexes(["#1F6A73", "#122733", "#E69C57", "#2AA89C", "#D49876"])],
    [8, colorsFromHexes(["#7A5B43", "#2B211A", "#E3BA86", "#D9873D", "#636B45"])],
  ]);

  const tags: Tag[] = [
    { id: 1, name: "sfx", color_hex: "#8BA8D6" },
    { id: 2, name: "transisi", color_hex: "#2DD4BF" },
    { id: 3, name: "sony-arw", color_hex: "#E09F5A" },
    { id: 4, name: "4k", color_hex: "#8BA8D6" },
    { id: 5, name: "konser", color_hex: "#2DD4BF" },
    { id: 6, name: "tipografi", color_hex: "#94A3B8" },
  ];

  const assetTagLinks = new Map<number, Set<number>>([
    [1, new Set([3])],
    [2, new Set([6])],
    [3, new Set([3])],
    [5, new Set([4])],
    [6, new Set([2])],
    [7, new Set([5])],
    [8, new Set([5])],
    [9, new Set([1, 2])],
    [10, new Set([1])],
    [12, new Set([6])],
    [13, new Set([6])],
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
      name: "Audio Transisi",
      is_smart: true,
      query_json: JSON.stringify({ kinds: ["audio"], tag_ids: [1] }),
      sort_order: 1,
      created_at: now - 40_000_000,
    },
  ];

  const collectionAssetLinks = new Map<number, Set<number>>([
    [1, new Set([1, 5, 7, 9, 12])],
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
      ffmpeg_path: "C:\\ffmpeg\\bin\\ffmpeg.exe",
      lut_sample_path: null,
      hover_audio: true,
      cache_limit_mb: 2048,
    },
    cacheStats: {
      thumb_count: 8,
      sprite_count: 2,
      total_bytes: 14_820_400,
    },
    nextTagId: 7,
    nextCollectionId: 3,
    nextFolderId: 4,
  };
}

let store: PreviewStore = createInitialPreviewStore();

export function resetPreviewStore(): void {
  store = createInitialPreviewStore();
}

function getTagNamesForAsset(assetId: number): string[] {
  const ids = store.assetTagLinks.get(assetId);
  if (!ids) return [];
  return store.tags.filter((t) => ids.has(t.id)).map((t) => t.name);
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
  const targetLab = targetRgb ? rgbToLab(targetRgb[0], targetRgb[1], targetRgb[2]) : null;
  const tol = query.color_tolerance ?? 28;
  const searchTokens = (query.text ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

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
    if (query.kinds && query.kinds.length > 0 && !query.kinds.includes(asset.kind)) {
      return false;
    }
    if (query.exts && query.exts.length > 0 && !query.exts.includes(asset.ext.toLowerCase())) {
      return false;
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
    if (query.duration_min_ms !== undefined && query.duration_min_ms !== null) {
      if ((asset.duration_ms ?? -1) < query.duration_min_ms) return false;
    }
    if (query.duration_max_ms !== undefined && query.duration_max_ms !== null) {
      if (asset.duration_ms === null || asset.duration_ms > query.duration_max_ms) {
        return false;
      }
    }
    if (query.orientation) {
      const w = asset.width ?? 0;
      const h = asset.height ?? 0;
      if (w <= 0 || h <= 0) return false;
      if (query.orientation === "landscape" && !(w > h)) return false;
      if (query.orientation === "portrait" && !(h > w)) return false;
      if (query.orientation === "square" && Math.abs(w - h) > Math.max(w, h) * 0.08) {
        return false;
      }
      if (query.orientation === "four_k" && !(w >= 3840 || h >= 2160)) return false;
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
          return Math.min(...cols.map((c) => deltaE76(targetLab, [c.lab_l, c.lab_a, c.lab_b])));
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
      label?.trim() || path.split(/[\\/]/).filter(Boolean).pop() || "Folder Baru";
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
      favorite_count: store.assets.filter((a) => !a.is_missing && a.is_favorite).length,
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
        if (clean && !store.tags.some((t) => t.name.toLowerCase() === clean.toLowerCase())) {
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
          asset_count = evaluateQuery(JSON.parse(c.query_json) as SearchQuery).length;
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
        store.collections = store.collections.filter((c) => c.id !== req.collection_id);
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
    const valid = store.assets.filter((a) => assetIds.includes(a.id) && !a.is_missing).length;
    const skipped = assetIds.length - valid;
    return {
      status: valid > 0 ? "dropped" : "no_valid_files",
      dragged_count: valid,
      skipped_missing: Math.max(0, skipped),
    };
  },

  copyAssetsToClipboard(assetIds: number[]): number {
    return store.assets.filter((a) => assetIds.includes(a.id) && !a.is_missing).length;
  },

  getCacheStats(): CacheStats {
    return { ...store.cacheStats };
  },

  purgeOrphanCache(): PurgeResult {
    const freed = Math.min(store.cacheStats.total_bytes, 2_450_000);
    store.cacheStats.total_bytes = Math.max(0, store.cacheStats.total_bytes - freed);
    return { removed_files: freed > 0 ? 3 : 0, freed_bytes: freed };
  },

  getSettings(): AppSettingsResponse {
    return {
      settings: { ...store.settings },
      ffmpeg_status: {
        available: Boolean(store.settings.ffmpeg_path),
        ffmpeg_path: store.settings.ffmpeg_path,
        ffprobe_path: store.settings.ffmpeg_path
          ? store.settings.ffmpeg_path.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1")
          : null,
        version: store.settings.ffmpeg_path ? "ffmpeg 7.1 (pratinjau)" : null,
      },
    };
  },

  saveSettings(settings: AppSettings): AppSettingsResponse {
    store.settings = { ...settings };
    return this.getSettings();
  },

  previewLutDataUrl(assetId: number, intensity: number): string {
    if (intensity <= 0.02) {
      return PREVIEW_LUT_BEFORE_SVG;
    }
    return PREVIEW_LUT_AFTER_MAP[assetId] ?? PREVIEW_LUT_AFTER_MAP[7];
  },
};
