import type { MusicTrack } from "@/types/music";
import { canUseNetwork } from "@/lib/network-policy";

/**
 * Offline copies of the owner's cached 红心 songs, kept in Cache Storage on
 * the phone. The server already stores each song in R2 under an opaque key
 * (sha256 of "netease:<id>"), so the phone downloads the same file once and
 * plays it from disk afterwards: instant start, no network, no cost.
 */
const OFFLINE_CACHE = "offline-audio-v1";
const AUDIO_PATH = "/music-api/cache/audio?key=";
const MAX_LIVE_BLOB_URLS = 4;
/** Pause between consecutive background downloads to avoid heating the phone. */
const SYNC_PACE_DELAY_MS = 1500;

/** Least recently used first. */
const liveBlobUrls = new Map<string, string>();
const pendingBlobUrls = new Map<string, Promise<string | null>>();
let playingUrl: string | null = null;

/** Mark a song as just used so it is evicted last. */
function touchBlobUrl(songId: string): string | null {
  const url = liveBlobUrls.get(songId);
  if (!url) return null;
  liveBlobUrls.delete(songId);
  liveBlobUrls.set(songId, url);
  return url;
}

/** The URL the player is using now; its blob must never be revoked. */
export function pinPlayingAudioUrl(url: string): void {
  playingUrl = url;
}

function evictBlobUrls(newestId: string): void {
  for (const [id, url] of liveBlobUrls) {
    if (liveBlobUrls.size <= MAX_LIVE_BLOB_URLS) return;
    if (id === newestId || url === playingUrl) continue;
    liveBlobUrls.delete(id);
    URL.revokeObjectURL(url);
  }
}

function isOfflineCapable(): boolean {
  return typeof caches !== "undefined" && !!crypto?.subtle;
}

function neteaseId(track: Pick<MusicTrack, "id" | "source">): string | null {
  if (track.source !== "netease" && track.source !== "_netease") return null;
  const id = String(track.id).replace(/^(?:netrack_|ne_track_)/, "");
  return /^\d{1,20}$/.test(id) ? id : null;
}

async function audioPath(songId: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`netease:${songId}`)
  );
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `${AUDIO_PATH}${hex}`;
}

/** Synchronously return an already-warmed blob: URL for this song, if any. */
export function peekOfflineAudioUrl(
  track: Pick<MusicTrack, "id" | "source">
): string | null {
  const songId = neteaseId(track);
  if (!songId) return null;
  return touchBlobUrl(songId);
}

/** A blob: URL for the song if it is stored on this phone, else null. */
export async function getOfflineAudioUrl(
  track: Pick<MusicTrack, "id" | "source">
): Promise<string | null> {
  const songId = neteaseId(track);
  if (!songId || !isOfflineCapable()) return null;
  const existing = touchBlobUrl(songId);
  if (existing) return existing;
  // The loader and the preloader may ask for the same song at once.
  const pending = pendingBlobUrls.get(songId);
  if (pending) return pending;
  const loading = loadBlobUrl(songId).finally(() => {
    pendingBlobUrls.delete(songId);
  });
  pendingBlobUrls.set(songId, loading);
  return loading;
}

async function loadBlobUrl(songId: string): Promise<string | null> {
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    const response = await cache.match(await audioPath(songId));
    if (!response) return null;
    const blob = await response.blob();
    if (blob.size === 0) return null;
    const url = URL.createObjectURL(
      blob.type ? blob : new Blob([blob], { type: "audio/mpeg" })
    );
    liveBlobUrls.set(songId, url);
    // Keep only the current and preloaded songs' blobs alive.
    evictBlobUrls(songId);
    return url;
  } catch {
    return null;
  }
}

/**
 * Download the next song ahead of time and load it, so it starts at once when
 * the current one ends. Only for files the server already stores (`url` is the
 * opaque cache path); a later sync removes it again unless it is a 红心 song.
 */
export async function storeNextOfflineAudio(
  track: Pick<MusicTrack, "id" | "source">,
  url: string,
  signal: AbortSignal
): Promise<void> {
  const songId = neteaseId(track);
  if (!songId || !isOfflineCapable() || !canUseNetwork()) return;
  try {
    const path = await audioPath(songId);
    if (url !== path || signal.aborted) return;
    const response = await fetch(path, {
      credentials: "include",
      cache: "no-store",
      signal,
    });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      return;
    }
    const cache = await caches.open(OFFLINE_CACHE);
    await cache.put(path, response);
    if (!signal.aborted) await getOfflineAudioUrl(track);
  } catch {
    // Playback falls back to streaming the URL.
  }
}

/** Whether the song is already stored on this phone (cheap cache lookup). */
export async function hasOfflineAudio(
  track: Pick<MusicTrack, "id" | "source">
): Promise<boolean> {
  const songId = neteaseId(track);
  if (!songId || !isOfflineCapable()) return false;
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    return !!(await cache.match(await audioPath(songId)));
  } catch {
    return false;
  }
}

/** How many songs are stored on this phone (no network needed). */
export async function countOfflineAudio(): Promise<number | null> {
  if (!isOfflineCapable()) return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    return (await cache.keys()).length;
  } catch {
    return null;
  }
}

export interface OfflineSyncProgress {
  /** songs that should be on the phone */
  total: number;
  /** songs already on the phone */
  stored: number;
  /** a download is running */
  running: boolean;
}

export interface OfflineUsage {
  usedBytes: number;
  quotaBytes: number;
}

export async function getOfflineUsage(): Promise<OfflineUsage | null> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate) return null;
    return {
      usedBytes: estimate.usage ?? 0,
      quotaBytes: estimate.quota ?? 0,
    };
  } catch {
    return null;
  }
}

let activeSync: Promise<void> | null = null;

/**
 * Make the phone hold exactly `songIds` (newest first): delete songs no longer
 * wanted, then download missing ones one at a time so playback keeps the
 * network. Only one sync runs at a time.
 */
export function syncOfflineAudio(
  songIds: string[],
  onProgress: (progress: OfflineSyncProgress) => void
): Promise<void> {
  if (activeSync || !isOfflineCapable()) return activeSync ?? Promise.resolve();
  activeSync = runSync(songIds, onProgress).finally(() => {
    activeSync = null;
  });
  return activeSync;
}

function paceDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runSync(
  songIds: string[],
  onProgress: (progress: OfflineSyncProgress) => void
): Promise<void> {
  // Ask iOS not to evict these files when space runs low.
  await navigator.storage?.persist?.().catch(() => false);
  const cache = await caches.open(OFFLINE_CACHE);
  const wanted = new Map<string, string>();
  for (const id of songIds) {
    if (/^\d{1,20}$/.test(id)) wanted.set(await audioPath(id), id);
  }

  const storedPaths = new Set<string>();
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    const path = `${url.pathname}${url.search}`;
    if (wanted.has(path)) storedPaths.add(path);
    else await cache.delete(request); // un-liked song
  }

  const missing = [...wanted.keys()].filter((path) => !storedPaths.has(path));
  let stored = storedPaths.size;
  const report = (running: boolean) =>
    onProgress({ total: wanted.size, stored, running });
  report(missing.length > 0);

  for (let i = 0; i < missing.length; i += 1) {
    const path = missing[i];
    // Pace consecutive downloads so radio + disk writes don't run at 100% duty
    // cycle while audio is streaming (especially over Bluetooth).
    if (i > 0) await paceDelay(SYNC_PACE_DELAY_MS);
    // No connection or offline mode: no downloads.
    if (!canUseNetwork()) break;
    // Never download in the background: radio + disk writes heat the phone.
    if (document.visibilityState === "hidden") break;
    try {
      const response = await fetch(path, {
        credentials: "include",
        cache: "no-store",
      });
      if (response.status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        continue;
      }
      await cache.put(path, response);
      stored += 1;
      report(true);
    } catch (error) {
      // Quota full: stop rather than fail every remaining song.
      if (error instanceof DOMException && error.name === "QuotaExceededError")
        break;
    }
  }
  report(false);
}
