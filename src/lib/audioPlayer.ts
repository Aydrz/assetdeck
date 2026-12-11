export interface AudioPlayerState {
  activeAssetId: number | null;
  playing: boolean;
  progress: number;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  hoverEnabled: boolean;
  loopRange: [number, number] | null;
}

type Listener = (state: AudioPlayerState) => void;

export interface AudioElementLike {
  src: string;
  volume: number;
  currentTime: number;
  duration: number;
  paused: boolean;
  preload: string;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export class AudioPlayerController {
  private audio: AudioElementLike | null = null;
  private state: AudioPlayerState = {
    activeAssetId: null,
    playing: false,
    progress: 0,
    currentTimeSec: 0,
    durationSec: 0,
    volume: 0.85,
    hoverEnabled: true,
    loopRange: null,
  };
  private listeners = new Set<Listener>();
  private currentSrc = "";
  private pendingSeekRatio: number | null = null;
  private factory: () => AudioElementLike | null;

  constructor(factory?: () => AudioElementLike | null) {
    this.factory =
      factory ??
      (() => {
        if (typeof Audio === "undefined") return null;
        return new Audio();
      });
  }

  private ensureAudio(): AudioElementLike | null {
    if (this.audio) return this.audio;
    const el = this.factory();
    if (!el) return null;
    el.preload = "metadata";
    el.volume = this.state.volume;
    el.addEventListener("timeupdate", this.handleTimeUpdate);
    el.addEventListener("loadedmetadata", this.handleLoadedMetadata);
    el.addEventListener("ended", this.handleEnded);
    el.addEventListener("pause", this.handlePause);
    el.addEventListener("play", this.handlePlay);
    this.audio = el;
    return el;
  }

  private emit(): void {
    const snapshot = { ...this.state };
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private handleLoadedMetadata = (): void => {
    if (!this.audio) return;
    const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    this.state.durationSec = dur;
    if (this.pendingSeekRatio !== null && dur > 0) {
      this.audio.currentTime = this.pendingSeekRatio * dur;
      this.state.currentTimeSec = this.audio.currentTime;
      this.state.progress = this.pendingSeekRatio;
      this.pendingSeekRatio = null;
    }
    this.emit();
  };

  private handleTimeUpdate = (): void => {
    if (!this.audio) return;
    const dur =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : this.state.durationSec;
    let cur = Number.isFinite(this.audio.currentTime)
      ? this.audio.currentTime
      : 0;
    const ratio = dur > 0 ? Math.min(1, Math.max(0, cur / dur)) : 0;

    if (this.state.loopRange && dur > 0) {
      const [startRatio, endRatio] = this.state.loopRange;
      if (ratio >= endRatio || ratio < startRatio - 0.01) {
        cur = startRatio * dur;
        try {
          this.audio.currentTime = cur;
        } catch {
          // Ignore seek failures before metadata settles.
        }
      }
    }

    this.state.durationSec = dur;
    this.state.currentTimeSec = cur;
    this.state.progress = dur > 0 ? Math.min(1, Math.max(0, cur / dur)) : 0;
    this.emit();
  };

  private handleEnded = (): void => {
    if (this.state.loopRange && this.audio && this.state.durationSec > 0) {
      const [startRatio] = this.state.loopRange;
      const startTime = startRatio * this.state.durationSec;
      try {
        this.audio.currentTime = startTime;
        const res = this.audio.play();
        if (res && typeof (res as Promise<void>).catch === "function") {
          (res as Promise<void>).catch(() => {});
        }
        this.state.currentTimeSec = startTime;
        this.state.progress = startRatio;
        this.state.playing = true;
        this.emit();
        return;
      } catch {
        // Fall through to stopped state.
      }
    }
    this.state.playing = false;
    this.state.progress = 0;
    this.state.currentTimeSec = 0;
    this.emit();
  };

  private handlePlay = (): void => {
    this.state.playing = true;
    this.emit();
  };

  private handlePause = (): void => {
    this.state.playing = false;
    this.emit();
  };

  getState(): AudioPlayerState {
    return { ...this.state };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  setHoverEnabled(enabled: boolean): void {
    this.state.hoverEnabled = enabled;
    if (!enabled && this.state.playing) {
      this.pause();
    } else {
      this.emit();
    }
  }

  setVolume(volume: number): void {
    const clamped = Math.min(1, Math.max(0, volume));
    this.state.volume = clamped;
    if (this.audio) {
      this.audio.volume = clamped;
    }
    this.emit();
  }

  setLoopRange(range: [number, number] | null): void {
    if (!range) {
      this.state.loopRange = null;
      this.emit();
      return;
    }
    const start = Math.min(0.98, Math.max(0, range[0]));
    const end = Math.min(1, Math.max(start + 0.02, range[1]));
    this.state.loopRange = [start, end];
    this.emit();
  }

  playAsset(
    assetId: number,
    src: string,
    seekRatio?: number,
    durationHintMs?: number | null
  ): void {
    const el = this.ensureAudio();
    const clampedSeek =
      seekRatio !== undefined ? Math.min(0.999, Math.max(0, seekRatio)) : null;

    const isSameAsset =
      this.state.activeAssetId === assetId && this.currentSrc === src;

    if (!isSameAsset) {
      if (el && !el.paused) {
        el.pause();
      }
      this.state.activeAssetId = assetId;
      this.state.loopRange = null;
      this.state.progress = clampedSeek ?? 0;
      this.state.durationSec = durationHintMs ? durationHintMs / 1000 : 0;
      this.state.currentTimeSec =
        this.state.durationSec * (clampedSeek ?? 0);
      this.currentSrc = src;
      this.pendingSeekRatio = clampedSeek;
      if (el) {
        el.src = src;
        el.volume = this.state.volume;
      }
    } else if (clampedSeek !== null) {
      this.seekRatio(clampedSeek);
    }

    if (el) {
      try {
        const res = el.play();
        if (res && typeof (res as Promise<void>).catch === "function") {
          (res as Promise<void>).catch(() => {
            this.state.playing = false;
            this.emit();
          });
        }
        this.state.playing = true;
      } catch {
        this.state.playing = false;
      }
    } else {
      this.state.playing = true;
    }
    this.emit();
  }

  hoverScrub(
    assetId: number,
    src: string,
    ratio: number,
    durationHintMs?: number | null
  ): void {
    if (!this.state.hoverEnabled) return;
    const clamped = Math.min(0.999, Math.max(0, ratio));
    if (this.state.activeAssetId !== assetId || this.currentSrc !== src) {
      this.playAsset(assetId, src, clamped, durationHintMs);
      return;
    }
    this.seekRatio(clamped);
    if (!this.state.playing) {
      this.playAsset(assetId, src, clamped, durationHintMs);
    }
  }

  toggleAsset(
    assetId: number,
    src: string,
    durationHintMs?: number | null
  ): void {
    if (this.state.activeAssetId === assetId && this.state.playing) {
      this.pause();
    } else {
      const startSeek = this.state.loopRange ? this.state.loopRange[0] : undefined;
      this.playAsset(assetId, src, startSeek, durationHintMs);
    }
  }

  seekRatio(ratio: number): void {
    const clamped = Math.min(0.999, Math.max(0, ratio));
    this.state.progress = clamped;
    const dur =
      this.audio &&
      Number.isFinite(this.audio.duration) &&
      this.audio.duration > 0
        ? this.audio.duration
        : this.state.durationSec;
    if (dur > 0) {
      const nextTime = clamped * dur;
      this.state.currentTimeSec = nextTime;
      if (this.audio) {
        try {
          this.audio.currentTime = nextTime;
        } catch {
          this.pendingSeekRatio = clamped;
        }
      }
    } else {
      this.pendingSeekRatio = clamped;
    }
    this.emit();
  }

  pause(): void {
    if (this.audio) {
      try {
        this.audio.pause();
      } catch {
        // Ignore jsdom media pause errors.
      }
    }
    this.state.playing = false;
    this.emit();
  }

  stop(): void {
    this.pause();
    if (this.audio) {
      try {
        this.audio.currentTime = 0;
      } catch {
        // Ignore seek errors on unloaded media.
      }
    }
    this.state.activeAssetId = null;
    this.state.loopRange = null;
    this.state.progress = 0;
    this.state.currentTimeSec = 0;
    this.currentSrc = "";
    this.pendingSeekRatio = null;
    this.emit();
  }

  dispose(): void {
    this.stop();
    if (this.audio) {
      this.audio.removeEventListener("timeupdate", this.handleTimeUpdate);
      this.audio.removeEventListener(
        "loadedmetadata",
        this.handleLoadedMetadata
      );
      this.audio.removeEventListener("ended", this.handleEnded);
      this.audio.removeEventListener("pause", this.handlePause);
      this.audio.removeEventListener("play", this.handlePlay);
      this.audio = null;
    }
    this.listeners.clear();
  }
}

export const audioPlayer = new AudioPlayerController();
