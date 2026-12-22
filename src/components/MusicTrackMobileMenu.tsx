import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import {
  Download,
  Heart,
  ListPlus,
  MoreVertical,
  Trash2,
  CornerDownRight,
  User,
  Disc,
  MessageSquareQuote,
  Link2,
  Check,
} from "lucide-react";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { MusicCover } from "./MusicCover";
import { useMusicCover } from "@/hooks/useMusicCover";
import {
  MusicTrack,
  SearchIntent,
  sourceLabels,
  searchOptions,
} from "@/types/music";
import { useNavigate, useLocation } from "react-router-dom";
import { useMusicStore } from "@/store/music-store";
import { MusicProviderFactory } from "@/lib/music-provider";
import { useManualLocalOnly } from "@/lib/network-policy";
import { logger } from "@/lib/logger";
import { MusicCommentsDrawer } from "./MusicCommentsDrawer";
import { handleAutoMatch } from "@/lib/audio-match";
import { getAllVisibleSourcesForSwitch } from "@/hooks/use-aggregated-sources";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  buildBilibiliSeriesAlbumId,
  buildBilibiliMultiPAlbumId,
  parseBilibiliTrackId,
} from "@shared/utils/music/bilibili";
import { isSameTrackIdentity } from "@/lib/utils/track-identity";

interface MusicTrackMobileMenuProps {
  track: MusicTrack;
  playlistId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddToNextPlay?: () => void;
  onAddToPlaylist: () => void;
  onDownload?: () => void;
  onToggleLike?: () => void;
  isFavorite?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  confirmRemove?: boolean;
  customActions?: ReactNode;
  triggerClassName?: string;
  onNavigate?: () => void;
  /** The menu is opened from elsewhere (a list shares one menu). */
  hideTrigger?: boolean;
}

const ActionButton = ({
  onClick,
  icon: Icon,
  children,
  className,
}: {
  onClick?: () => void;
  icon: React.ElementType;
  children: ReactNode;
  className?: string;
}) => (
  <Button
    variant="ghost"
    className={cn("h-12 w-full shrink-0 justify-start", className)}
    onClick={onClick}
  >
    <Icon className="mr-2 h-4 w-4 shrink-0" />
    <span className="truncate">{children}</span>
  </Button>
);

export function MusicTrackMobileMenu({
  track,
  open,
  onOpenChange,
  onAddToNextPlay,
  onAddToPlaylist,
  onDownload,
  onToggleLike,
  isFavorite,
  onRemove,
  removeLabel = "删除",
  confirmRemove = true,
  customActions,
  triggerClassName,
  onNavigate,
  hideTrigger,
}: MusicTrackMobileMenuProps) {
  const coverUrl = useMusicCover(track, open);
  // Offline mode: hide the actions that need the network.
  const localOnly = useManualLocalOnly();
  const navigate = useNavigate();
  const location = useLocation();
  const [showArtistSelection, setShowArtistSelection] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showSourceSwitch, setShowSourceSwitch] = useState(false);
  const sourceSwitchControllerRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      sourceSwitchControllerRef.current?.abort();
      sourceSwitchControllerRef.current = null;
    },
    [track.id, track.source, track.url_id, location.pathname]
  );

  // Zustand Store
  const setSearchQuery = useMusicStore((s) => s.setSearchQuery);
  const setSearchResults = useMusicStore((s) => s.setSearchResults);
  const setSearchIntent = useMusicStore((s) => s.setSearchIntent);
  const setSearchSource = useMusicStore((s) => s.setSearchSource);

  const provider = MusicProviderFactory.getProvider(track.source);

  // 音源切换可用性：仅收藏页、歌单页、或当前正在播放的歌曲允许切换
  const canSwitchSource = useMemo(() => {
    if (track.source === "local" || track.source === "url") return false;
    const { queue, currentIndex } = useMusicStore.getState();
    const activeTrack = queue[currentIndex];
    if (isSameTrackIdentity(activeTrack, track)) {
      return true;
    }
    const path = location.pathname;
    if (path === "/favorites") return true;
    if (path.startsWith("/playlist/")) return true;
    return false;
  }, [track, location.pathname]);

  const handleSearch = async (
    keyword: string,
    type: SearchIntent["type"] = "",
    artist?: string,
    id?: string
  ) => {
    // 如果支持详情查询，但没有 ID，尝试获取详情
    if (
      (provider.getArtistDetail || provider.getAlbumDetail) &&
      (!id || id === "0") &&
      provider.getSongDetail
    ) {
      try {
        const detail = await provider.getSongDetail(track.id);
        if (detail) {
          if (type === "artist" && detail.ar?.[0]?.id) {
            id = String(detail.ar[0].id);
          } else if (type === "album" && detail.al?.id) {
            id = String(detail.al.id);
          }

          // B站音源：从详情中提取合集/分P 信息
          if (type === "album" && track.source === "bilibili") {
            // 优先使用已有的 album_id
            if (track.album_id?.startsWith("bilibili_")) {
              id = track.album_id;
            } else if (detail.ugc_season?.id) {
              // 从 ugc_season 构建专辑 ID
              const ownerMid = detail.owner?.mid;
              id = buildBilibiliSeriesAlbumId(detail.ugc_season.id, ownerMid);
            } else if (detail.pages && detail.pages.length > 1) {
              // 多分P 视频，构建分P 专辑 ID
              const parsed = parseBilibiliTrackId(track.id);
              if (parsed?.bvid) {
                id = buildBilibiliMultiPAlbumId(parsed.bvid);
              }
            }
          }
        }
      } catch (e) {
        logger.error("MusicTrackMobileMenu", "Failed to get song detail", e);
      }
    }

    if (
      (provider.getArtistDetail || provider.getAlbumDetail) &&
      id &&
      id !== "0"
    ) {
      if (type === "artist" && provider.getArtistDetail) {
        navigate(`/netease-artist/${id}`);
        onOpenChange(false);
        setShowArtistSelection(false);
        onNavigate?.();
        return;
      }
      if (type === "album" && provider.getAlbumDetail) {
        const targetPath =
          track.source === "bilibili" &&
          (id?.startsWith("bilibili_S_") ||
            id?.startsWith("bilibili_O_") ||
            id?.startsWith("bilibili_V_"))
            ? `/bilibili-collection/${id}`
            : `/netease-album/${id}`;
        navigate(targetPath);
        onOpenChange(false);
        onNavigate?.();
        return;
      }
    }
    let searchKeyword = keyword;
    if (type === "album" && artist) {
      searchKeyword = `${artist} ${keyword}`;
    }

    setSearchQuery(searchKeyword);
    if (type) {
      setSearchIntent({
        type: type as SearchIntent["type"],
        artist,
        id,
        name: keyword,
      });
    } else {
      setSearchIntent(null);
    }
    if (track.source && track.source !== "local") {
      setSearchSource(provider.searchArtist ? track.source : "all");
    }
    setSearchResults([]);
    navigate("/search");
    onOpenChange(false);
    setShowArtistSelection(false);
    onNavigate?.();
  };

  return (
    <div>
      <Drawer open={open} onOpenChange={onOpenChange}>
        {!hideTrigger && (
          <DrawerTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className={cn("h-8 w-8", triggerClassName)}
              onClick={(e) => e.stopPropagation()}
              title="更多"
              aria-label={`更多歌曲操作：${track.name}`}
            >
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DrawerTrigger>
        )}
        <DrawerContent onClick={(e) => e.stopPropagation()}>
          <DrawerTitle className="sr-only">歌曲菜单</DrawerTitle>
          <div className="flex shrink-0 items-center gap-4 px-6 py-4">
            <MusicCover
              src={coverUrl}
              alt={track.name}
              className="h-16 w-16 rounded-lg shadow-md"
              iconClassName="h-8 w-8"
            />
            <div className="min-w-0">
              <div className="font-bold line-clamp-2 text-lg">{track.name}</div>
              <div className="text-sm text-muted-foreground truncate">
                {track.artist.join(" / ")}
                {track.album && ` • ${track.album}`}
              </div>
            </div>
          </div>
          <div className="flex min-h-0 flex-col overflow-y-auto px-4 pb-2">
            {onToggleLike && (
              <ActionButton
                icon={Heart}
                onClick={() => {
                  onToggleLike();
                  onOpenChange(false);
                }}
                className={
                  isFavorite ? "text-primary [&>svg]:fill-primary" : ""
                }
              >
                {isFavorite ? "取消喜欢" : "喜欢"}
              </ActionButton>
            )}
            {onDownload && !localOnly && (
              <ActionButton
                icon={Download}
                onClick={() => {
                  onDownload();
                  onOpenChange(false);
                }}
              >
                下载
              </ActionButton>
            )}
            {onAddToPlaylist && (
              <ActionButton
                icon={ListPlus}
                onClick={() => {
                  onAddToPlaylist();
                  onOpenChange(false);
                }}
              >
                添加到歌单
              </ActionButton>
            )}
            {onAddToNextPlay && (
              <ActionButton
                icon={CornerDownRight}
                onClick={() => {
                  onAddToNextPlay();
                  onOpenChange(false);
                }}
              >
                下一首播放
              </ActionButton>
            )}

            {/* 如果支持评论，显示评论入口 */}
            {provider.getComments && !localOnly && (
              <ActionButton
                icon={MessageSquareQuote}
                onClick={() => {
                  onOpenChange(false);
                  setShowComments(true);
                }}
              >
                评论
              </ActionButton>
            )}

            {/* 直接 URL 没有可查询的平台详情。 */}
            {!localOnly &&
              track.source !== "url" &&
              track.artist?.length > 0 && (
                <ActionButton
                  icon={User}
                  onClick={() => {
                    if (track.artist.length > 1) {
                      setShowArtistSelection(true);
                    } else {
                      handleSearch(
                        track.artist[0],
                        "artist",
                        undefined,
                        track.artist_ids?.[0]
                      );
                    }
                  }}
                >
                  歌手：{track.artist.join(" / ")}
                </ActionButton>
              )}

            {!localOnly && track.source !== "url" && track.album && (
              <ActionButton
                icon={Disc}
                onClick={() => {
                  handleSearch(
                    track.album!,
                    "album",
                    track.artist[0],
                    track.album_id
                  );
                }}
              >
                专辑：{track.album}
              </ActionButton>
            )}

            {/* 本地/直接 URL 或不在用户列表中的歌曲不可切换来源。 */}
            {canSwitchSource && !localOnly && (
              <ActionButton
                icon={Link2}
                onClick={() => setShowSourceSwitch(true)}
              >
                音源：{sourceLabels[track.source] || track.source}
              </ActionButton>
            )}

            {onRemove && (
              <ActionButton
                icon={Trash2}
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  onOpenChange(false);
                  if (
                    !confirmRemove ||
                    window.confirm(`确定${removeLabel}《${track.name}》吗？`)
                  ) {
                    onRemove();
                  }
                }}
              >
                {removeLabel}
              </ActionButton>
            )}

            {customActions && (
              <div className="flex flex-col gap-2">{customActions}</div>
            )}
          </div>
        </DrawerContent>
      </Drawer>

      <Dialog open={showArtistSelection} onOpenChange={setShowArtistSelection}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>选择歌手</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {track.artist.map((artist, index) => (
              <Button
                key={artist}
                variant="ghost"
                className="justify-start w-full"
                onClick={() =>
                  handleSearch(
                    artist,
                    "artist",
                    undefined,
                    track.artist_ids?.[index]
                  )
                }
              >
                <User className="mr-2 h-4 w-4" />
                {artist}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showSourceSwitch} onOpenChange={setShowSourceSwitch}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>切换音源</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {getAllVisibleSourcesForSwitch().map((source) => {
              const isCurrent = source === track.source;
              return (
                <Button
                  key={source}
                  variant="ghost"
                  className={cn(
                    "justify-start w-full",
                    isCurrent && "text-primary"
                  )}
                  disabled={isCurrent}
                  onClick={async () => {
                    setShowSourceSwitch(false);
                    onOpenChange(false);
                    sourceSwitchControllerRef.current?.abort();
                    const controller = new AbortController();
                    sourceSwitchControllerRef.current = controller;
                    try {
                      await handleAutoMatch(
                        track,
                        source,
                        location.pathname,
                        controller.signal
                      );
                    } finally {
                      if (sourceSwitchControllerRef.current === controller) {
                        sourceSwitchControllerRef.current = null;
                      }
                    }
                  }}
                >
                  {isCurrent ? (
                    <Check className="mr-2 h-4 w-4" />
                  ) : (
                    <Link2 className="mr-2 h-4 w-4" />
                  )}
                  {searchOptions[source] || sourceLabels[source] || source}
                </Button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      <MusicCommentsDrawer
        track={track}
        open={showComments}
        onOpenChange={setShowComments}
      />
    </div>
  );
}
