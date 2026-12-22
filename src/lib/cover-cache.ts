/**
 * Cover images kept in Cache Storage on the phone, so a song that plays from
 * the phone can show its cover without waking the network.
 */
const COVER_CACHE = "cover-images-v1";
const MAX_LIVE_BLOB_URLS = 4;

/** Least recently used first. */
const liveBlobUrls = new Map<string, string>();
let playingCoverUrl: string | null = null;
const storing = new Set<string>();

function isCacheable(url: string): boolean {
  return typeof caches !== "undefined" && url.startsWith("https://");
}

/** The cover on the player and lock screen; its blob must not be revoked. */
export function pinPlayingCover(url: string | null): void {
  playingCoverUrl = url;
}

/** Synchronously: the blob: URL of a cover that was loaded before. */
export function peekStoredCoverUrl(url: string): string | null {
  const blobUrl = liveBlobUrls.get(url);
  if (!blobUrl) return null;
  liveBlobUrls.delete(url);
  liveBlobUrls.set(url, blobUrl);
  return blobUrl;
}

/** A blob: URL for a cover already stored on the phone, else null. */
export async function getStoredCoverUrl(url: string): Promise<string | null> {
  if (!isCacheable(url)) return null;
  const existing = peekStoredCoverUrl(url);
  if (existing) return existing;
  try {
    const cache = await caches.open(COVER_CACHE);
    const response = await cache.match(url);
    if (!response) return null;
    const blob = await response.blob();
    if (blob.size === 0) return null;
    // Another caller may have loaded the same cover in the meantime.
    const loaded = peekStoredCoverUrl(url);
    if (loaded) return loaded;
    const blobUrl = URL.createObjectURL(blob);
    liveBlobUrls.set(url, blobUrl);
    for (const [key, live] of liveBlobUrls) {
      if (liveBlobUrls.size <= MAX_LIVE_BLOB_URLS) break;
      if (key === url || live === playingCoverUrl) continue;
      liveBlobUrls.delete(key);
      URL.revokeObjectURL(live);
    }
    return blobUrl;
  } catch {
    return null;
  }
}

/** NetEase's image CDN can resize; a phone-sized copy is plenty. */
export function phoneSizedCoverUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith(".music.126.net") && !parsed.search) {
      return `${url}?param=500y500`;
    }
  } catch {
    // Fall through to the original link.
  }
  return url;
}

/**
 * Store every missing cover on the phone, one at a time. Covers already
 * stored are skipped, so repeated calls only download what is new.
 */
export async function storeCovers(
  urls: string[],
  shouldContinue: () => boolean
): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(COVER_CACHE);
    const stored = new Set((await cache.keys()).map((request) => request.url));
    for (const url of new Set(urls)) {
      if (!shouldContinue()) return;
      if (!isCacheable(url) || stored.has(new URL(url).href)) continue;
      await storeCover(url);
    }
  } catch {
    // Covers are optional.
  }
}

/** Store a cover on the phone (best effort, once per session per cover). */
export async function storeCover(url: string): Promise<void> {
  if (!isCacheable(url) || storing.has(url)) return;
  storing.add(url);
  try {
    const cache = await caches.open(COVER_CACHE);
    if (await cache.match(url)) return;
    const response = await fetch(phoneSizedCoverUrl(url), { mode: "cors" });
    if (response.status === 200) await cache.put(url, response);
  } catch {
    // CDN without CORS, quota full, etc.: covers are optional.
    storing.delete(url);
  }
}
