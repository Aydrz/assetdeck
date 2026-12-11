import { describe, expect, it, vi } from "vitest";
import {
  AudioPlayerController,
  type AudioElementLike,
} from "../src/lib/audioPlayer";
import { ManagedFontLoader, MAX_ACTIVE_FONTS } from "../src/lib/fontLoader";
import {
  computeScrubBackgroundPositionX,
  computeScrubFrameIndex,
  formatBpm,
  formatBytes,
  formatDurationMs,
  kindsForTab,
  tabFromKinds,
} from "../src/lib/format";
import { getStrings } from "../src/lib/i18n";
import {
  buildFileUrl,
  buildLutSampleUrl,
  buildSpriteUrl,
  buildThumbUrl,
} from "../src/lib/ipc";
import { handleGlobalKeyDown, type ShortcutHandlers } from "../src/lib/shortcuts";

function createFakeAudio(): AudioElementLike & {
  playCount: number;
  pauseCount: number;
  emit: (event: string) => void;
} {
  const listeners = new Map<string, Set<() => void>>();
  return {
    src: "",
    volume: 1,
    currentTime: 0,
    duration: 10,
    paused: true,
    preload: "metadata",
    playCount: 0,
    pauseCount: 0,
    play() {
      this.paused = false;
      this.playCount++;
      for (const fn of listeners.get("play") ?? []) fn();
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
      this.pauseCount++;
      for (const fn of listeners.get("pause") ?? []) fn();
    },
    addEventListener(type, fn) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
  };
}

describe("admedia:// protocol URL contract", () => {
  it("builds exact Windows WebView2 admedia.localhost URLs matching Rust protocol.rs", () => {
    const key = "a".repeat(64);
    expect(buildThumbUrl(key)).toBe(`http://admedia.localhost/thumb/${key}`);
    expect(buildSpriteUrl(key)).toBe(`http://admedia.localhost/sprite/${key}`);
    expect(buildFileUrl(42)).toBe("http://admedia.localhost/file/42");
    expect(buildLutSampleUrl()).toBe("http://admedia.localhost/lut-sample");
    expect(buildLutSampleUrl(7)).toBe("http://admedia.localhost/lut-sample?v=7");
    expect(buildLutSampleUrl(3, "log", "dusk")).toBe(
      "http://admedia.localhost/lut-sample/log?preset=dusk&v=3"
    );
    expect(buildLutSampleUrl(undefined, "rec709", "daylight")).toBe(
      "http://admedia.localhost/lut-sample/rec709?preset=daylight"
    );
  });
});

describe("AudioPlayerController singleton, hover scrubbing & trim loop", () => {
  it("plays only one asset at a time, scrubs cleanly, and loops within trim range", () => {
    const fake = createFakeAudio();
    const ctrl = new AudioPlayerController(() => fake);

    ctrl.hoverScrub(1, "http://admedia.localhost/file/1", 0.25, 10_000);
    expect(ctrl.getState().activeAssetId).toBe(1);
    expect(ctrl.getState().playing).toBe(true);
    expect(ctrl.getState().progress).toBeCloseTo(0.25, 2);

    // Switching assets pauses previous playback before starting the next track.
    ctrl.playAsset(2, "http://admedia.localhost/file/2", 0.6, 10_000);
    expect(fake.pauseCount).toBeGreaterThanOrEqual(1);
    expect(ctrl.getState().activeAssetId).toBe(2);
    expect(ctrl.getState().playing).toBe(true);
    expect(fake.src).toBe("http://admedia.localhost/file/2");

    // Loop range bounces playback back to startRatio when reaching endRatio.
    ctrl.setLoopRange([0.2, 0.5]);
    fake.currentTime = 5.5;
    fake.emit("timeupdate");
    expect(fake.currentTime).toBeCloseTo(2.0, 2);

    ctrl.setHoverEnabled(false);
    expect(ctrl.getState().playing).toBe(false);
    ctrl.hoverScrub(3, "http://admedia.localhost/file/3", 0.5, 5_000);
    expect(ctrl.getState().activeAssetId).toBe(2);

    ctrl.setVolume(0.4);
    expect(fake.volume).toBeCloseTo(0.4, 2);
    ctrl.dispose();
  });
});

describe("ManagedFontLoader LRU cap <= 36", () => {
  it("strictly caps active FontFace entries at <= 36 and evicts oldest from document.fonts", async () => {
    const addedFaces = new Set<FontFace>();
    const fontSet = {
      add(face: FontFace) {
        addedFaces.add(face);
      },
      delete(face: FontFace) {
        addedFaces.delete(face);
      },
    };
    const createFace = (family: string, _url: string) =>
      ({
        family,
        load: () => Promise.resolve({} as FontFace),
      }) as unknown as FontFace;

    const loader = new ManagedFontLoader({
      maxActive: MAX_ACTIVE_FONTS,
      createFace,
      fontSet,
    });

    for (let id = 1; id <= 55; id++) {
      await loader.acquire(id, `http://admedia.localhost/file/${id}`);
      expect(loader.getActiveCount()).toBeLessThanOrEqual(36);
      expect(addedFaces.size).toBeLessThanOrEqual(36);
    }

    expect(loader.getActiveCount()).toBe(36);
    expect(addedFaces.size).toBe(36);
    expect(loader.hasLoaded(1)).toBe(false);
    expect(loader.hasLoaded(19)).toBe(false);
    expect(loader.hasLoaded(55)).toBe(true);

    loader.clear();
    expect(loader.getActiveCount()).toBe(0);
    expect(addedFaces.size).toBe(0);
  });
});

describe("VideoCard 10-frame scrub math, preset tabs, and formatters", () => {
  it("maps pointer ratio [0, 1] evenly across 10 horizontal filmstrip frames", () => {
    expect(computeScrubFrameIndex(0, 10)).toBe(0);
    expect(computeScrubFrameIndex(0.09, 10)).toBe(0);
    expect(computeScrubFrameIndex(0.1, 10)).toBe(1);
    expect(computeScrubFrameIndex(0.5, 10)).toBe(5);
    expect(computeScrubFrameIndex(0.95, 10)).toBe(9);
    expect(computeScrubFrameIndex(1.0, 10)).toBe(9);
    expect(computeScrubFrameIndex(-0.4, 10)).toBe(0);
    expect(computeScrubFrameIndex(Number.NaN, 10)).toBe(0);

    expect(computeScrubBackgroundPositionX(0, 10)).toBe("0.0000%");
    expect(computeScrubBackgroundPositionX(9, 10)).toBe("100.0000%");
    expect(computeScrubBackgroundPositionX(4, 9)).toBe("50.0000%");
  });

  it("formats duration, bytes, BPM, and tab mappings cleanly", () => {
    expect(formatDurationMs(2100)).toBe("00:02.1");
    expect(formatDurationMs(68500)).toBe("01:08");
    expect(formatBytes(1_572_864, "id")).toBe("1,5 MB");
    expect(formatBytes(1_572_864, "en")).toBe("1.5 MB");
    expect(formatBpm(122.4)).toBe("122 BPM");
    expect(formatBpm(null)).toBeNull();
    expect(kindsForTab("preset")).toEqual(["preset"]);
    expect(tabFromKinds(["preset"])).toBe("preset");
    expect(getStrings("id").tabs.preset).toBe("Preset");
    expect(getStrings("en").tabs.preset).toBe("Presets");
  });
});

describe("Global keyboard shortcuts", () => {
  function makeHandlers(): ShortcutHandlers {
    return {
      onFocusSearch: vi.fn(),
      onToggleQuickLook: vi.fn(),
      onNavigateGrid: vi.fn(),
      onFocusTagInput: vi.fn(),
      onToggleFavorite: vi.fn(),
      onSetRating: vi.fn(),
      onCopyFiles: vi.fn(),
      onCopyPath: vi.fn(),
      onRevealExplorer: vi.fn(),
      onSelectAll: vi.fn(),
      onEscape: vi.fn(),
      isModalOpen: () => false,
    };
  }

  it("dispatches all PRD shortcuts and protects editable inputs", () => {
    const handlers = makeHandlers();
    const fire = (init: KeyboardEventInit, target?: EventTarget) => {
      const evt = new KeyboardEvent("keydown", { cancelable: true, ...init });
      if (target) {
        Object.defineProperty(evt, "target", { value: target });
      }
      return handleGlobalKeyDown(evt, handlers);
    };

    expect(fire({ key: "k", ctrlKey: true })).toBe(true);
    expect(handlers.onFocusSearch).toHaveBeenCalledTimes(1);

    expect(fire({ key: "/" })).toBe(true);
    expect(handlers.onFocusSearch).toHaveBeenCalledTimes(2);

    expect(fire({ key: " " })).toBe(true);
    expect(handlers.onToggleQuickLook).toHaveBeenCalledTimes(1);

    expect(fire({ key: "ArrowRight" })).toBe(true);
    expect(handlers.onNavigateGrid).toHaveBeenCalledWith("right");

    expect(fire({ key: "t" })).toBe(true);
    expect(handlers.onFocusTagInput).toHaveBeenCalledTimes(1);

    expect(fire({ key: "f" })).toBe(true);
    expect(handlers.onToggleFavorite).toHaveBeenCalledTimes(1);

    expect(fire({ key: "4" })).toBe(true);
    expect(handlers.onSetRating).toHaveBeenCalledWith(4);

    expect(fire({ key: "0" })).toBe(true);
    expect(handlers.onSetRating).toHaveBeenCalledWith(0);

    expect(fire({ key: "c", ctrlKey: true })).toBe(true);
    expect(handlers.onCopyFiles).toHaveBeenCalledTimes(1);

    expect(fire({ key: "c", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(handlers.onCopyPath).toHaveBeenCalledTimes(1);

    expect(fire({ key: "Enter", ctrlKey: true })).toBe(true);
    expect(handlers.onRevealExplorer).toHaveBeenCalledTimes(1);

    expect(fire({ key: "Escape" })).toBe(true);
    expect(handlers.onEscape).toHaveBeenCalledTimes(1);

    const input = document.createElement("input");
    expect(fire({ key: "f" }, input)).toBe(false);
    expect(handlers.onToggleFavorite).toHaveBeenCalledTimes(1);
    expect(fire({ key: "k", ctrlKey: true }, input)).toBe(true);
    expect(handlers.onFocusSearch).toHaveBeenCalledTimes(3);
  });
});
