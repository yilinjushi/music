import { logger } from "@/lib/logger";
import {
  getStoredCoverUrl,
  peekStoredCoverUrl,
  phoneSizedCoverUrl,
  storeCover,
} from "@/lib/cover-cache";
import { canUseNetwork } from "@/lib/network-policy";
import { forceHttps } from "@shared/utils/url";
import type { MusicTrack } from "@/types/music";
import { useState, useEffect } from "react";

/** The song's own image link, when `pic_id` already is one. */
function directCoverUrl(track: MusicTrack): string | null {
  return track.pic_id.startsWith("http") && track.source !== "bilibili"
    ? forceHttps(track.pic_id)
    : null;
}

/** What can be shown without waiting, so a track change does not flicker. */
function coverAtOnce(track: MusicTrack): string | null {
  const link = directCoverUrl(track);
  if (!link) return null;
  return canUseNetwork() ? phoneSizedCoverUrl(link) : peekStoredCoverUrl(link);
}

async function loadCover(track: MusicTrack): Promise<string | null> {
  const link = directCoverUrl(track);
  // Offline mode: never ask the network for a cover. Only a direct image link
  // can be looked up on the phone without a request.
  if (!canUseNetwork()) return link ? getStoredCoverUrl(link) : null;
  if (link) {
    // Keep a copy on the phone for later playback without network, but avoid
    // background network/disk writes while the screen is off.
    if (document.visibilityState !== "hidden") void storeCover(link);
    return phoneSizedCoverUrl(link);
  }
  const { musicApi } = await import("@/lib/music-api");
  return musicApi.getPic(track.pic_id, track.source);
}

export function useMusicCover(
  track: MusicTrack | null | undefined,
  enabled: boolean = true
) {
  const [loaded, setLoaded] = useState<{
    url: string | null;
    picId: string;
    source: string;
  } | null>(null);

  useEffect(() => {
    if (!track?.pic_id || !enabled) return;

    let active = true;
    const { pic_id: picId, source } = track;
    loadCover(track)
      .catch((error) => {
        logger.error("MusicCover", "Failed to fetch cover", error);
        return null;
      })
      .then((url) => {
        if (!active) return;
        setLoaded((previous) =>
          previous?.url === url &&
          previous.picId === picId &&
          previous.source === source
            ? previous
            : { url, picId, source }
        );
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.pic_id, track?.source, enabled]);

  if (!enabled || !track?.pic_id) return null;
  if (loaded?.picId === track.pic_id && loaded.source === track.source) {
    return loaded.url;
  }
  return coverAtOnce(track);
}
