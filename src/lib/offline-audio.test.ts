import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setManualLocalOnly } from "@/lib/network-policy";
import {
  getOfflineAudioUrl,
  hasOfflineAudio,
  peekOfflineAudioUrl,
  pinPlayingAudioUrl,
  storeNextOfflineAudio,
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

describe("storeNextOfflineAudio", () => {
  afterEach(() => {
    setManualLocalOnly(true);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const path =
    "/music-api/cache/audio?key=" +
    createHash("sha256").update("netease:900").digest("hex");
  const track = { id: "900", source: "netease" } as const;
  const signal = new AbortController().signal;

  const stub = (status: number) => {
    const files = new Map<string, Response>();
    vi.stubGlobal("caches", {
      open: async () => ({
        match: async (key: string) => files.get(key),
        put: async (key: string, value: Response) => void files.set(key, value),
      }),
    });
    const fetchMock = vi.fn(async () => new Response("audio", { status }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: () => "blob:next" })
    );
    return { files, fetchMock };
  };

  it("does nothing offline, or for a file the server does not store", async () => {
    const { fetchMock } = stub(200);
    setManualLocalOnly(true);
    await storeNextOfflineAudio(track, path, signal);
    setManualLocalOnly(false);
    await storeNextOfflineAudio(track, "https://cdn.test/a.mp3", signal);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never stores a failed response", async () => {
    const { files } = stub(404);
    setManualLocalOnly(false);
    await storeNextOfflineAudio(track, path, signal);
    expect(files.size).toBe(0);
    expect(peekOfflineAudioUrl(track)).toBeNull();
  });

  it("stores the file and has it ready to play synchronously", async () => {
    const { files } = stub(200);
    setManualLocalOnly(false);
    await storeNextOfflineAudio(track, path, signal);
    expect([...files.keys()]).toEqual([path]);
    expect(peekOfflineAudioUrl(track)).toBe("blob:next");
  });
});
