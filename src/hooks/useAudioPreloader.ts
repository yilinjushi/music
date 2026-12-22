import { useEffect } from "react";
import { getCachedPlayableUrlSync } from "@/lib/audio-prestart";
import { resolveTrackUrl } from "@/lib/audio-resolver";
import { getStoredCoverUrl } from "@/lib/cover-cache";
import { storeNextOfflineAudio } from "@/lib/offline-audio";
import { forceHttps } from "@shared/utils/url";
import { logger } from "@/lib/logger";
import { canUseNetwork, subscribeLocalOnly } from "@/lib/network-policy";
import {
  clearPreparedNext,
  findStoredIndex,
  getPreparedNextIndex,
  isNextReady,
  setPreparedNext,
  wrapIndex,
} from "@/lib/track-switch";
import { useMusicStore, type MusicState } from "@/store/music-store";
import type { MusicTrack } from "@/types/music";

/** 临近结束时的兜底重试：剩余秒数 */
const RETRY_THRESHOLD_SECONDS = 20;

/** 开播后提前准备下一首的延迟，确保息屏前就绪 */
const EARLY_PRELOAD_DELAY_MS = 2000;

/** 失败后的退避与上限：弱网下反复请求会让蜂窝模块一直工作、手机发热 */
const RETRY_BACKOFF_MS = 5000;
const MAX_ATTEMPTS = 3;

/** Load the next cover too, so the picture changes together with the song. */
async function warmCover(track: MusicTrack): Promise<void> {
  if (canUseNetwork() || !track.pic_id?.startsWith("http")) return;
  await getStoredCoverUrl(forceHttps(track.pic_id));
}

/**
 * 提前选定并准备好下一首，让 `ended` 能同步起播（锁屏后页面一旦空闲就会被挂起）。
 * - 在线：解析下一首的 URL
 * - 离线或没有网络：找到下一首已存在手机里的歌并载入
 */
export function useAudioPreloader(
  audioRef: React.RefObject<HTMLAudioElement | null>
) {
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    let inFlight: AbortController | null = null;
    let earlyTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let retryAt = 0;

    const clearEarlyTimer = () => {
      if (earlyTimer) clearTimeout(earlyTimer);
      earlyTimer = null;
    };

    const reset = () => {
      clearEarlyTimer();
      inFlight?.abort();
      inFlight = null;
      attempts = 0;
      retryAt = 0;
      clearPreparedNext();
    };

    const prepare = async () => {
      const position = useMusicStore.getState();
      const { isPlaying, queue, currentIndex, quality } = position;
      if (!isPlaying || queue.length <= 1) return;
      if (isNextReady(position)) return;
      // One request at a time: restarting a slow one means it never finishes.
      if (inFlight || attempts >= MAX_ATTEMPTS || Date.now() < retryAt) return;

      const controller = new AbortController();
      inFlight = controller;
      attempts += 1;
      let nextIndex: number | null = null;
      let nextUrl = "";
      try {
        if (canUseNetwork()) {
          const index = wrapIndex(currentIndex + 1, queue.length);
          const track = queue[index];
          if (track.source === "local") {
            nextIndex = index;
          } else {
            // Warms the session URL cache (or the offline blob map).
            const { url } = await resolveTrackUrl(
              track,
              parseInt(quality, 10) || 192,
              controller.signal
            );
            if (url) nextIndex = index;
            nextUrl = url;
          }
        } else {
          nextIndex = await findStoredIndex(
            queue,
            currentIndex,
            1,
            controller.signal
          );
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          logger.warn("useAudioPreloader", "Preload failed", {
            attempt: attempts,
            onLine: navigator.onLine,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      // reset() aborts this whenever the queue position or mode changes.
      if (controller.signal.aborted) return;
      if (nextIndex !== null) {
        setPreparedNext(position, nextIndex);
        const next = queue[nextIndex];
        void warmCover(next);
        // A URL alone still means waiting for the network when the song ends.
        // Bring the one next song onto the phone now; it is the same download
        // the player would do, only earlier. `inFlight` stays set so reset()
        // cancels it when the queue moves on.
        await storeNextOfflineAudio(next, nextUrl, controller.signal);
        if (inFlight === controller) inFlight = null;
        return;
      }
      inFlight = null;
      retryAt = Date.now() + RETRY_BACKOFF_MS * attempts;
      await prepareFallback(position);
    };

    // Weak signal: "online" but requests fail. Have a song from the phone
    // ready in case the real next one cannot be resolved before the end.
    const prepareFallback = async (position: MusicState) => {
      if (getPreparedNextIndex(position) !== null) return;
      const { queue, currentIndex } = position;
      const index = await findStoredIndex(queue, currentIndex, 1);
      const latest = useMusicStore.getState();
      const moved =
        latest.queue !== queue ||
        latest.currentIndex !== currentIndex ||
        latest.quality !== position.quality;
      if (index === null || moved) return;
      if (getPreparedNextIndex(latest) === null) {
        setPreparedNext(position, index, true);
      }
    };

    const scheduleEarly = () => {
      clearEarlyTimer();
      earlyTimer = setTimeout(() => {
        earlyTimer = null;
        void prepare();
      }, EARLY_PRELOAD_DELAY_MS);
    };

    const onPlaying = () => {
      if (!isNextReady(useMusicStore.getState())) {
        scheduleEarly();
      }
    };

    const onTimeUpdate = () => {
      const remaining = (audio.duration || 0) - audio.currentTime;
      if (audio.duration > 30 && remaining <= RETRY_THRESHOLD_SECONDS) {
        void prepare();
      }
    };

    // Going on/offline can make the prepared song unusable (a network URL
    // without network) or no longer the right one (a skipped-ahead song).
    const onConnectivityChange = () => {
      const state = useMusicStore.getState();
      const prepared = getPreparedNextIndex(state);
      let keep: number | null = null;
      if (prepared !== null) {
        const track = state.queue[prepared];
        const usable =
          track.source === "local" ||
          getCachedPlayableUrlSync(track, state.quality) !== null;
        const isNeighbour =
          prepared === wrapIndex(state.currentIndex + 1, state.queue.length);
        if (usable && (isNeighbour || !canUseNetwork())) {
          setPreparedNext(state, prepared);
          return;
        }
        if (usable) keep = prepared;
      }
      // A flickering signal must not bypass the retry back-off.
      const pausedUntil = canUseNetwork() ? retryAt : 0;
      reset();
      retryAt = pausedUntil;
      if (keep !== null) setPreparedNext(state, keep, true);
      void prepare();
    };

    const unsubscribeStore = useMusicStore.subscribe((state, previous) => {
      if (
        state.queue === previous.queue &&
        state.currentIndex === previous.currentIndex &&
        state.quality === previous.quality
      ) {
        return;
      }
      reset();
      // Reordering the queue fires no media event, so schedule it here.
      if (state.isPlaying) scheduleEarly();
    });
    const unsubscribeMode = subscribeLocalOnly(onConnectivityChange);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("timeupdate", onTimeUpdate);
    window.addEventListener("online", onConnectivityChange);
    window.addEventListener("offline", onConnectivityChange);
    return () => {
      reset();
      unsubscribeStore();
      unsubscribeMode();
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      window.removeEventListener("online", onConnectivityChange);
      window.removeEventListener("offline", onConnectivityChange);
    };
  }, [audioRef]);
}
