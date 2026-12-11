import type { AppLanguage, AssetKind, KindTabId } from "./types";

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return "00:00";
  }
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((ms % 1000) / 100);
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  if (totalSec < 10) {
    return `${mm}:${ss}.${tenths}`;
  }
  return `${mm}:${ss}`;
}

export function formatBytes(
  bytes: number | null | undefined,
  lang: AppLanguage = "id"
): string {
  if (
    bytes === null ||
    bytes === undefined ||
    !Number.isFinite(bytes) ||
    bytes < 0
  ) {
    return "0 B";
  }
  const dec = (val: string) => (lang === "id" ? val.replace(".", ",") : val);
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${dec(kb.toFixed(1))} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${dec(mb.toFixed(1))} MB`;
  const gb = mb / 1024;
  return `${dec(gb.toFixed(2))} GB`;
}

export function formatDimensions(
  width: number | null | undefined,
  height: number | null | undefined
): string | null {
  if (!width || !height) return null;
  return `${width}x${height}`;
}

export function formatSampleRate(hz: number | null | undefined): string | null {
  if (!hz || hz <= 0) return null;
  if (hz >= 1000) {
    const khz = hz / 1000;
    const text = Number.isInteger(khz) ? String(khz) : khz.toFixed(1);
    return `${text} kHz`;
  }
  return `${hz} Hz`;
}

export function formatBpm(bpm: number | null | undefined): string | null {
  if (bpm === null || bpm === undefined || !Number.isFinite(bpm) || bpm <= 0) {
    return null;
  }
  return `${Math.round(bpm)} BPM`;
}

export function formatCount(count: number, lang: AppLanguage = "id"): string {
  return count.toLocaleString(lang === "en" ? "en-US" : "id-ID");
}

export function formatShortTimestamp(
  ms: number,
  lang: AppLanguage = "id"
): string {
  if (!Number.isFinite(ms) || ms <= 0) return "-";
  try {
    return new Date(ms).toLocaleString(lang === "en" ? "en-US" : "id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "-";
  }
}

export function kindLabel(kind: AssetKind, lang: AppLanguage = "id"): string {
  switch (kind) {
    case "image":
      return lang === "en" ? "Image" : "Gambar";
    case "vector":
      return lang === "en" ? "Vector" : "Vektor";
    case "raw":
      return "RAW";
    case "psd":
      return "PSD";
    case "audio":
      return "Audio";
    case "video":
      return "Video";
    case "lut":
      return "LUT";
    case "preset":
      return "Preset";
    case "font":
      return "Font";
  }
}

export function kindsForTab(tab: KindTabId): AssetKind[] {
  switch (tab) {
    case "all":
      return [];
    case "audio":
      return ["audio"];
    case "video":
      return ["video"];
    case "lut":
      return ["lut"];
    case "preset":
      return ["preset"];
    case "font":
      return ["font"];
    case "visual":
      return ["image", "vector", "raw", "psd"];
  }
}

export function tabFromKinds(kinds: AssetKind[] | undefined): KindTabId {
  if (!kinds || kinds.length === 0) return "all";
  if (kinds.length === 1) {
    if (kinds[0] === "audio") return "audio";
    if (kinds[0] === "video") return "video";
    if (kinds[0] === "lut") return "lut";
    if (kinds[0] === "preset") return "preset";
    if (kinds[0] === "font") return "font";
    return "visual";
  }
  const visualSet = new Set(["image", "vector", "raw", "psd"]);
  if (kinds.every((k) => visualSet.has(k))) return "visual";
  return "all";
}

export function computeScrubFrameIndex(
  ratio: number,
  frameCount: number
): number {
  const safeFrames = Math.max(1, Math.floor(frameCount));
  const clamped = Math.min(
    0.999999,
    Math.max(0, Number.isFinite(ratio) ? ratio : 0)
  );
  return Math.min(safeFrames - 1, Math.floor(clamped * safeFrames));
}

export function computeScrubBackgroundPositionX(
  frameIndex: number,
  frameCount: number
): string {
  const safeFrames = Math.max(1, Math.floor(frameCount));
  if (safeFrames <= 1) return "0%";
  const clampedIdx = Math.min(safeFrames - 1, Math.max(0, frameIndex));
  const pct = (clampedIdx / (safeFrames - 1)) * 100;
  return `${pct.toFixed(4)}%`;
}

// D65 CIE Lab conversion for browser-preview color matching.
export function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function rgbToLab(
  r: number,
  g: number,
  b: number
): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const rl = lin(r);
  const gl = lin(g);
  const bl = lin(b);

  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175;
  const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / 1.08883;

  const f = (t: number) =>
    t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE76(
  a: [number, number, number],
  b: [number, number, number]
): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

export function hasTransparencyBg(ext: string, kind: AssetKind): boolean {
  const lower = ext.toLowerCase();
  return (
    kind === "vector" ||
    lower === "png" ||
    lower === "svg" ||
    lower === "webp" ||
    lower === "psd"
  );
}
