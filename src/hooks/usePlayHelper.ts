import { useMusicStore } from "@/store/music-store";
import { MusicTrack } from "@/types/music";
import { useCallback } from "react";
import {
  findTrackIdentityIndex,
  isSameTrackIdentity,
} from "@/lib/utils/track-identity";

/**
 * 获取播放全部时的起始索引
 * 随机模式下返回随机索引，否则返回 0
 */
export function getPlayAllStartIndex(
  tracksLength: number,
  isShuffle: boolean
): number {
  if (tracksLength <= 0) return 0;
  if (isShuffle) {
    return Math.floor(Math.random() * tracksLength);
  }
  return 0;
}

export function usePlayHelper() {
  // Reads the store when used, so callers do not re-render on track changes.
  const handlePlay = useCallback(
    (track: MusicTrack, list: MusicTrack[], contextId?: string) => {
      const { queue, currentIndex, playContext, togglePlay } =
        useMusicStore.getState();
      if (isSameTrackIdentity(queue[currentIndex], track)) {
        togglePlay();
        return;
      }

      const index = findTrackIdentityIndex(list, track);
      if (index === -1) return;

      playContext(list, index, contextId);
    },
    []
  );

  /**
   * 播放全部歌曲
   * 根据 isShuffle 状态决定从第一首还是随机一首开始播放
   */
  const playAll = useCallback((tracks: MusicTrack[], contextId?: string) => {
    if (tracks.length === 0) return;

    const { isShuffle, playContext } = useMusicStore.getState();
    const startIndex = getPlayAllStartIndex(tracks.length, isShuffle);
    playContext(tracks, startIndex, contextId);
  }, []);

  return { handlePlay, playAll };
}
