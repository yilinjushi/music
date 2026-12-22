import { useState } from "react";
import toast from "react-hot-toast";
import { downloadMusicTrack } from "@/lib/utils/download";
import { isSameTrackIdentity } from "@/lib/utils/track-identity";
import { toastUtils } from "@/lib/utils/toast";
import { useMusicStore } from "@/store/music-store";
import type { MusicTrack } from "@/types/music";
import { AddToPlaylistDrawer } from "./AddToPlaylistDrawer";
import { MusicTrackMobileMenu } from "./MusicTrackMobileMenu";

interface TrackMenuProps {
  track: MusicTrack;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemove?: (track: MusicTrack) => void;
  removeLabel?: string;
  confirmRemove?: boolean;
}

/** The "⋮" menu of a song: one instance serves a whole list. */
export function TrackMenu({
  track,
  open,
  onOpenChange,
  onRemove,
  removeLabel,
  confirmRemove,
}: TrackMenuProps) {
  const isFavorite = useMusicStore((state) =>
    state.favorites.some(
      (item) => !item.is_deleted && isSameTrackIdentity(item, track)
    )
  );
  const [isAddToPlaylistOpen, setIsAddToPlaylistOpen] = useState(false);

  return (
    <>
      <MusicTrackMobileMenu
        track={track}
        open={open}
        onOpenChange={onOpenChange}
        hideTrigger
        onAddToNextPlay={() => {
          useMusicStore.getState().addToNextPlay(track);
          toast.success("已添加到下一首播放");
        }}
        onAddToPlaylist={() => setIsAddToPlaylistOpen(true)}
        onDownload={() => {
          void downloadMusicTrack(
            track,
            parseInt(useMusicStore.getState().quality)
          );
        }}
        onToggleLike={() => {
          const { addToFavorites, removeFromFavorites } =
            useMusicStore.getState();
          if (isFavorite) {
            removeFromFavorites(track);
            toast.success("已取消喜欢");
            return;
          }
          const error = addToFavorites(track);
          if (error) toastUtils.info(error);
          else toast.success("已喜欢");
        }}
        isFavorite={isFavorite}
        onRemove={onRemove ? () => onRemove(track) : undefined}
        removeLabel={removeLabel}
        confirmRemove={confirmRemove}
      />
      <AddToPlaylistDrawer
        open={isAddToPlaylistOpen}
        onOpenChange={setIsAddToPlaylistOpen}
        track={track}
      />
    </>
  );
}
