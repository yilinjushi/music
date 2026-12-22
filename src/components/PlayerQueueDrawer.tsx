"use client";

import { useRef, useState } from "react";
import { Trash2, X, Dices } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import type { MusicTrack } from "@/types/music";

interface PlayerQueueDrawerProps {
  queue: MusicTrack[];
  currentIndex: number;
  isShuffle: boolean;
  onPlay: (index: number) => void;
  onClear: () => void;
  onReshuffle: () => void;
  onRemove: (track: MusicTrack) => void;
  trigger: React.ReactNode;
}

const ROW_HEIGHT = 60;

/**
 * Mounted only while the drawer is open. Renders just the visible rows: the
 * queue often holds the whole 红心 list. Rows carry no covers on purpose.
 */
function QueueRows({
  queue,
  currentIndex,
  onSelect,
  onRemove,
}: {
  queue: MusicTrack[];
  currentIndex: number;
  onSelect: (index: number) => void;
  onRemove: (track: MusicTrack) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [initialOffset] = useState(() =>
    Math.max(0, (currentIndex - 3) * ROW_HEIGHT)
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- not memoized
  const virtualizer = useVirtualizer({
    count: queue.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    initialOffset,
    overscan: 4,
    useFlushSync: false,
  });

  return (
    <div
      ref={scrollRef}
      className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
    >
      <div
        className="relative mb-[calc(1rem+var(--safe-area-bottom))]"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const track = queue[index];
          const isCurrent = index === currentIndex;
          return (
            <div
              key={key}
              className="absolute left-0 top-0 flex w-full items-center pl-6 pr-3"
              style={{
                height: ROW_HEIGHT,
                transform: `translateY(${start}px)`,
              }}
            >
              <button
                type="button"
                className="flex h-full min-w-0 flex-1 flex-col justify-center text-left active:opacity-60"
                onClick={() => onSelect(index)}
                aria-label={`播放 ${track.name}`}
                aria-current={isCurrent ? "true" : undefined}
              >
                <span
                  className={cn(
                    "w-full truncate text-base font-medium leading-6",
                    isCurrent ? "text-primary" : "text-foreground"
                  )}
                >
                  {track.name}
                </span>
                <span className="w-full truncate text-[13px] leading-5 text-muted-foreground">
                  {track.artist.join(" / ")}
                </span>
              </button>
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
                onClick={() => {
                  if (isCurrent && !confirm(`确定删除《${track.name}》吗？`))
                    return;
                  onRemove(track);
                }}
                aria-label={`删除 ${track.name}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PlayerQueueDrawer({
  queue,
  currentIndex,
  isShuffle,
  onPlay,
  onClear,
  onReshuffle,
  onRemove,
  trigger,
}: PlayerQueueDrawerProps) {
  const [open, setOpen] = useState(false);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent
        className="h-[75vh] max-h-[75vh] gap-0 rounded-t-3xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <DrawerHeader className="shrink-0 py-2 pl-6 pr-3">
          <DrawerTitle className="sr-only">播放列表</DrawerTitle>
          <DrawerDescription className="sr-only">
            当前播放队列，可切换、清空或删除歌曲。
          </DrawerDescription>
          <div className="flex items-center justify-between">
            <p className="flex min-h-11 items-center text-lg font-bold text-foreground">
              播放列表
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {queue.length}
              </span>
            </p>
            <div className="flex items-center">
              {isShuffle && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 rounded-full text-muted-foreground"
                  onClick={onReshuffle}
                  aria-label="再次打乱"
                >
                  <Dices className="size-5" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11 rounded-full text-muted-foreground"
                onClick={onClear}
                aria-label="清空播放列表"
              >
                <Trash2 className="size-5" />
              </Button>
            </div>
          </div>
        </DrawerHeader>

        <QueueRows
          queue={queue}
          currentIndex={currentIndex}
          onSelect={(index) => {
            onPlay(index);
            setOpen(false);
          }}
          onRemove={onRemove}
        />
      </DrawerContent>
    </Drawer>
  );
}
