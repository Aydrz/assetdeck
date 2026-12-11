export const MAX_ACTIVE_FONTS = 36;

interface FontEntry {
  familyName: string;
  url: string;
  face: FontFace | null;
  status: "loading" | "loaded" | "error";
  lastUsed: number;
}

export interface FontLoaderOptions {
  maxActive?: number;
  createFace?: (familyName: string, url: string) => FontFace;
  fontSet?: { add(face: FontFace): unknown; delete(face: FontFace): unknown };
}

// Caps active FontFace registrations at 36 to prevent WebView2 memory bloat.
export class ManagedFontLoader {
  private readonly maxActive: number;
  private readonly entries = new Map<number, FontEntry>();
  private readonly inflight = new Map<number, Promise<string>>();
  private tick = 0;
  private readonly createFace: ((familyName: string, url: string) => FontFace) | null;
  private readonly fontSet:
    | { add(face: FontFace): unknown; delete(face: FontFace): unknown }
    | null;

  constructor(options?: FontLoaderOptions) {
    this.maxActive = Math.min(
      MAX_ACTIVE_FONTS,
      Math.max(1, options?.maxActive ?? MAX_ACTIVE_FONTS)
    );
    this.createFace =
      options?.createFace ??
      (typeof FontFace !== "undefined"
        ? (familyName, url) => new FontFace(familyName, `url("${url}")`)
        : null);
    this.fontSet =
      options?.fontSet ??
      (typeof document !== "undefined" && document.fonts
        ? document.fonts
        : null);
  }

  getFamilyName(assetId: number): string {
    return `AssetDeckFont_${assetId}`;
  }

  getActiveCount(): number {
    return this.entries.size;
  }

  hasLoaded(assetId: number): boolean {
    return this.entries.get(assetId)?.status === "loaded";
  }

  getLoadedIds(): number[] {
    return Array.from(this.entries.keys());
  }

  async acquire(assetId: number, url: string): Promise<string> {
    const familyName = this.getFamilyName(assetId);
    const existing = this.entries.get(assetId);
    if (existing && existing.url === url) {
      existing.lastUsed = ++this.tick;
      if (existing.status === "loaded") {
        return familyName;
      }
      const pending = this.inflight.get(assetId);
      if (pending) return pending;
    }

    if (existing && existing.url !== url) {
      this.evict(assetId);
    }

    this.evictToLimit(this.maxActive - 1);

    const entry: FontEntry = {
      familyName,
      url,
      face: null,
      status: "loading",
      lastUsed: ++this.tick,
    };
    this.entries.set(assetId, entry);

    if (!this.createFace || !this.fontSet) {
      entry.status = "loaded";
      return familyName;
    }

    const promise = (async () => {
      try {
        const face = this.createFace!(familyName, url);
        entry.face = face;
        await face.load();
        if (this.entries.get(assetId) === entry) {
          this.fontSet!.add(face);
          entry.status = "loaded";
          entry.lastUsed = ++this.tick;
          this.evictToLimit(this.maxActive);
        }
        return familyName;
      } catch {
        if (this.entries.get(assetId) === entry) {
          entry.status = "error";
        }
        return familyName;
      } finally {
        this.inflight.delete(assetId);
      }
    })();

    this.inflight.set(assetId, promise);
    return promise;
  }

  releaseOffscreen(visibleAssetIds: Iterable<number>): void {
    const visible = new Set<number>(visibleAssetIds);
    if (this.entries.size <= this.maxActive) return;

    const candidates = Array.from(this.entries.entries())
      .filter(([id]) => !visible.has(id))
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);

    for (const [id] of candidates) {
      if (this.entries.size <= this.maxActive) break;
      this.evict(id);
    }
  }

  private evictToLimit(limit: number): void {
    const target = Math.max(0, limit);
    while (this.entries.size > target) {
      let oldestId: number | null = null;
      let oldestTick = Infinity;
      for (const [id, entry] of this.entries.entries()) {
        if (entry.lastUsed < oldestTick) {
          oldestTick = entry.lastUsed;
          oldestId = id;
        }
      }
      if (oldestId === null) break;
      this.evict(oldestId);
    }
  }

  evict(assetId: number): void {
    const entry = this.entries.get(assetId);
    if (!entry) return;
    if (entry.face && this.fontSet) {
      try {
        this.fontSet.delete(entry.face);
      } catch {
        // Ignore font removal errors if already detached
      }
    }
    this.entries.delete(assetId);
    this.inflight.delete(assetId);
  }

  clear(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.evict(id);
    }
  }
}

export const fontLoader = new ManagedFontLoader();
