import type { MusicTrack } from "@/types/music";

/**
 * Last-seen 红心 list, so the home page can show songs at once on launch while
 * the fresh list loads in the background, and needs no network at all in
 * offline mode. Holds the first page until every page has been loaded once
 * (then `detail.hasMore` is false). Track metadata only (no credentials);
 * removed on logout with the other session caches.
 */
const PREFIX = "home-list-v1:";

export interface HomeListSnapshot<T> {
  detail: T;
  tracks: MusicTrack[];
}

/** Last parsed list: the same stored text always yields the same objects. */
let parsed: { raw: string; value: unknown } | null = null;

export function readHomeList<T>(id: string): HomeListSnapshot<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + id);
    if (!raw) return null;
    if (parsed?.raw === raw) return parsed.value as HomeListSnapshot<T>;
    const value = JSON.parse(raw) as HomeListSnapshot<T>;
    if (
      !value?.detail ||
      !Array.isArray(value.tracks) ||
      !value.tracks.length
    ) {
      return null;
    }
    parsed = { raw, value };
    return value;
  } catch {
    return null;
  }
}

export function writeHomeList<T>(id: string, value: HomeListSnapshot<T>): void {
  try {
    const raw = JSON.stringify(value);
    localStorage.setItem(PREFIX + id, raw);
    parsed = { raw, value };
  } catch {
    // Storage full or unavailable: the cache is only an optimisation.
  }
}

/**
 * The complete saved list if the freshly fetched first page shows that
 * nothing changed, so the remaining pages need not be downloaded again.
 */
export function reuseCompleteHomeList<
  T extends { trackCount: number; hasMore?: boolean },
>(
  saved: HomeListSnapshot<T> | null,
  fresh: HomeListSnapshot<T>
): HomeListSnapshot<T> | null {
  if (!saved || saved.detail.hasMore !== false) return null;
  if (saved.detail.trackCount !== fresh.detail.trackCount) return null;
  if (fresh.tracks.length > saved.tracks.length) return null;
  return fresh.tracks.every((track, i) => track.id === saved.tracks[i].id)
    ? saved
    : null;
}

export function clearHomeList(): void {
  parsed = null;
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}
