"use client";

import { useRef, useEffect } from "react";
import { useMusicStore } from "@/store/music-store";
import { pinPlayingCover } from "@/lib/cover-cache";
import { useMusicCover } from "@/hooks/useMusicCover";
import { useAudioElement } from "@/hooks/useAudioElement";
import { useSeekHandler } from "@/hooks/useSeekHandler";
import { useAudioPlaybackControl } from "@/hooks/useAudioPlaybackControl";
import { useMediaSessionIntegration } from "@/hooks/useMediaSessionIntegration";
import { useAudioEventHandlers } from "@/hooks/useAudioEventHandlers";
import { useAudioTrackLoader } from "@/hooks/useAudioTrackLoader";
import { useSleepTimer } from "@/hooks/useSleepTimer";
import { useAudioPreloader } from "@/hooks/useAudioPreloader";

export function GlobalMusicPlayer() {
  const audioRef = useAudioElement();
  const currentTrack = useMusicStore((s) => s.queue[s.currentIndex]);
  const setCoverUrl = useMusicStore((s) => s.setCoverUrl);
  const coverUrl = useMusicCover(currentTrack);

  useEffect(() => {
    pinPlayingCover(coverUrl);
    setCoverUrl(coverUrl);
  }, [coverUrl, setCoverUrl]);

  // Returning to the app while music plays: go straight to the player.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const state = useMusicStore.getState();
      const audio = audioRef.current;
      const playing = state.isPlaying || (audio !== null && !audio.paused);
      if (playing && state.queue[state.currentIndex]) {
        state.setIsFullScreenPlayer(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [audioRef]);

  const isSwitchingTrackRef = useRef(false);
  const hasRecordedRef = useRef(false);

  useSleepTimer(audioRef);
  useSeekHandler(audioRef);
  useAudioTrackLoader(audioRef, isSwitchingTrackRef, hasRecordedRef);
  useAudioPlaybackControl(audioRef, isSwitchingTrackRef);
  useAudioEventHandlers(audioRef, isSwitchingTrackRef, hasRecordedRef);
  useMediaSessionIntegration(audioRef, coverUrl);
  useAudioPreloader(audioRef);

  return (
    <audio ref={audioRef} className="sr-only" preload="auto" playsInline />
  );
}
