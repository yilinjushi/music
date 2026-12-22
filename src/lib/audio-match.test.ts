import { setManualLocalOnly } from "@/lib/network-policy";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "react-hot-toast";
import type { MusicSource, MusicTrack } from "@/types/music";
import { handleAutoMatch, isAutoMatchIdentityCompatible } from "./audio-match";
import { useMusicStore } from "@/store/music-store";
import { MusicProviderFactory } from "./music-provider";
import { useUrlCacheStore } from "@/store/url-cache-store";
import { getTrackIdentityKey } from "@/lib/utils/track-identity";

vi.mock("@/lib/storage-adapter", () => ({
  idbStorage: {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  },
}));

vi.mock("react-hot-toast", () => ({
  toast: {
    loading: vi.fn(() => "toast-id"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("./music-provider", () => ({
  isAbort: (e: unknown) => e instanceof Error && e.name === "AbortError",
  MusicProviderFactory: {
    getProvider: vi.fn(),
  },
}));

const createTrack = (
  id: string,
  source: MusicSource,
  name = "晴天",
  artist: string[] = ["周杰伦"],
  overrides: Partial<MusicTrack> = {}
): MusicTrack => ({
  id,
  name,
  artist,
  album: "叶惠美",
  pic_id: `pic-${id}`,
  url_id: `url-${id}`,
  lyric_id: `lyric-${id}`,
  source,
  ...overrides,
});

const jooxLoveWrongResults: MusicTrack[] = [
  {
    id: "hkI526VOIC18Gjzyw0mOzQ==",
    name: "愛錯 (feat. 單依純) (Live)",
    artist: ["王力宏", "單依純"],
    album: "愛錯 (feat. 單依純) (Live)",
    pic_id: "3f5d2b0f5b199d9a",
    url_id: "hkI526VOIC18Gjzyw0mOzQ==",
    lyric_id: "hkI526VOIC18Gjzyw0mOzQ==",
    source: "joox",
  },
  {
    id: "azcvmh6Uok1By3JayGGgiQ==",
    name: "對一個⼈愛錯 (Live)",
    artist: ["草蜢"],
    album: "RE: GRASSHOPPER CONCERT 草蜢演唱會2022 Live (Live)",
    pic_id: "88c915b71875d3db",
    url_id: "azcvmh6Uok1By3JayGGgiQ==",
    lyric_id: "azcvmh6Uok1By3JayGGgiQ==",
    source: "joox",
  },
  {
    id: "kCN0Rxo1tdbc0+iNxoyBIg==",
    name: "愛錯",
    artist: ["王力宏"],
    album: "大馬Music Man 紀念精選輯",
    pic_id: "56d1ad3c4f120cd1",
    url_id: "kCN0Rxo1tdbc0+iNxoyBIg==",
    lyric_id: "kCN0Rxo1tdbc0+iNxoyBIg==",
    source: "joox",
  },
  {
    id: "XycYUqjzeRDfcclMz035bw==",
    name: "愛錯",
    artist: ["王力宏"],
    album: "戀愛占星音樂全精選",
    pic_id: "9bfb4b92346fef7e",
    url_id: "XycYUqjzeRDfcclMz035bw==",
    lyric_id: "XycYUqjzeRDfcclMz035bw==",
    source: "joox",
  },
  {
    id: "nBx_njFDSXCkc4u6aeoOOA==",
    name: "愛錯",
    artist: ["王力宏"],
    album: "K情歌 6",
    pic_id: "29aec1fd80013d0c",
    url_id: "nBx_njFDSXCkc4u6aeoOOA==",
    lyric_id: "nBx_njFDSXCkc4u6aeoOOA==",
    source: "joox",
  },
  {
    id: "UG3wnPMoviMtKWFMhNHwWQ==",
    name: "愛錯",
    artist: ["王力宏"],
    album: "心中的日月",
    pic_id: "8bd6fe4136096207",
    url_id: "UG3wnPMoviMtKWFMhNHwWQ==",
    lyric_id: "UG3wnPMoviMtKWFMhNHwWQ==",
    source: "joox",
  },
];

describe("handleAutoMatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(MusicProviderFactory.getProvider).mockReset();
    useMusicStore.setState({
      favorites: [],
      playlists: [],
      queue: [],
      originalQueue: [],
      currentIndex: 0,
      playbackContextEpoch: 0,
      autoMatchContext: null,
      contextId: null,
      autoMatchFavorites: false,
      autoMatchPlaylists: true,
      sourceConfigs: [
        { source: "joox", enabled: true, visible: true },
        { source: "netease", enabled: true, visible: true },
        { source: "kuwo", enabled: true, visible: true },
      ],
    });
    useUrlCacheStore.setState({ urlMap: {}, generation: 0 });
  });

  it("excludes the current track source from auto match sources", async () => {
    const sourceTrack = createTrack("old", "netease");
    const match = createTrack("new", "joox");
    const search = vi
      .fn()
      .mockResolvedValue({ items: [match], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    expect(MusicProviderFactory.getProvider).not.toHaveBeenCalledWith(
      "netease"
    );
  });

  it("stays silent with no toast popups during automatic background matching", async () => {
    const sourceTrack = createTrack("silent-old", "netease");
    const match = createTrack("silent-new", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      currentIndex: 0,
    });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search: vi.fn().mockResolvedValue({ items: [match], hasMore: false }),
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    const matched = await handleAutoMatch(sourceTrack);

    expect(matched).toBe(true);
    expect(toast.loading).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows toast feedback when the user manually switches source", async () => {
    const sourceTrack = createTrack("manual-old", "netease");
    const match = createTrack("manual-new", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      currentIndex: 0,
    });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search: vi.fn().mockResolvedValue({ items: [match], hasMore: false }),
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    const matched = await handleAutoMatch(sourceTrack, "joox");

    expect(matched).toBe(true);
    expect(toast.loading).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalled();
  });

  it("picks Wang Leehom's solo Ai Cuo over the first duet live result", async () => {
    const sourceTrack = createTrack("old", "_netease", "爱错", ["王力宏"], {
      album: "心中的日月",
      duration: 246,
    });
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
    });
    const search = vi
      .fn()
      .mockResolvedValue({ items: jooxLoveWrongResults, hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    expect(useMusicStore.getState().queue[0]?.id).toBe(
      "UG3wnPMoviMtKWFMhNHwWQ=="
    );
  });

  it("rejects the only live featured Ai Cuo result and leaves the queue unchanged", async () => {
    const sourceTrack = createTrack("old", "_netease", "爱错", ["王力宏"], {
      album: "心中的日月",
      duration: 246,
    });
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
    });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search: vi.fn().mockResolvedValue({
        items: [jooxLoveWrongResults[0]],
        hasMore: false,
      }),
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await expect(handleAutoMatch(sourceTrack)).resolves.toBe(false);
    expect(useMusicStore.getState().queue).toEqual([sourceTrack]);
  });

  it("hard-rejects known album and duration conflicts", () => {
    const target = createTrack("old", "_netease", "爱错", ["王力宏"], {
      album: "心中的日月",
      duration: 246,
    });

    expect(
      isAutoMatchIdentityCompatible(
        target,
        createTrack("album-conflict", "joox", "愛錯", ["王力宏"], {
          album: "大马 Music Man 纪念精选辑",
          duration: 246,
        })
      )
    ).toBe(false);
    expect(
      isAutoMatchIdentityCompatible(
        target,
        createTrack("duration-conflict", "joox", "愛錯", ["王力宏"], {
          album: "心中的日月",
          duration: 300,
        })
      )
    ).toBe(false);
  });

  it("accepts a close duration and tolerates an unknown duration", () => {
    const target = createTrack("old", "_netease", "爱错", ["王力宏"], {
      album: "心中的日月",
      duration: 246,
    });
    const close = createTrack("close", "joox", "愛錯", ["王力宏"], {
      album: "心中的日月",
      duration: 251,
    });
    const unknown = createTrack("unknown", "joox", "愛錯", ["王力宏"], {
      album: "心中的日月",
      duration: undefined,
    });

    expect(isAutoMatchIdentityCompatible(target, close)).toBe(true);
    expect(isAutoMatchIdentityCompatible(target, unknown)).toBe(true);
  });

  it("requires independent evidence when artist metadata is missing", () => {
    const target = createTrack("old", "_netease", "爱错", ["王力宏"], {
      album: "心中的日月",
    });
    const evidenced = createTrack("same", "joox", "愛錯", [], {
      album: "心中的日月",
    });
    const unsupported = createTrack("unknown", "joox", "愛錯", [], {
      album: "",
    });

    expect(isAutoMatchIdentityCompatible(target, evidenced)).toBe(true);
    expect(isAutoMatchIdentityCompatible(target, unsupported)).toBe(false);
  });

  it("only updates queue when contextId is 'search'", async () => {
    const sourceTrack = createTrack("old", "netease");
    const match = createTrack("new", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      favorites: [sourceTrack],
      playlists: [
        { id: "p1", name: "歌单", tracks: [sourceTrack], createdAt: 0 },
      ],
      contextId: "search",
    });
    const search = vi
      .fn()
      .mockResolvedValue({ items: [match], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    const state = useMusicStore.getState();
    expect(state.queue[0]?.id).toBe("new");
    expect(state.favorites[0]?.id).toBe("old");
    expect(state.playlists[0]?.tracks[0]?.id).toBe("old");
  });

  it("updates queue and playlists when contextId is 'playlist-xxx'", async () => {
    const sourceTrack = createTrack("old", "netease");
    const match = createTrack("new", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      favorites: [sourceTrack],
      playlists: [
        { id: "p1", name: "歌单", tracks: [sourceTrack], createdAt: 0 },
      ],
      contextId: "playlist-p1",
    });
    const search = vi
      .fn()
      .mockResolvedValue({ items: [match], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    const state = useMusicStore.getState();
    expect(state.queue[0]?.id).toBe("new");
    expect(state.playlists[0]?.tracks[0]?.id).toBe("new");
    expect(state.favorites[0]?.id).toBe("old");
  });

  it("does not update favorites when contextId is 'favorites'", async () => {
    const sourceTrack = createTrack("old", "netease");
    const match = createTrack("new", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      favorites: [sourceTrack],
      playlists: [
        { id: "p1", name: "歌单", tracks: [sourceTrack], createdAt: 0 },
      ],
      contextId: "favorites",
    });
    const search = vi
      .fn()
      .mockResolvedValue({ items: [match], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    const state = useMusicStore.getState();
    expect(state.queue[0]?.id).toBe("new");
    expect(state.favorites[0]?.id).toBe("old");
    expect(state.playlists[0]?.tracks[0]?.id).toBe("old");
  });

  it("updates favorites when autoMatchFavorites is true", async () => {
    const sourceTrack = createTrack("old", "netease");
    const match = createTrack("new", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      favorites: [sourceTrack],
      contextId: "favorites",
      autoMatchFavorites: true,
    });
    const search = vi
      .fn()
      .mockResolvedValue({ items: [match], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    const state = useMusicStore.getState();
    expect(state.queue[0]?.id).toBe("new");
    expect(state.favorites[0]?.id).toBe("new");
  });

  it("does not update playlists when autoMatchPlaylists is false", async () => {
    const sourceTrack = createTrack("old", "netease");
    const match = createTrack("new", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      playlists: [
        { id: "p1", name: "歌单", tracks: [sourceTrack], createdAt: 0 },
      ],
      contextId: "playlist-p1",
      autoMatchPlaylists: false,
    });
    const search = vi
      .fn()
      .mockResolvedValue({ items: [match], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    const state = useMusicStore.getState();
    expect(state.queue[0]?.id).toBe("new");
    expect(state.playlists[0]?.tracks[0]?.id).toBe("old");
  });

  it("excludes previously tried source on second auto match", async () => {
    // 模拟第一次换源后的状态：netease → joox
    const sourceTrack = createTrack("old", "netease");
    const match1 = createTrack("new-joox", "joox");
    const match2 = createTrack("new-kuwo", "kuwo");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
    });

    // 先完成一次从 netease 到 joox 的换源
    const search1 = vi
      .fn()
      .mockResolvedValue({ items: [match1], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search: search1,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    // 验证第一次换源后 autoMatchContext 记录了 netease
    expect(
      useMusicStore.getState().autoMatchContext?.tried.has("netease")
    ).toBe(true);

    // 模拟第二次换源：当前 track 是 joox（第一次换源后的结果）
    const currentTrack = { ...match1 };
    vi.mocked(MusicProviderFactory.getProvider).mockClear();
    useMusicStore.setState({
      queue: [currentTrack],
      originalQueue: [currentTrack],
    });

    const search2 = vi
      .fn()
      .mockResolvedValue({ items: [match2], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockImplementation(
      (source: string) => ({
        source: source as MusicSource,
        search: source === "kuwo" ? search2 : vi.fn(),
        getUrl: vi.fn(),
        getPic: vi.fn(),
        getLyric: vi.fn(),
      })
    );

    await handleAutoMatch(currentTrack);

    // netease 不应该被搜索（已尝试过）
    expect(MusicProviderFactory.getProvider).not.toHaveBeenCalledWith(
      "netease"
    );
    // joox 不应该被搜索（当前源）
    expect(MusicProviderFactory.getProvider).not.toHaveBeenCalledWith("joox");
    // kuwo 应该被搜索
    expect(MusicProviderFactory.getProvider).toHaveBeenCalledWith("kuwo");
  });

  it("resets tried sources when currentIndex changes", async () => {
    // 先完成一次换源，让 autoMatchContext 有数据
    const sourceTrack = createTrack("old", "netease");
    const match1 = createTrack("new-joox", "joox");
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
    });
    const search1 = vi
      .fn()
      .mockResolvedValue({ items: [match1], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search: search1,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(sourceTrack);

    // 确认 tried 中有 netease
    expect(
      useMusicStore.getState().autoMatchContext?.tried.has("netease")
    ).toBe(true);

    // 模拟切歌：currentIndex 变化
    const newTrack = createTrack("other", "netease");
    vi.clearAllMocks();
    vi.mocked(MusicProviderFactory.getProvider).mockReset();
    useMusicStore.setState({
      currentIndex: 1,
      queue: [sourceTrack, newTrack],
      originalQueue: [sourceTrack, newTrack],
    });

    const search2 = vi
      .fn()
      .mockResolvedValue({ items: [match1], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search: search2,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });

    await handleAutoMatch(newTrack);

    // 切歌后 tried 应重置，netease 可以被搜索（作为新的候选排除逻辑）
    // 由于新 track 的 source 也是 netease，当前源 netease 仍应被排除
    expect(MusicProviderFactory.getProvider).not.toHaveBeenCalledWith(
      "netease"
    );
    // autoMatchContext 应更新为新的 index
    expect(useMusicStore.getState().autoMatchContext?.index).toBe(1);
  });

  it("does not inherit tried sources when a different track occupies the same index", async () => {
    const previousTrack = createTrack("previous", "netease");
    const currentTrack = createTrack("current", "netease");
    const match = createTrack("matched", "joox");
    useMusicStore.setState({
      queue: [currentTrack],
      originalQueue: [currentTrack],
      currentIndex: 0,
      playbackContextEpoch: 41,
      autoMatchContext: {
        index: 0,
        contextEpoch: 41,
        trackKey: getTrackIdentityKey(previousTrack),
        tried: new Set<MusicSource>(["joox"]),
      },
    });

    const jooxSearch = vi
      .fn()
      .mockResolvedValue({ items: [match], hasMore: false });
    vi.mocked(MusicProviderFactory.getProvider).mockImplementation(
      (source) => ({
        source,
        search:
          source === "joox"
            ? jooxSearch
            : vi.fn().mockResolvedValue({ items: [], hasMore: false }),
        getUrl: vi.fn(),
        getPic: vi.fn(),
        getLyric: vi.fn(),
      })
    );

    await expect(handleAutoMatch(currentTrack)).resolves.toBe(true);
    expect(jooxSearch).toHaveBeenCalledOnce();

    const state = useMusicStore.getState();
    expect(state.queue[0]).toMatchObject({ id: "matched", source: "joox" });
    expect(state.autoMatchContext).toMatchObject({
      index: 0,
      contextEpoch: state.playbackContextEpoch,
      trackKey: getTrackIdentityKey(state.queue[0]),
    });
    expect(state.autoMatchContext?.tried.has("netease")).toBe(true);
  });

  it("lets only the current A/B owner commit after delayed searches", async () => {
    const sourceTrack = createTrack("old", "netease");
    const matchA = createTrack("late-a", "joox");
    const matchB = createTrack("winner-b", "joox");
    let finishA!: (value: { items: MusicTrack[]; hasMore: boolean }) => void;
    let finishB!: (value: { items: MusicTrack[]; hasMore: boolean }) => void;
    const pendingA = new Promise<{ items: MusicTrack[]; hasMore: boolean }>(
      (resolve) => {
        finishA = resolve;
      }
    );
    const pendingB = new Promise<{ items: MusicTrack[]; hasMore: boolean }>(
      (resolve) => {
        finishB = resolve;
      }
    );
    const search = vi
      .fn()
      .mockReturnValueOnce(pendingA)
      .mockReturnValueOnce(pendingB);
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      favorites: [sourceTrack],
      playlists: [
        { id: "p1", name: "歌单", tracks: [sourceTrack], createdAt: 0 },
      ],
      contextId: "favorites",
      autoMatchFavorites: true,
      autoMatchPlaylists: true,
    });
    const deleteCache = vi.spyOn(useUrlCacheStore.getState(), "delete");
    const controllerA = new AbortController();
    const controllerB = new AbortController();

    const requestA = handleAutoMatch(
      sourceTrack,
      undefined,
      undefined,
      controllerA.signal
    );
    const requestB = handleAutoMatch(
      sourceTrack,
      undefined,
      undefined,
      controllerB.signal
    );
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(2));

    finishB({ items: [matchB], hasMore: false });
    await expect(requestB).resolves.toBe(true);
    finishA({ items: [matchA], hasMore: false });
    await expect(requestA).resolves.toBe(false);

    const state = useMusicStore.getState();
    expect(state.queue[0]?.id).toBe("winner-b");
    expect(state.favorites[0]?.id).toBe("winner-b");
    expect(state.playlists[0]?.tracks[0]?.id).toBe("old");
    expect(deleteCache).toHaveBeenCalledOnce();
    expect(search.mock.calls[0]?.[3]).toBe(controllerA.signal);
    expect(search.mock.calls[1]?.[3]).toBe(controllerB.signal);
  });

  it("aborts and generation-rejects a late manual source switch", async () => {
    const sourceTrack = createTrack("same", "netease");
    const matchA = createTrack("late-manual", "joox");
    const matchB = createTrack("manual-winner", "kuwo");
    let finishA!: (value: { items: MusicTrack[]; hasMore: boolean }) => void;
    let finishB!: (value: { items: MusicTrack[]; hasMore: boolean }) => void;
    const searchA = vi.fn().mockReturnValue(
      new Promise<{ items: MusicTrack[]; hasMore: boolean }>((resolve) => {
        finishA = resolve;
      })
    );
    const searchB = vi.fn().mockReturnValue(
      new Promise<{ items: MusicTrack[]; hasMore: boolean }>((resolve) => {
        finishB = resolve;
      })
    );
    vi.mocked(MusicProviderFactory.getProvider).mockImplementation(
      (source) => ({
        source,
        search: source === "joox" ? searchA : searchB,
        getUrl: vi.fn(),
        getPic: vi.fn(),
        getLyric: vi.fn(),
      })
    );
    useMusicStore.setState({
      queue: [sourceTrack],
      originalQueue: [sourceTrack],
      currentIndex: 0,
      favorites: [sourceTrack],
    });
    const controllerA = new AbortController();
    const controllerB = new AbortController();

    const requestA = handleAutoMatch(
      sourceTrack,
      "joox",
      "/favorites",
      controllerA.signal
    );
    await vi.waitFor(() => expect(searchA).toHaveBeenCalledOnce());
    controllerA.abort();
    const requestB = handleAutoMatch(
      sourceTrack,
      "kuwo",
      "/favorites",
      controllerB.signal
    );
    await vi.waitFor(() => expect(searchB).toHaveBeenCalledOnce());

    finishB({ items: [matchB], hasMore: false });
    await expect(requestB).resolves.toBe(true);
    finishA({ items: [matchA], hasMore: false });
    await expect(requestA).resolves.toBe(false);

    const state = useMusicStore.getState();
    expect(state.queue[0]).toMatchObject({
      id: "manual-winner",
      source: "kuwo",
    });
    expect(state.favorites[0]).toMatchObject({
      id: "manual-winner",
      source: "kuwo",
    });
    expect(searchA.mock.calls[0]?.[3]).toBe(controllerA.signal);
    expect(searchB.mock.calls[0]?.[3]).toBe(controllerB.signal);
  });

  it("does not mutate any owner or URL cache after the active index moves", async () => {
    const sourceTrack = createTrack("old", "netease");
    const otherTrack = createTrack("other", "netease", "稻香");
    const lateMatch = createTrack("late", "joox");
    let finishSearch!: (value: {
      items: MusicTrack[];
      hasMore: boolean;
    }) => void;
    const search = vi.fn().mockReturnValue(
      new Promise<{ items: MusicTrack[]; hasMore: boolean }>((resolve) => {
        finishSearch = resolve;
      })
    );
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });
    useMusicStore.setState({
      queue: [sourceTrack, otherTrack],
      originalQueue: [sourceTrack, otherTrack],
      currentIndex: 0,
      favorites: [sourceTrack],
      playlists: [
        { id: "p1", name: "歌单", tracks: [sourceTrack], createdAt: 0 },
      ],
      contextId: "favorites",
      autoMatchFavorites: true,
      autoMatchContext: null,
    });
    const deleteCache = vi.spyOn(useUrlCacheStore.getState(), "delete");

    const pending = handleAutoMatch(sourceTrack);
    await vi.waitFor(() => expect(search).toHaveBeenCalledOnce());
    useMusicStore.setState({ currentIndex: 1 });
    finishSearch({ items: [lateMatch], hasMore: false });

    await expect(pending).resolves.toBe(false);
    const state = useMusicStore.getState();
    expect(state.queue).toEqual([sourceTrack, otherTrack]);
    expect(state.originalQueue).toEqual([sourceTrack, otherTrack]);
    expect(state.favorites).toEqual([sourceTrack]);
    expect(state.playlists[0]?.tracks).toEqual([sourceTrack]);
    expect(state.autoMatchContext).toBeNull();
    expect(deleteCache).not.toHaveBeenCalled();
  });

  it("rejects a delayed A owner after the queue moves A -> B -> A", async () => {
    const trackA = createTrack("a", "netease", "晴天");
    const trackB = createTrack("b", "netease", "稻香");
    const lateMatch = createTrack("late-a", "joox", "晴天");
    let finishSearch!: (value: {
      items: MusicTrack[];
      hasMore: boolean;
    }) => void;
    const search = vi.fn().mockReturnValue(
      new Promise<{ items: MusicTrack[]; hasMore: boolean }>((resolve) => {
        finishSearch = resolve;
      })
    );
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });
    useMusicStore.setState({
      queue: [trackA, trackB],
      originalQueue: [trackA, trackB],
      currentIndex: 0,
      playbackContextEpoch: 0,
    });
    const staleEpoch = useMusicStore.getState().playbackContextEpoch;
    const deleteCache = vi.spyOn(useUrlCacheStore.getState(), "delete");

    const pending = handleAutoMatch(trackA);
    await vi.waitFor(() => expect(search).toHaveBeenCalledOnce());
    useMusicStore.getState().setCurrentIndexAndPlay(1);
    useMusicStore.getState().setCurrentIndexAndPlay(0);
    expect(useMusicStore.getState().queue[0]).toEqual(trackA);
    expect(useMusicStore.getState().playbackContextEpoch).toBeGreaterThan(
      staleEpoch
    );

    finishSearch({ items: [lateMatch], hasMore: false });
    await expect(pending).resolves.toBe(false);

    expect(useMusicStore.getState().queue).toEqual([trackA, trackB]);
    expect(deleteCache).not.toHaveBeenCalled();
  });

  it("does not search or replace a stored song in offline mode", async () => {
    const track = createTrack("a", "netease", "晴天");
    useMusicStore.setState({ queue: [track], currentIndex: 0 });
    const search = vi.fn();
    vi.mocked(MusicProviderFactory.getProvider).mockReturnValue({
      source: "joox",
      search,
      getUrl: vi.fn(),
      getPic: vi.fn(),
      getLyric: vi.fn(),
    });
    setManualLocalOnly(true);
    try {
      await expect(handleAutoMatch(track)).resolves.toBe(false);
    } finally {
      setManualLocalOnly(false);
    }
    expect(search).not.toHaveBeenCalled();
    expect(useMusicStore.getState().queue).toEqual([track]);
  });
});
