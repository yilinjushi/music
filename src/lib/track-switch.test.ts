import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setManualLocalOnly } from "@/lib/network-policy";
import {
  clearPreparedNext,
  setPreparedNext,
  switchTrack,
} from "@/lib/track-switch";
import { useMusicStore } from "@/store/music-store";
import type { MusicTrack } from "@/types/music";

const offline = vi.hoisted(() => ({
  stored: new Set<string>(),
  warm: new Set<string>(),
}));

vi.mock("@/lib/offline-audio", () => ({
  getOfflineAudioUrl: async (track: { id: string }) => {
    if (!offline.stored.has(track.id)) return null;
    offline.warm.add(track.id);
    return `blob:${track.id}`;
  },
  peekOfflineAudioUrl: (track: { id: string }) =>
    offline.warm.has(track.id) ? `blob:${track.id}` : null,
  pinPlayingAudioUrl: vi.fn(),
}));
vi.mock("@/lib/storage-adapter", () => ({
  idbStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));

const makeTrack = (id: string): MusicTrack => ({
  id,
  name: id,
  artist: ["Artist"],
  album: "Album",
  source: "netease",
  pic_id: "",
  url_id: id,
  lyric_id: id,
});

function makeAudio() {
  const audio = document.createElement("audio");
  audio.load = vi.fn();
  audio.play = vi.fn().mockResolvedValue(undefined);
  return audio;
}

describe("switchTrack", () => {
  beforeEach(() => {
    offline.stored.clear();
    offline.warm.clear();
    clearPreparedNext();
    setManualLocalOnly(true);
    useMusicStore.setState({
      queue: ["1", "2", "3", "4"].map(makeTrack),
      currentIndex: 0,
      quality: "192",
      isPlaying: true,
    });
  });
  afterEach(() => setManualLocalOnly(false));

  const index = () => useMusicStore.getState().currentIndex;

  it("starts the prepared song synchronously, skipping songs not on the phone", () => {
    offline.warm.add("3");
    setPreparedNext(useMusicStore.getState(), 2);
    const audio = makeAudio();
    const onPrestart = vi.fn();

    switchTrack(audio, "ended", onPrestart);

    // No await above: everything happened inside the `ended` event.
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe("blob:3");
    expect(onPrestart).toHaveBeenCalled();
    expect(index()).toBe(2);
  });

  it("ignores a song prepared for another queue position", () => {
    offline.warm.add("3").add("4");
    setPreparedNext(useMusicStore.getState(), 2);
    useMusicStore.setState({ currentIndex: 2 });
    switchTrack(makeAudio(), "ended");
    expect(index()).toBe(3);
  });

  it("looks backwards for a stored song and keeps playing until it is ready", async () => {
    useMusicStore.setState({ currentIndex: 3 });
    offline.stored.add("1").add("4");
    const audio = makeAudio();
    switchTrack(audio, "previous");
    expect(index()).toBe(3);
    await vi.waitFor(() => expect(index()).toBe(0));
    expect(audio.src).toBe("blob:1");
  });

  it("moves to the neighbour at once in online mode", () => {
    setManualLocalOnly(false);
    switchTrack(makeAudio(), "next");
    expect(index()).toBe(1);
  });

  it("uses the weak-signal fallback when a song ends but not for a visible skip", () => {
    setManualLocalOnly(false);
    offline.warm.add("3");
    setPreparedNext(useMusicStore.getState(), 2, true);
    const audio = makeAudio();
    switchTrack(audio, "ended");
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(index()).toBe(2);

    useMusicStore.setState({ currentIndex: 0 });
    setPreparedNext(useMusicStore.getState(), 2, true);
    switchTrack(makeAudio(), "next");
    expect(index()).toBe(1);
  });
});
