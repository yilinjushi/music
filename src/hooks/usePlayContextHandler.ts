import { useCallback } from "react";
import { useMusicStore } from "@/store/music-store";
import { getPlayAllStartIndex } from "./usePlayHelper";
import type { MusicTrack } from "@/types/music";
import {
  findTrackIdentityIndex,
  isSameTrackIdentity,
} from "@/lib/utils/track-identity";

export function usePlayContextHandler(list: MusicTrack[], contextId: string) {
  return useCallback(
    (track: MusicTrack | null, index?: number) => {
      const { queue, currentIndex, isShuffle, playContext, togglePlay } =
        useMusicStore.getState();
      if (track && isSameTrackIdentity(track, queue[currentIndex])) {
        togglePlay();
        return;
      }
      const idx =
        index ??
        (track
          ? findTrackIdentityIndex(list, track)
          : getPlayAllStartIndex(list.length, isShuffle));
      if (idx < 0) return;
      playContext(list, Math.max(0, idx), contextId);
    },
    [contextId, list]
  );
}
