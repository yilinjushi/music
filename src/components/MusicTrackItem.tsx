import { memo } from "react";
import { cn } from "@/lib/utils";
import {
  MusicTrack,
  MergedMusicTrack,
  sourceBadgeStyles,
  sourceLabels,
} from "@/types/music";
import { MusicTrackVariants } from "./MusicTrackVariants";
import { Checkbox } from "./ui/checkbox";
import { Badge } from "./ui/badge";
import { DollarSign, Gem, GripVertical, MoreVertical } from "lucide-react";

const PRIVILEGE_BADGES = {
  1: {
    label: "VIP",
    icon: Gem,
    className: "text-amber-500 bg-amber-500/10 border-amber-500/20",
  },
  4: {
    label: "付费",
    icon: DollarSign,
    className: "text-rose-500 bg-rose-500/10 border-rose-500/20",
  },
} as const;

function getPrivilegeBadge(track: MusicTrack) {
  // 网易云：沿用原有逻辑（需要 pl 判断可播放性）
  if (track.source === "netease" || track.source === "_netease") {
    const p = track.privilege;
    if (!p || p.pl > 0) return null; // 可完整播放则不显示任何标记
    if (p.fee === 1) return PRIVILEGE_BADGES[1];
    if (p.fee === 4) return PRIVILEGE_BADGES[4];
    return null;
  }

  // QQ / 咪咕：直接读 fee
  if (track.source === "qq" || track.source === "migu") {
    if (track.fee === 1) return PRIVILEGE_BADGES[1];
    if (track.fee === 4) return PRIVILEGE_BADGES[4];
  }

  return null;
}

/** Every row has this height, so the list never has to measure rows. */
export const TRACK_ROW_HEIGHT = 72;

interface MusicTrackItemProps {
  track: MusicTrack | MergedMusicTrack;
  index: number;
  isCurrent?: boolean;
  isPlaying?: boolean;
  isSelected?: boolean;
  showCheckbox?: boolean;
  showSourceBadge?: boolean;
  /** Tap on the row: play it, or toggle it while selecting. */
  onActivate: (index: number) => void;
  onOpenMenu: (index: number) => void;
  className?: string;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
}

/**
 * One row. Memoized and free of store subscriptions: scrolling and track
 * changes re-render only the rows that really look different. The song menu is
 * shared by the whole list (see TrackMenu).
 */
export const MusicTrackItem = memo(function MusicTrackItem({
  track,
  index,
  isCurrent,
  isPlaying,
  isSelected,
  showCheckbox,
  showSourceBadge,
  onActivate,
  onOpenMenu,
  className,
  dragHandleProps,
}: MusicTrackItemProps) {
  const variants = (track as MergedMusicTrack).variants;
  const badge = getPrivilegeBadge(track);

  return (
    <div
      style={{ height: TRACK_ROW_HEIGHT }}
      className={cn(
        "flex items-center pl-5 pr-2",
        isSelected && showCheckbox && "bg-primary/10",
        className
      )}
    >
      <div
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-4 active:opacity-60"
        onClick={() => onActivate(index)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onActivate(index);
          }
        }}
        role="button"
        tabIndex={0}
        aria-current={isCurrent ? "true" : undefined}
        aria-label={
          showCheckbox
            ? `${isSelected ? "取消选择" : "选择"}：${track.name}`
            : `播放：${track.name}`
        }
      >
        {showCheckbox && (
          <Checkbox
            checked={isSelected}
            tabIndex={-1}
            className="pointer-events-none shrink-0"
          />
        )}
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              "flex items-center gap-1.5 text-[17px] font-medium leading-6",
              isCurrent && "text-primary"
            )}
          >
            {isCurrent && isPlaying && (
              <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
            )}
            <span className="truncate">{track.name}</span>

            {showSourceBadge && (
              <Badge
                variant="outline"
                className={cn(
                  "h-3.5 shrink-0 px-1 py-0 text-[9px] font-normal leading-none",
                  sourceBadgeStyles[track.source] || sourceBadgeStyles.default
                )}
              >
                {sourceLabels[track.source] || track.source}
              </Badge>
            )}

            {badge && (
              <Badge
                variant="secondary"
                className={cn(
                  "flex h-3.5 items-center gap-0.5 border px-1 text-[9px] font-bold leading-none",
                  badge.className
                )}
              >
                <badge.icon className="h-2.5 w-2.5" />
                {badge.label}
              </Badge>
            )}

            {!!variants?.length && <MusicTrackVariants variants={variants} />}
          </div>
          <div className="truncate text-[13px] leading-5 text-muted-foreground">
            {track.artist.join(" / ")}
            {track.album && ` • ${track.album}`}
          </div>
        </div>
      </div>

      {dragHandleProps && (
        <div
          {...dragHandleProps}
          className="flex h-11 w-11 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-5 w-5" />
        </div>
      )}
      {!showCheckbox && (
        <button
          type="button"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-muted"
          onClick={() => onOpenMenu(index)}
          aria-label={`更多歌曲操作：${track.name}`}
        >
          <MoreVertical className="h-5 w-5" />
        </button>
      )}
    </div>
  );
});
