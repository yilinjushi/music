"use client";

import { memo } from "react";
import { ListVideo, Pause, Play } from "lucide-react";
import { useMusicStore } from "@/store/music-store";
import { useShallow } from "zustand/react/shallow";
import { PlayerQueueDrawer } from "./PlayerQueueDrawer";
import { MusicCover } from "./MusicCover";
import { cn } from "@/lib/utils";
import { confirmClearQueue } from "@/lib/utils/clear-queue";

interface MusicNowPlayingBarProps {
  onOpenFullScreen?: () => void;
  /** Whether the tab bar sits below (it then covers the safe area). */
  isTab?: boolean;
}

/**
 * Isolated progress line: the per-second `currentAudioTime` updates never
 * re-render the bar, cover, or queue drawer. A transform needs no layout.
 */
const NowPlayingProgress = memo(function NowPlayingProgress() {
  const progress = useMusicStore((state) =>
    state.duration > 0
      ? Math.min(1, state.currentAudioTime / state.duration)
      : 0
  );
  return (
    <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-border">
      <div
        className="h-full origin-left bg-primary"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
});

export function MusicNowPlayingBar({
  onOpenFullScreen,
  isTab = true,
}: MusicNowPlayingBarProps) {
  const {
    isPlaying,
    isShuffle,
    queue,
    currentIndex,
    coverUrl,
    togglePlay,
    setCurrentIndexAndPlay,
    reshuffle,
    removeFromQueue,
  } = useMusicStore(
    useShallow((state) => ({
      isPlaying: state.isPlaying,
      isShuffle: state.isShuffle,
      queue: state.queue,
      currentIndex: state.currentIndex,
      coverUrl: state.coverUrl,
      togglePlay: state.togglePlay,
      setCurrentIndexAndPlay: state.setCurrentIndexAndPlay,
      reshuffle: state.reshuffle,
      removeFromQueue: state.removeFromQueue,
    }))
  );

  const currentTrack = queue[currentIndex];
  if (!currentTrack) return null;

  return (
    <div
      className={cn(
        "relative flex w-full items-center bg-card pl-4 pr-2",
        !isTab && "pb-(--safe-area-bottom)"
      )}
    >
      <NowPlayingProgress />
      {/* 不含列表按钮，避免遮罩层关闭时 ghost click 误触发全屏 */}
      <button
        type="button"
        className="flex h-16 min-w-0 flex-1 items-center gap-3 text-left active:opacity-60"
        onClick={() => onOpenFullScreen?.()}
        aria-label={`打开正在播放：${currentTrack.name}`}
      >
        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl">
          <MusicCover src={coverUrl} alt="" iconClassName="h-5 w-5" />
        </div>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-medium leading-5 text-foreground">
            {currentTrack.name}
          </span>
          <span className="truncate text-xs leading-4 text-muted-foreground">
            {currentTrack.artist?.join(" / ")}
          </span>
        </span>
      </button>

      <button
        type="button"
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted"
        onClick={togglePlay}
        aria-label={isPlaying ? "暂停" : "播放"}
      >
        {isPlaying ? (
          <Pause className="size-6 fill-current" strokeWidth={0} />
        ) : (
          <Play className="size-6 fill-current" strokeWidth={0} />
        )}
      </button>

      {/* 与可点击区域为兄弟节点，ghost click 不会冒泡 */}
      <PlayerQueueDrawer
        queue={queue}
        currentIndex={currentIndex}
        isShuffle={isShuffle}
        onPlay={setCurrentIndexAndPlay}
        onClear={confirmClearQueue}
        onReshuffle={reshuffle}
        onRemove={removeFromQueue}
        trigger={
          <button
            type="button"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
            aria-label="播放列表"
          >
            <ListVideo className="size-6" strokeWidth={1.75} />
          </button>
        }
      />
    </div>
  );
}
