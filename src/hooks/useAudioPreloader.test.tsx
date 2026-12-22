import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicTrack } from "@/types/music";
import { useMusicStore } from "@/store/music-store";
import { useAudioPreloader } from "./useAudioPreloader";
import { setManualLocalOnly } from "@/lib/network-policy";
import {
  clearPreparedNext,
  getPreparedNextIndex,
  isNextReady,
  setPreparedNext,
} from "@/lib/track-switch";

const resolver = vi.hoisted(() => ({
  resolveTrackUrl: vi.fn(),
}));

const offline = vi.hoisted(() => ({
  stored: new Set<string>(),
  storeNext: vi.fn(async (..._args: unknown[]) => {}),
}));

vi.mock("@/lib/audio-resolver", () => resolver);

vi.mock("@/lib/offline-audio", () => ({
  getOfflineAudioUrl: async (track: { id: string }) =>
    offline.stored.has(track.id) ? `blob:${track.id}` : null,
  peekOfflineAudioUrl: (track: { id: string }) =>
    offline.stored.has(track.id) ? `blob:${track.id}` : null,
  pinPlayingAudioUrl: vi.fn(),
  storeNextOfflineAudio: offline.storeNext,
}));

vi.mock("@/lib/storage-adapter", () => ({
  idbStorage: {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  },
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

const makeTrack = (id: string): MusicTrack => ({
  id,
  name: `Track ${id}`,
  artist: ["Artist"],
  album: "Album",
  source: "joox",
  pic_id: `pic-${id}`,
  url_id: `url-${id}`,
  lyric_id: `lyric-${id}`,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("useAudioPreloader", () => {
  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn());
    useMusicStore.setState({
      queue: [makeTrack("current"), makeTrack("next")],
      currentIndex: 0,
      quality: "192",
      isPlaying: true,
      isRepeat: false,
    });
  });

  afterEach(() => {
    offline.stored.clear();
    clearPreparedNext();
    setManualLocalOnly(false);
    vi.unstubAllGlobals();
  });

  const setup = () => {
    const audio = document.createElement("audio");
    Object.defineProperty(audio, "duration", {
      configurable: true,
      value: 180,
    });
    Object.defineProperty(audio, "currentTime", {
      configurable: true,
      value: 175,
    });
    const audioRef = {
      current: audio,
    } as React.RefObject<HTMLAudioElement | null>;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function Harness() {
      useAudioPreloader(audioRef);
      return null;
    }

    act(() => root.render(<Harness />));
    return {
      audio,
      cleanup: () => {
        act(() => root.unmount());
        container.remove();
      },
    };
  };

  it("passes cancellation ownership and never downloads an opaque full track", async () => {
    resolver.resolveTrackUrl.mockResolvedValue({
      url: "https://audio.test/next.mp3",
    });
    const { audio, cleanup } = setup();

    audio.dispatchEvent(new Event("timeupdate"));

    await vi.waitFor(() => {
      expect(resolver.resolveTrackUrl).toHaveBeenCalledWith(
        expect.objectContaining({ id: "next" }),
        192,
        expect.any(AbortSignal)
      );
    });
    expect(fetch).not.toHaveBeenCalled();
    cleanup();
  });

  it("stores the next song ahead, and cancels when the queue moves on", async () => {
    resolver.resolveTrackUrl.mockResolvedValue({ url: "/next" });
    offline.storeNext.mockReturnValueOnce(new Promise(() => {}));
    const { audio, cleanup } = setup();

    audio.dispatchEvent(new Event("timeupdate"));
    await vi.waitFor(() => expect(offline.storeNext).toHaveBeenCalled());

    // The next song is usable at once, before its download completes.
    expect(isNextReady(useMusicStore.getState())).toBe(true);
    const [track, url, signal] = offline.storeNext.mock.calls[0];
    expect(track).toMatchObject({ id: "next" });
    expect(url).toBe("/next");
    act(() => useMusicStore.setState({ currentIndex: 1 }));
    expect((signal as AbortSignal).aborted).toBe(true);
    cleanup();
  });

  it("aborts and discards a deferred preload after the queue owner changes", async () => {
    const pending = deferred<{ url: string }>();
    resolver.resolveTrackUrl.mockReturnValue(pending.promise);
    const { audio, cleanup } = setup();

    audio.dispatchEvent(new Event("timeupdate"));
    await vi.waitFor(() => expect(resolver.resolveTrackUrl).toHaveBeenCalled());
    const signal = resolver.resolveTrackUrl.mock.calls[0]?.[2] as AbortSignal;

    act(() => {
      useMusicStore.setState({ currentIndex: 1 });
    });
    expect(signal.aborted).toBe(true);

    pending.resolve({ url: "https://audio.test/stale-next.mp3" });
    await pending.promise;
    await Promise.resolve();

    expect(fetch).not.toHaveBeenCalled();
    cleanup();
  });

  it("preloads the next track shortly after playing starts for screen-off transitions", async () => {
    vi.useFakeTimers();
    try {
      resolver.resolveTrackUrl.mockResolvedValue({
        url: "https://audio.test/next-early.mp3",
      });
      const { audio, cleanup } = setup();
      Object.defineProperty(audio, "currentTime", {
        configurable: true,
        value: 2,
      });

      audio.dispatchEvent(new Event("playing"));
      expect(resolver.resolveTrackUrl).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(2_100);
        await Promise.resolve();
      });

      expect(resolver.resolveTrackUrl).toHaveBeenCalledTimes(1);
      expect(resolver.resolveTrackUrl).toHaveBeenCalledWith(
        expect.objectContaining({ id: "next" }),
        192,
        expect.any(AbortSignal)
      );
      cleanup();
    } finally {
      vi.useRealTimers();
    }
  });

  const prepared = () => getPreparedNextIndex(useMusicStore.getState());

  it("never restarts a slow request", async () => {
    const pending = deferred<{ url: string }>();
    resolver.resolveTrackUrl.mockReturnValue(pending.promise);
    const { audio, cleanup } = setup();
    const now = vi.spyOn(Date, "now");
    for (let second = 0; second < 15; second += 1) {
      now.mockReturnValue(1_000_000 + second * 1_000);
      audio.dispatchEvent(new Event("timeupdate"));
      audio.dispatchEvent(new Event("playing"));
    }
    now.mockRestore();
    expect(resolver.resolveTrackUrl).toHaveBeenCalledTimes(1);
    const signal = resolver.resolveTrackUrl.mock.calls[0]?.[2] as AbortSignal;
    expect(signal.aborted).toBe(false);
    pending.resolve({ url: "https://audio.test/next.mp3" });
    await vi.waitFor(() => expect(prepared()).toBe(1));
    cleanup();
  });

  it("stops after a few failed attempts instead of polling the network", async () => {
    resolver.resolveTrackUrl.mockRejectedValue(new Error("weak signal"));
    const { audio, cleanup } = setup();
    const now = vi.spyOn(Date, "now");
    for (let i = 0; i < 20; i += 1) {
      now.mockReturnValue(1_000_000 + i * 60_000);
      audio.dispatchEvent(new Event("timeupdate"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    now.mockRestore();
    expect(resolver.resolveTrackUrl).toHaveBeenCalledTimes(3);
    cleanup();
  });

  it("without a connection prepares the next song stored on the phone", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    useMusicStore.setState({
      queue: ["current", "missing", "stored"].map(makeTrack),
    });
    offline.stored.add("stored");
    const { audio, cleanup } = setup();
    audio.dispatchEvent(new Event("timeupdate"));
    await vi.waitFor(() => expect(prepared()).toBe(2));
    expect(resolver.resolveTrackUrl).not.toHaveBeenCalled();
    cleanup();
  });

  it("prepares again when the owner switches to offline mode mid-song", async () => {
    resolver.resolveTrackUrl.mockResolvedValue({
      url: "https://audio.test/next.mp3",
    });
    useMusicStore.setState({
      queue: ["current", "next", "stored"].map(makeTrack),
    });
    offline.stored.add("stored");
    const { audio, cleanup } = setup();
    audio.dispatchEvent(new Event("timeupdate"));
    await vi.waitFor(() => expect(prepared()).toBe(1));
    act(() => setManualLocalOnly(true));
    await vi.waitFor(() => expect(prepared()).toBe(2));
    cleanup();
  });

  it("falls back to a stored song when online requests fail, then upgrades", async () => {
    resolver.resolveTrackUrl.mockRejectedValueOnce(new Error("weak signal"));
    useMusicStore.setState({
      queue: ["current", "next", "stored"].map(makeTrack),
    });
    offline.stored.add("stored");
    const { audio, cleanup } = setup();
    audio.dispatchEvent(new Event("timeupdate"));
    await vi.waitFor(() => expect(prepared()).toBe(2));
    expect(isNextReady(useMusicStore.getState())).toBe(false);

    resolver.resolveTrackUrl.mockResolvedValue({ url: "https://a.test/n.mp3" });
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    audio.dispatchEvent(new Event("timeupdate"));
    await vi.waitFor(() => expect(prepared()).toBe(1));
    now.mockRestore();
    expect(isNextReady(useMusicStore.getState())).toBe(true);
    cleanup();
  });

  it("keeps the stored song while a request after reconnecting hangs", async () => {
    resolver.resolveTrackUrl.mockReturnValue(new Promise(() => {}));
    useMusicStore.setState({
      queue: ["current", "next", "stored"].map(makeTrack),
    });
    offline.stored.add("stored");
    const { cleanup } = setup();
    setPreparedNext(useMusicStore.getState(), 2);
    window.dispatchEvent(new Event("online"));
    expect(resolver.resolveTrackUrl).toHaveBeenCalledTimes(1);
    expect(prepared()).toBe(2);
    cleanup();
  });
});
