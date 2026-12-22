import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getOfflineAudioUrl,
  hasOfflineAudio,
  peekOfflineAudioUrl,
  pinPlayingAudioUrl,
} from "@/lib/offline-audio";

describe("hasOfflineAudio", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is true only when the song file is stored on the phone", async () => {
    const match = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal("caches", { open: async () => ({ match }) });

    const track = { id: "123", source: "netease" } as const;
    expect(await hasOfflineAudio(track)).toBe(true);
    expect(await hasOfflineAudio(track)).toBe(false);
    expect(match.mock.calls[0][0]).toMatch(
      /^\/music-api\/cache\/audio\?key=[a-f0-9]{64}$/
    );
  });

  it("is false for songs that can never be stored offline", async () => {
    vi.stubGlobal("caches", { open: async () => ({ match: vi.fn() }) });
    expect(await hasOfflineAudio({ id: "x", source: "local" })).toBe(false);
  });
});

describe("stored song URLs", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shares concurrent loads and never revokes the playing or recent songs", async () => {
    const match = vi.fn(async () => new Response("audio"));
    vi.stubGlobal("caches", { open: async () => ({ match }) });
    let count = 0;
    const revoke = vi.fn();
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: () => `blob:${++count}`,
        revokeObjectURL: revoke,
      })
    );
    const track = (id: number) =>
      ({ id: String(id), source: "netease" }) as const;

    const [a, b] = await Promise.all([
      getOfflineAudioUrl(track(1)),
      getOfflineAudioUrl(track(1)),
    ]);
    expect(a).toBe(b);
    expect(match).toHaveBeenCalledTimes(1);

    pinPlayingAudioUrl(a!);
    await getOfflineAudioUrl(track(2));
    await getOfflineAudioUrl(track(3));
    await getOfflineAudioUrl(track(4));
    peekOfflineAudioUrl(track(2)); // used again, so 3 is now the oldest
    await getOfflineAudioUrl(track(5));

    expect(revoke.mock.calls).toEqual([["blob:3"]]);
    expect(peekOfflineAudioUrl(track(1))).toBe(a);
  });
});
