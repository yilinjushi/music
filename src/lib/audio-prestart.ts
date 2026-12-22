import { peekOfflineAudioUrl, pinPlayingAudioUrl } from "@/lib/offline-audio";
import { canUseNetwork } from "@/lib/network-policy";
import { normalizeAudioUrlForPlayback } from "@/lib/utils/audio-url";
import { normalizeTrackUrlId } from "@/lib/utils/track-identity";
import { buildUrlCacheKey, useUrlCacheStore } from "@/store/url-cache-store";
import type { MusicTrack } from "@/types/music";

export interface CachedPlayableTrack {
  url: string;
  trackKey: string;
}

export interface PrestartedTrackHandle {
  trackKey: string;
  absoluteUrl: string;
  playPromise: Promise<void>;
}

const prestartedHandles = new WeakMap<
  HTMLAudioElement,
  PrestartedTrackHandle
>();

/**
 * Synchronously look up an already-resolved playable URL for a track.
 * Checks the in-memory offline blob map first, then the session URL cache
 * (when network is allowed). Never performs I/O or awaits a microtask.
 */
export function getCachedPlayableUrlSync(
  track: MusicTrack | null | undefined,
  quality: string
): CachedPlayableTrack | null {
  if (!track?.id || !track.source) return null;
  const urlId = normalizeTrackUrlId(track.url_id);
  const trackKey = buildUrlCacheKey(track.source, track.id, urlId, quality);

  const offlineUrl = peekOfflineAudioUrl(track);
  if (offlineUrl) {
    return { url: offlineUrl, trackKey };
  }

  if (canUseNetwork()) {
    const cached = useUrlCacheStore.getState().get(trackKey);
    if (cached) {
      return { url: normalizeAudioUrlForPlayback(cached), trackKey };
    }
  }

  return null;
}

/**
 * Synchronously assign `audio.src` and invoke `audio.play()` inside an `ended`
 * or Media Session action handler when the next track URL is already cached.
 *
 * Mobile browsers (iOS Safari / Android Chrome) can suspend a hidden PWA or
 * revoke background autoplay if there is an async gap between `ended` and the
 * next `audio.play()`. Starting the cached URL synchronously keeps the OS
 * media session continuously active; `useAudioTrackLoader` then adopts the
 * already-started element and its play promise without pausing or reloading.
 */
export function prestartCachedTrackSync(
  audio: HTMLAudioElement | null,
  track: MusicTrack | null | undefined,
  quality: string,
  playbackSpeed: number
): boolean {
  if (!audio || !track) return false;
  const cached = getCachedPlayableUrlSync(track, quality);
  if (!cached?.url) return false;

  const absoluteUrl = new URL(cached.url, window.location.href).href;
  delete audio.dataset.terminalLoadFailure;
  if (audio.src !== absoluteUrl) {
    audio.src = cached.url;
  }
  pinPlayingAudioUrl(cached.url);
  audio.playbackRate = playbackSpeed;
  audio.load();
  const playPromise = Promise.resolve(audio.play());
  // Prevent unhandled rejection if the prestarted load is superseded before
  // useAudioTrackLoader adopts it; the loader still observes the original error.
  playPromise.catch(() => {});

  prestartedHandles.set(audio, {
    trackKey: cached.trackKey,
    absoluteUrl,
    playPromise,
  });
  return true;
}

/**
 * Consume and return a matching synchronous prestart handle for `audio`.
 * Always clears any stored handle so stale entries never leak across tracks.
 */
export function consumePrestartedTrack(
  audio: HTMLAudioElement | null,
  trackKey?: string
): PrestartedTrackHandle | null {
  if (!audio) return null;
  const handle = prestartedHandles.get(audio);
  prestartedHandles.delete(audio);
  if (!handle || !trackKey) return null;
  if (
    handle.trackKey === trackKey &&
    audio.src === handle.absoluteUrl &&
    !audio.error
  ) {
    return handle;
  }
  return null;
}
