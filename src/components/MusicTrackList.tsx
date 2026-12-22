import {
  lazy,
  ReactNode,
  RefObject,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type HTMLAttributes,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Button } from "@/components/ui/button";
import {
  ListChecks,
  Plus,
  Heart,
  Download,
  Trash2,
  Loader2,
  Search,
  Check,
  MoreVertical,
  ListPlus,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { MusicTrackItem, TRACK_ROW_HEIGHT } from "./MusicTrackItem";
import { TrackMenu } from "./TrackMenu";
import { AddToPlaylistDrawer } from "./AddToPlaylistDrawer";
import { downloadMusicTrackBatch } from "@/lib/utils/download";
import { useMusicStore } from "@/store/music-store";
import { MusicTrack } from "@/types/music";
import toast from "react-hot-toast";
import { cn, processBatchCPU } from "@/lib/utils";
import {
  getTrackIdentityKey,
  getTrackOccurrenceKeys,
} from "@/lib/utils/track-identity";

const SortableTrackRows = lazy(() =>
  import("./SortableTrackRows").then((module) => ({
    default: module.SortableTrackRows,
  }))
);

interface MusicTrackListProps {
  tracks: MusicTrack[];
  onPlay: (track: MusicTrack) => void;
  scrollContainerRef?: RefObject<HTMLDivElement | null>;
  /** Scroll position to start from. */
  initialScrollTop?: number;
  currentTrackKey?: string | null;
  isPlaying?: boolean;
  onRemove?: (track: MusicTrack, silent?: boolean) => void | Promise<void>;
  onBatchRemove?: (tracks: MusicTrack[]) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  loading?: boolean;
  emptyMessage?: string;
  removeLabel?: string;
  confirmRemove?: boolean;
  showSourceBadge?: boolean;
  onReorder?: (newOrder: MusicTrack[]) => void;
  showItemRemove?: boolean;
  preselectedKeys?: Set<string>;
  onSelectionModeChange?: (active: boolean) => void;
  /** Replaces the "# 标题" column labels with a custom compact header. */
  headerLead?: ReactNode;
  /** Extra buttons in the header; receives the action that starts selecting. */
  headerActions?: (startSelection: () => void) => ReactNode;
}

const FOOTER_HEIGHT = 56;
const NO_KEYS: string[] = [];

export function MusicTrackList({
  tracks,
  onPlay,
  scrollContainerRef,
  initialScrollTop = 0,
  currentTrackKey,
  isPlaying,
  onRemove,
  onBatchRemove,
  onLoadMore,
  hasMore,
  loading,
  emptyMessage = "暂无歌曲",
  removeLabel = "删除",
  confirmRemove,
  showSourceBadge = false,
  onReorder,
  showItemRemove = true,
  preselectedKeys,
  onSelectionModeChange,
  headerLead,
  headerActions,
}: MusicTrackListProps) {
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [isAddToPlaylistOpen, setIsAddToPlaylistOpen] = useState(false);
  const [menuTrack, setMenuTrack] = useState<MusicTrack | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const internalRef = useRef<HTMLDivElement | null>(null);

  const enableDnd = isSelectionMode && !!onReorder;
  // Only selecting and reordering need per-row keys.
  const trackKeys = useMemo(
    () => (isSelectionMode ? getTrackOccurrenceKeys(tracks) : NO_KEYS),
    [tracks, isSelectionMode]
  );

  const storeShowBadge = useMusicStore((state) => state.showSourceBadge);
  const autoMatchTrackKey = useMusicStore(
    (state) => state.autoMatchContext?.trackKey ?? null
  );

  // Row callbacks stay the same function for the life of the list, so memoized
  // rows are not re-rendered whenever a parent passes a new closure.
  const latest = useRef({ tracks, trackKeys, isSelectionMode, onPlay });
  useEffect(() => {
    latest.current = { tracks, trackKeys, isSelectionMode, onPlay };
  });

  const handleActivate = useCallback((index: number) => {
    const { tracks, trackKeys, isSelectionMode, onPlay } = latest.current;
    if (!isSelectionMode) {
      const track = tracks[index];
      if (track) onPlay(track);
      return;
    }
    const key = trackKeys[index];
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  const handleOpenMenu = useCallback((index: number) => {
    const track = latest.current.tracks[index];
    if (!track) return;
    setMenuTrack(track);
    setIsMenuOpen(true);
  }, []);

  const startSelection = useCallback(() => {
    setIsSelectionMode(true);
    onSelectionModeChange?.(true);
  }, [onSelectionModeChange]);

  const toggleSelectAll = useCallback(() => {
    setSelectedKeys(
      selectedKeys.size === tracks.length ? new Set() : new Set(trackKeys)
    );
  }, [selectedKeys.size, trackKeys, tracks.length]);

  // 外部预选：去重等功能触发时，合并 ID 并进入选择模式
  useEffect(() => {
    if (!preselectedKeys || preselectedKeys.size === 0) return;
    setIsSelectionMode(true);
    setSelectedKeys((prev) => {
      if (prev.size === 0) return preselectedKeys;
      const merged = new Set(prev);
      preselectedKeys.forEach((key) => merged.add(key));
      return merged;
    });
  }, [preselectedKeys]);

  const resetSelection = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedKeys(new Set());
    onSelectionModeChange?.(false);
  }, [onSelectionModeChange]);

  const getSelectedTracks = useCallback(
    () => tracks.filter((_track, index) => selectedKeys.has(trackKeys[index])),
    [tracks, selectedKeys, trackKeys]
  );

  const handleBatchFavorites = () => {
    const selected = getSelectedTracks();
    if (!selected.length) return;
    useMusicStore.getState().addBatchToFavorites(selected);
    toast.success(`已喜欢 ${selected.length} 首`);
    resetSelection();
  };

  /** 批量添加到下一首（单次 setState，无迭代） */
  const handleBatchNextPlay = () => {
    const selected = getSelectedTracks();
    if (!selected.length) return;
    useMusicStore.getState().addBatchToNextPlay(selected);
    toast.success(`已添加 ${selected.length} 首`);
    resetSelection();
  };

  const handleBatchRemove = async () => {
    if (!onRemove && !onBatchRemove) return;
    const count = selectedKeys.size;
    if (!confirm(`确定${removeLabel}选中的 ${count} 首歌曲吗？`)) return;

    const selected = getSelectedTracks();
    if (onBatchRemove) {
      onBatchRemove(selected);
      toast.success(`已${removeLabel} ${count} 首`);
      resetSelection();
      return;
    }

    const toastId = toast.loading(`${removeLabel}中 0/${count}`);
    await processBatchCPU(
      selected,
      (t) => onRemove!(t, true),
      (c, t) => toast.loading(`${removeLabel}中 ${c}/${t}`, { id: toastId })
    );
    toast.success(`已${removeLabel} ${count} 首`, { id: toastId });
    resetSelection();
  };

  const handleBatchDownload = async () => {
    const selected = getSelectedTracks();
    if (!selected.length) return;
    resetSelection();
    await downloadMusicTrackBatch(
      selected,
      parseInt(useMusicStore.getState().quality)
    );
  };

  const hasFooter = !!onLoadMore && (!!hasMore || !!loading);
  const virtualizer = useVirtualizer({
    count: tracks.length + (hasFooter ? 1 : 0),
    getScrollElement: () => scrollContainerRef?.current ?? internalRef.current,
    estimateSize: (index) =>
      index < tracks.length ? TRACK_ROW_HEIGHT : FOOTER_HEIGHT,
    initialOffset: initialScrollTop,
    overscan: 6,
    // Let React batch scroll updates instead of rendering inside the event.
    useFlushSync: false,
  });

  if (tracks.length === 0 && !loading) {
    return (
      <div className="flex flex-col h-full items-center justify-center text-muted-foreground/60">
        <Search className="h-8 w-8 mb-3 opacity-20" />
        <p className="text-sm">{emptyMessage}</p>
      </div>
    );
  }

  const renderHeader = () => (
    <div className="sticky top-0 z-20 bg-background">
      {!isSelectionMode ? (
        <div
          className={cn(
            "flex items-center justify-between gap-3 pl-5 pr-2 text-muted-foreground",
            headerLead ? "h-16" : "h-11"
          )}
        >
          <div className="min-w-0 flex-1">{headerLead}</div>
          <div className="flex shrink-0 items-center">
            {headerActions ? (
              headerActions(startSelection)
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11"
                aria-label="多选"
                onClick={startSelection}
              >
                <ListChecks className="h-5 w-5" />
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-[auto_1fr_auto] items-center gap-4 pl-5 pr-2 text-sm text-muted-foreground",
            headerLead ? "h-16" : "h-11"
          )}
        >
          {/* 第一列：全选复选框 */}
          <div className="flex justify-center">
            <Checkbox
              checked={
                selectedKeys.size > 0 && selectedKeys.size === tracks.length
              }
              onCheckedChange={toggleSelectAll}
            />
          </div>

          {/* 第二列：已选统计和基础操作 */}
          <div className="flex items-center min-w-0 justify-between">
            <span className="text-foreground">已选 {selectedKeys.size} 首</span>
            <Button
              size="sm"
              variant="secondary"
              className="h-9 px-3 text-xs"
              onClick={handleBatchNextPlay}
              disabled={selectedKeys.size === 0}
            >
              <Plus className="w-3 h-3" /> 下一首
            </Button>
          </div>

          {/* 第三列：更多操作 + 确认/退出 */}
          <div className="flex items-center gap-1 justify-end">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-11 w-11"
                  disabled={selectedKeys.size === 0}
                  aria-label="更多批量操作"
                >
                  <MoreVertical className="h-5 w-5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent side="bottom" align="end" className="w-40 p-1">
                <button
                  type="button"
                  className="flex min-h-11 w-full items-center rounded-sm px-2 py-1.5 text-xs hover:bg-accent"
                  onClick={handleBatchFavorites}
                >
                  <Heart className="mr-2 h-3.5 w-3.5" /> 喜欢
                </button>
                <button
                  type="button"
                  className="flex min-h-11 w-full items-center rounded-sm px-2 py-1.5 text-xs hover:bg-accent"
                  onClick={handleBatchDownload}
                >
                  <Download className="mr-2 h-3.5 w-3.5" /> 下载
                </button>
                <button
                  type="button"
                  className="flex min-h-11 w-full items-center rounded-sm px-2 py-1.5 text-xs hover:bg-accent"
                  onClick={() => setIsAddToPlaylistOpen(true)}
                >
                  <ListPlus className="mr-2 h-3.5 w-3.5" /> 添加到歌单
                </button>
                {(onRemove || onBatchRemove) && (
                  <>
                    <div className="border-t my-1" />
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center rounded-sm px-2 py-1.5 text-xs text-destructive hover:bg-accent"
                      onClick={handleBatchRemove}
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" /> {removeLabel}
                    </button>
                  </>
                )}
              </PopoverContent>
            </Popover>

            {/* 退出选择模式按钮 */}
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11"
              onClick={resetSelection}
              aria-label="退出批量选择"
            >
              <Check className="h-5 w-5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  const renderRow = (
    index: number,
    dragHandleProps?: HTMLAttributes<HTMLDivElement>
  ) => {
    const track = tracks[index];
    if (!track) return null;
    const trackKey = getTrackIdentityKey(track);
    const isCurrent = trackKey === currentTrackKey;
    return (
      <MusicTrackItem
        track={track}
        index={index}
        isCurrent={isCurrent}
        isPlaying={isCurrent && isPlaying}
        showCheckbox={isSelectionMode}
        isSelected={isSelectionMode && selectedKeys.has(trackKeys[index])}
        showSourceBadge={
          storeShowBadge || showSourceBadge || autoMatchTrackKey === trackKey
        }
        onActivate={handleActivate}
        onOpenMenu={handleOpenMenu}
        dragHandleProps={dragHandleProps}
      />
    );
  };

  const renderRows = (render: (index: number) => ReactNode) => (
    <div
      className="relative w-full"
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map((item) => (
        <div
          key={item.key}
          data-index={item.index}
          className="absolute left-0 top-0 w-full"
          style={{ transform: `translateY(${item.start}px)` }}
        >
          {item.index < tracks.length ? (
            render(item.index)
          ) : (
            <Button
              variant="ghost"
              className="h-11 w-full text-sm text-muted-foreground"
              onClick={onLoadMore}
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "加载更多"
              )}
            </Button>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col w-full" ref={internalRef}>
      {renderHeader()}
      {enableDnd ? (
        <Suspense fallback={renderRows(renderRow)}>
          <SortableTrackRows
            tracks={tracks}
            trackKeys={trackKeys}
            onReorder={onReorder}
            renderRow={renderRow}
          >
            {renderRows}
          </SortableTrackRows>
        </Suspense>
      ) : (
        renderRows(renderRow)
      )}

      {menuTrack && (
        <TrackMenu
          track={menuTrack}
          open={isMenuOpen}
          onOpenChange={setIsMenuOpen}
          onRemove={onRemove && showItemRemove ? onRemove : undefined}
          removeLabel={removeLabel}
          confirmRemove={confirmRemove}
        />
      )}
      {isSelectionMode && (
        <AddToPlaylistDrawer
          open={isAddToPlaylistOpen}
          onOpenChange={setIsAddToPlaylistOpen}
          tracks={getSelectedTracks()}
          onDone={resetSelection}
        />
      )}
    </div>
  );
}
