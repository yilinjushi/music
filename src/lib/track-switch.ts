import {
  getCachedPlayableUrlSync,
  prestartCachedTrackSync,
} from "@/lib/audio-prestart";
import { logger } from "@/lib/logger";
import { canUseNetwork, isLocalOnly } from "@/lib/network-policy";
import { getOfflineAudioUrl } from "@/lib/offline-audio";
import { useMusicStore, type MusicState } from "@/store/music-store";
import type { MusicTrack } from "@/types/music";

/** How far to look for a song that is stored on the phone. */
const MAX_SCAN = 200;

type QueuePosition = Pick<MusicState, "queue" | "currentIndex" | "quality">;

/**
 * The song that will follow the current one, chosen and warmed ahead of time
 * by useAudioPreloader. `ended` must start the next song synchronously or a
 * locked phone suspends the page, so nothing can be looked up at that point.
 */
let preparedNext:
  (QueuePosition & { nextIndex: number; fallback: boolean }) | null = null;

/**
 * `fallback`: a stored song that stands in while the real next song cannot be
 * resolved (weak signal). It is replaced as soon as that succeeds.
 */
export function setPreparedNext(
  position: QueuePosition,
  nextIndex: number,
  fallback = false
): void {
  const { queue, currentIndex, quality } = position;
  preparedNext = { queue, currentIndex, quality, nextIndex, fallback };
}

export function clearPreparedNext(): void {
  preparedNext = null;
}

/** Whether the prepared song for this position is final, not a fallback. */
export function isNextReady(position: QueuePosition): boolean {
  return getPreparedNextIndex(position) !== null && !preparedNext?.fallback;
}

/** Index prepared for exactly this queue position, else null. */
export function getPreparedNextIndex(position: QueuePosition): number | null {
  return preparedNext &&
    preparedNext.queue === position.queue &&
    preparedNext.currentIndex === position.currentIndex &&
    preparedNext.quality === position.quality
    ? preparedNext.nextIndex
    : null;
}

export function wrapIndex(index: number, length: number): number {
  return ((index % length) + length) % length;
}

/**
 * Without network: the nearest other song in `direction` that can play from
 * the phone. Its file is warmed, so it can then be started synchronously.
 */
export async function findStoredIndex(
  queue: MusicTrack[],
  fromIndex: number,
  direction: 1 | -1,
  signal?: AbortSignal
): Promise<number | null> {
  const limit = Math.min(queue.length - 1, MAX_SCAN);
  for (let step = 1; step <= limit; step += 1) {
    if (signal?.aborted) return null;
    const index = wrapIndex(fromIndex + direction * step, queue.length);
    const track = queue[index];
    if (track.source === "local" || (await getOfflineAudioUrl(track))) {
      return index;
    }
  }
  return null;
}

type SwitchReason = "ended" | "next" | "previous";

/**
 * Move to the neighbouring song and, when its URL is already known, start it
 * within the current event so the background audio session never goes idle.
 */
export function switchTrack(
  audio: HTMLAudioElement | null,
  reason: SwitchReason,
  onPrestart?: () => void
): void {
  const state = useMusicStore.getState();
  const { queue, currentIndex, quality } = state;
  if (!queue.length) return;
  const direction = reason === "previous" ? -1 : 1;
  const neighbour = wrapIndex(currentIndex + direction, queue.length);

  const commit = (index: number, how: string) => {
    const prestarted = prestartCachedTrackSync(
      audio,
      queue[index],
      quality,
      useMusicStore.getState().playbackSpeed
    );
    if (prestarted) onPrestart?.();
    if (document.visibilityState === "hidden") {
      // "warn" because exported diagnostics leave out "info" entries.
      logger.warn("track-switch", `Background switch (${reason})`, {
        prestarted,
        how,
        mode: isLocalOnly() ? "offline" : "online",
        onLine: navigator.onLine,
        from: currentIndex,
        to: index,
      });
    }
    useMusicStore.getState().setCurrentIndexAndPlay(index);
  };

  // With the app on screen a manual "next" always means the real neighbour;
  // the fallback only matters when nothing but an instant start will survive.
  const mayUseFallback =
    reason === "ended" || document.visibilityState === "hidden";
  const prepared =
    direction === 1 && (isNextReady(state) || mayUseFallback)
      ? getPreparedNextIndex(state)
      : null;
  if (prepared !== null) {
    return commit(prepared, isNextReady(state) ? "prepared" : "fallback");
  }
  if (
    canUseNetwork() ||
    queue[neighbour].source === "local" ||
    getCachedPlayableUrlSync(queue[neighbour], quality)
  ) {
    return commit(neighbour, "neighbour");
  }

  // Offline and nothing warmed: find a stored song first. During a manual skip
  // the current song keeps playing meanwhile, which keeps the page awake.
  void findStoredIndex(queue, currentIndex, direction).then((found) => {
    const latest = useMusicStore.getState();
    if (latest.queue !== queue || latest.currentIndex !== currentIndex) return;
    commit(found ?? neighbour, found === null ? "none-stored" : "searched");
  });
}
