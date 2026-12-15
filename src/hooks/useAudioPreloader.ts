import { useEffect, useRef } from "react";
import { useMusicStore } from "@/store/music-store";
import { logger } from "@/lib/logger";
import { buildUrlCacheKey } from "@/store/url-cache-store";
import { isSameTrackIdentity } from "@/lib/utils/track-identity";
import { resolveTrackUrl } from "@/lib/audio-resolver";
import { canUseNetwork } from "@/lib/network-policy";

/** 预加载触发阈值：剩余秒数（兜底重试用） */
const PRELOAD_THRESHOLD_SECONDS = 20;

/** 预加载节流间隔（毫秒） */
const PRELOAD_THROTTLE_MS = 1000;

/** 开播后提前预加载下一首的延迟（毫秒），确保息屏前下一首 URL 已就绪 */
const EARLY_PRELOAD_DELAY_MS = 2000;

/**
 * 音频预加载 hook
 * 1. 当前歌曲开播后短暂延迟即预解析下一首 URL（息屏前就绪，避免锁屏后无法切歌）
 * 2. 监听 timeupdate 作为兜底（仅在尚未预加载成功且临近结束时触发，成功后直接短路）
 */
export function useAudioPreloader(
  audioRef: React.RefObject<HTMLAudioElement | null>
) {
  const requestIdRef = useRef(0);
  const lastCheckTimeRef = useRef(0);
  const preloadedKeyRef = useRef<string | null>(null);
  const preloadControllerRef = useRef<AbortController | null>(null);
  const earlyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const clearEarlyTimer = () => {
      if (earlyTimerRef.current) {
        clearTimeout(earlyTimerRef.current);
        earlyTimerRef.current = null;
      }
    };

    const triggerPreload = (requireNearEnd: boolean) => {
      const state = useMusicStore.getState();
      const { isPlaying, isRepeat, queue, currentIndex, quality } = state;

      // 前置条件检查
      if (!isPlaying) return;
      if (!navigator.onLine && !canUseNetwork()) return;
      if (!queue.length) return;
      if (queue.length <= 1 && !isRepeat) return;

      if (requireNearEnd) {
        const duration = audio.duration || 0;
        const currentTime = audio.currentTime || 0;
        const remaining = duration - currentTime;
        if (duration <= 30 || remaining > PRELOAD_THRESHOLD_SECONDS) return;
      }

      // 计算下一首索引
      const nextIndex = (currentIndex + 1) % queue.length;
      const nextTrack = queue[nextIndex];
      const currentTrack = queue[currentIndex];
      if (!nextTrack || !currentTrack) return;

      // 本地音源无需预加载
      if (nextTrack.source === "local") return;

      // 防止重复预加载同一首歌
      const preloadKey = buildUrlCacheKey(
        nextTrack.source,
        nextTrack.id,
        nextTrack.url_id,
        quality
      );
      if (preloadedKeyRef.current === preloadKey) return;

      // 递增 requestId 取消之前的预加载
      const requestId = ++requestIdRef.current;
      preloadControllerRef.current?.abort();
      const controller = new AbortController();
      preloadControllerRef.current = controller;

      const stillOwnsPreload = () => {
        if (controller.signal.aborted || requestId !== requestIdRef.current) {
          return false;
        }
        const latest = useMusicStore.getState();
        const latestCurrent = latest.queue[latest.currentIndex];
        const latestNext =
          latest.queue[(latest.currentIndex + 1) % latest.queue.length];
        return (
          latest.quality === quality &&
          latest.currentIndex === currentIndex &&
          isSameTrackIdentity(latestCurrent, currentTrack) &&
          isSameTrackIdentity(latestNext, nextTrack)
        );
      };

      // 异步预加载
      void (async () => {
        try {
          const qualityNum = parseInt(quality, 10) || 192;
          if (!stillOwnsPreload()) return;
          const { url } = await resolveTrackUrl(
            nextTrack,
            qualityNum,
            controller.signal
          );

          // 检查是否被取消
          if (!stillOwnsPreload()) return;

          if (!url) return;

          // URL resolution already warms the session-memory cache (or offline
          // blob map). Never prefetch raw audio bytes with no-cors.
          preloadedKeyRef.current = preloadKey;

          logger.info("useAudioPreloader", "Preload success", {
            trackId: nextTrack.id,
            source: nextTrack.source,
          });
        } catch (err) {
          // 静默失败，不影响主播放流程
          if (
            requestId === requestIdRef.current &&
            !controller.signal.aborted
          ) {
            logger.warn("useAudioPreloader", "Preload failed", {
              trackId: nextTrack.id,
              source: nextTrack.source,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      })();
    };

    const handlePlaying = () => {
      // Already preloaded for the current track: nothing to schedule.
      if (preloadedKeyRef.current) return;
      clearEarlyTimer();
      earlyTimerRef.current = setTimeout(() => {
        earlyTimerRef.current = null;
        triggerPreload(false);
      }, EARLY_PRELOAD_DELAY_MS);
    };

    const handleTimeUpdate = () => {
      // Once preloaded, short-circuit immediately without waking store logic.
      if (preloadedKeyRef.current) return;
      const now = Date.now();
      if (now - lastCheckTimeRef.current < PRELOAD_THROTTLE_MS) return;
      lastCheckTimeRef.current = now;
      triggerPreload(true);
    };

    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("timeupdate", handleTimeUpdate);
    return () => {
      clearEarlyTimer();
      audio.removeEventListener("playing", handlePlaying);
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      preloadControllerRef.current?.abort();
    };
  }, [audioRef]);

  // 队列变更时重置预加载状态
  useEffect(() => {
    const unsubscribe = useMusicStore.subscribe((state, prevState) => {
      if (
        state.queue !== prevState.queue ||
        state.currentIndex !== prevState.currentIndex ||
        state.quality !== prevState.quality
      ) {
        if (earlyTimerRef.current) {
          clearTimeout(earlyTimerRef.current);
          earlyTimerRef.current = null;
        }
        preloadedKeyRef.current = null;
        requestIdRef.current++;
        preloadControllerRef.current?.abort();
        preloadControllerRef.current = null;
      }
    });
    return unsubscribe;
  }, []);
}
