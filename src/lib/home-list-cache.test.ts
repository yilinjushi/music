import { describe, expect, it } from "vitest";
import { reuseCompleteHomeList } from "@/lib/home-list-cache";
import type { MusicTrack } from "@/types/music";

const list = (ids: string[], trackCount: number, hasMore: boolean) => ({
  detail: { trackCount, hasMore },
  tracks: ids.map((id) => ({ id }) as MusicTrack),
});

describe("reuseCompleteHomeList", () => {
  const saved = list(["a", "b", "c"], 3, false);

  it("reuses the full list when the first page is unchanged", () => {
    expect(reuseCompleteHomeList(saved, list(["a", "b"], 3, true))).toBe(saved);
  });

  it("reloads after a like, an unlike, or with only a partial list", () => {
    expect(reuseCompleteHomeList(saved, list(["x", "a"], 4, true))).toBeNull();
    expect(reuseCompleteHomeList(saved, list(["x", "a"], 3, true))).toBeNull();
    expect(
      reuseCompleteHomeList(list(["a"], 3, true), list(["a"], 3, true))
    ).toBeNull();
    expect(reuseCompleteHomeList(null, list(["a"], 3, true))).toBeNull();
  });
});
