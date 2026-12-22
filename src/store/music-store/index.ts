import { create } from "zustand";
import {
  persist,
  type PersistStorage,
  type StateStorage,
} from "zustand/middleware";
import { storeKey } from "../store-keys";
import {
  createSanitizingStateStorage,
  idbStorage,
  readPersistEnvelope,
} from "@/lib/storage-adapter";
import {
  containsSensitiveData,
  sanitizePlaylistForPersistence,
  sanitizeTrackList,
} from "@/lib/utils/sensitive-data";
import {
  DEFAULT_SOURCE_CONFIGS,
  type MusicSource,
  type SourceConfig,
} from "@/types/music";

import { createFavoritesSlice } from "./favorites-slice";
import { createPlaylistSlice } from "./playlist-slice";
import { createPlaybackSlice } from "./playback-slice";
import { createSearchSlice } from "./search-slice";
import { createUiSlice } from "./ui-slice";
import { createDownloadSettingsSlice } from "./download-settings-slice";
import { createSleepTimerSlice } from "./sleep-timer-slice";

import type { MusicState } from "./types";

export type { MusicState } from "./types";
export type { FullScreenBackgroundMode } from "./ui-slice";

const QUALITY_VALUES = new Set(["128", "192", "320", "999"]);
const LAST_MINE_TABS = new Set([
  "recommend",
  "created",
  "subscribed",
  "albums",
]);
const BACKGROUND_MODES = new Set(["theme", "cover", "texture"]);
const CONFIGURABLE_SOURCES = new Set<MusicSource>(
  DEFAULT_SOURCE_CONFIGS.map((config) => config.source)
);
const SEARCH_SOURCES = new Set<MusicSource>([
  "all",
  ...DEFAULT_SOURCE_CONFIGS.map((config) => config.source),
]);

function isFiniteInRange(
  value: unknown,
  minimum: number,
  maximum: number
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function isSafeText(value: unknown, maximumLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= maximumLength &&
    !containsSensitiveData(value)
  );
}

function sanitizeSourceConfigs(value: unknown): SourceConfig[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length > DEFAULT_SOURCE_CONFIGS.length * 2
  ) {
    return undefined;
  }

  const seen = new Set<MusicSource>();
  const configs: SourceConfig[] = [];
  for (const candidate of value) {
    if (
      typeof candidate !== "object" ||
      candidate === null ||
      Array.isArray(candidate) ||
      containsSensitiveData(candidate)
    ) {
      continue;
    }
    const record = candidate as Record<string, unknown>;
    const source = record.source;
    if (
      typeof source !== "string" ||
      !CONFIGURABLE_SOURCES.has(source as MusicSource) ||
      seen.has(source as MusicSource) ||
      typeof record.enabled !== "boolean" ||
      typeof record.visible !== "boolean"
    ) {
      continue;
    }
    seen.add(source as MusicSource);
    configs.push({
      source: source as MusicSource,
      enabled: record.enabled,
      visible: record.visible,
    });
  }
  return configs;
}

/** Explicit allowlist for every non-track value permitted in IndexedDB. */
export function sanitizePersistedMusicSettings(
  persistedState: unknown
): Partial<MusicState> {
  if (typeof persistedState !== "object" || persistedState === null) return {};
  const value = persistedState as Record<string, unknown>;
  const safe: Record<string, unknown> = {};

  if (
    Number.isInteger(value.currentIndex) &&
    isFiniteInRange(value.currentIndex, 0, 1_000_000)
  ) {
    safe.currentIndex = value.currentIndex;
  }
  if (isFiniteInRange(value.volume, 0, 1)) safe.volume = value.volume;
  // The in-song position is intentionally not persisted: the app resumes
  // from the start of the last track, so playback never needs to save.
  if (isFiniteInRange(value.duration, 0, Number.MAX_SAFE_INTEGER)) {
    safe.duration = value.duration;
  }
  if (isSafeText(value.quality, 3) && QUALITY_VALUES.has(value.quality)) {
    safe.quality = value.quality;
  }
  if (
    typeof value.searchSource === "string" &&
    SEARCH_SOURCES.has(value.searchSource as MusicSource)
  ) {
    safe.searchSource = value.searchSource;
  }

  const sourceConfigs = sanitizeSourceConfigs(value.sourceConfigs);
  if (sourceConfigs) safe.sourceConfigs = sourceConfigs;

  if (isSafeText(value.lastPlaylistCategory, 256)) {
    safe.lastPlaylistCategory = value.lastPlaylistCategory;
  }
  if (
    typeof value.lastMineTab === "string" &&
    LAST_MINE_TABS.has(value.lastMineTab)
  ) {
    safe.lastMineTab = value.lastMineTab;
  }
  if (isSafeText(value.lastFeaturedTab, 256)) {
    safe.lastFeaturedTab = value.lastFeaturedTab;
  }
  if (isSafeText(value.bilibiliAutoMatchSuffix, 256)) {
    safe.bilibiliAutoMatchSuffix = value.bilibiliAutoMatchSuffix;
  }
  if (
    typeof value.fullScreenBackgroundMode === "string" &&
    BACKGROUND_MODES.has(value.fullScreenBackgroundMode)
  ) {
    safe.fullScreenBackgroundMode = value.fullScreenBackgroundMode;
  }
  if (
    isSafeText(value.downloadQuality, 3) &&
    QUALITY_VALUES.has(value.downloadQuality)
  ) {
    safe.downloadQuality = value.downloadQuality;
  }
  if (isSafeText(value.downloadDirectory, 4_096)) {
    safe.downloadDirectory = value.downloadDirectory;
  }
  if (isFiniteInRange(value.sleepTimerDuration, 1, 24 * 60)) {
    safe.sleepTimerDuration = value.sleepTimerDuration;
  }
  if (isFiniteInRange(value.playbackSpeed, 0.25, 4)) {
    safe.playbackSpeed = value.playbackSpeed;
  }

  const booleanKeys = [
    "isRepeat",
    "isShuffle",
    "enableAutoMatch",
    "autoMatchFavorites",
    "autoMatchPlaylists",
    "enableProxyFallback",
    "bilibiliKeepOriginalMeta",
    "showSourceBadge",
    "embedCover",
    "embedLyric",
  ] as const;
  for (const key of booleanKeys) {
    if (typeof value[key] === "boolean") safe[key] = value[key];
  }

  return safe as Partial<MusicState>;
}

/** Drop only contaminated/invalid collection members during the one-time migration. */
export function sanitizePersistedMusicState(
  persistedState: unknown
): Partial<MusicState> {
  if (typeof persistedState !== "object" || persistedState === null) return {};
  const persisted = persistedState as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {
    ...sanitizePersistedMusicSettings(persisted),
  };

  sanitized.favorites = sanitizeTrackList(persisted.favorites);
  sanitized.queue = sanitizeTrackList(persisted.queue);
  sanitized.playlists = Array.isArray(persisted.playlists)
    ? persisted.playlists.flatMap((value) => {
        const playlist = sanitizePlaylistForPersistence(value);
        return playlist ? [playlist] : [];
      })
    : [];

  return sanitized as Partial<MusicState>;
}

const PERSISTED_STATE_KEYS = [
  "currentIndex",
  "volume",
  "duration",
  "quality",
  "searchSource",
  "sourceConfigs",
  "lastPlaylistCategory",
  "lastMineTab",
  "lastFeaturedTab",
  "bilibiliAutoMatchSuffix",
  "fullScreenBackgroundMode",
  "downloadQuality",
  "downloadDirectory",
  "sleepTimerDuration",
  "playbackSpeed",
  "isRepeat",
  "isShuffle",
  "enableAutoMatch",
  "autoMatchFavorites",
  "autoMatchPlaylists",
  "enableProxyFallback",
  "bilibiliKeepOriginalMeta",
  "showSourceBadge",
  "embedCover",
  "embedLyric",
  "favorites",
  "queue",
  "playlists",
] as const;

/**
 * Memoize `partialize` so high-frequency transient updates (such as
 * `currentAudioTime` every second, `isLoading`, `isPlaying`, `coverUrl`) do
 * not re-scan every track in `queue`/`favorites`/`playlists` or produce a new
 * object that schedules unnecessary IndexedDB writes.
 */
function createMemoizedPartialize(): (
  state: MusicState
) => Partial<MusicState> {
  let prevValues: unknown[] | null = null;
  let prevResult: Partial<MusicState> | null = null;

  let prevFavoritesRef: unknown;
  let prevSanitizedFavorites: MusicState["favorites"] = [];
  let prevQueueRef: unknown;
  let prevSanitizedQueue: MusicState["queue"] = [];
  let prevPlaylistsRef: unknown;
  let prevSanitizedPlaylists: MusicState["playlists"] = [];

  return (state: MusicState): Partial<MusicState> => {
    if (prevValues && prevResult) {
      let unchanged = true;
      for (let i = 0; i < PERSISTED_STATE_KEYS.length; i += 1) {
        if (!Object.is(state[PERSISTED_STATE_KEYS[i]], prevValues[i])) {
          unchanged = false;
          break;
        }
      }
      if (unchanged) return prevResult;
    }

    const favorites =
      state.favorites === prevFavoritesRef
        ? prevSanitizedFavorites
        : ((prevFavoritesRef = state.favorites),
          (prevSanitizedFavorites = sanitizeTrackList(state.favorites)));
    const queue =
      state.queue === prevQueueRef
        ? prevSanitizedQueue
        : ((prevQueueRef = state.queue),
          (prevSanitizedQueue = sanitizeTrackList(state.queue)));
    const playlists =
      state.playlists === prevPlaylistsRef
        ? prevSanitizedPlaylists
        : ((prevPlaylistsRef = state.playlists),
          (prevSanitizedPlaylists = Array.isArray(state.playlists)
            ? state.playlists.flatMap((value) => {
                const playlist = sanitizePlaylistForPersistence(value);
                return playlist ? [playlist] : [];
              })
            : []));

    const nextResult: Partial<MusicState> = {
      ...sanitizePersistedMusicSettings(state),
      favorites,
      queue,
      playlists,
    };

    prevValues = PERSISTED_STATE_KEYS.map((key) => state[key]);
    prevResult = nextResult;
    return nextResult;
  };
}

export const MUSIC_STORE_VERSION = 2;

export function createMusicStateStorage(
  baseStorage: StateStorage
): StateStorage {
  return createSanitizingStateStorage(baseStorage, {
    version: MUSIC_STORE_VERSION,
    sanitize: sanitizePersistedMusicState,
  });
}

/**
 * Object storage for the music store. `partialize` hands over state that is
 * already sanitized, so a write serializes it once instead of parsing and
 * re-scanning every song after each track change. Reads stay untrusted: they
 * are sanitized, and a contaminated copy is rewritten.
 */
export function createMusicPersistStorage(
  baseStorage: StateStorage
): PersistStorage<Partial<MusicState>> {
  return {
    getItem: async (name) => {
      const raw = await baseStorage.getItem(name);
      if (raw === null) return null;
      const envelope = readPersistEnvelope(raw);
      if (!envelope) {
        await baseStorage.removeItem(name);
        return null;
      }
      const value = {
        state: sanitizePersistedMusicState(envelope.state),
        version: MUSIC_STORE_VERSION,
      };
      const clean = JSON.stringify(value);
      if (clean !== raw) await baseStorage.setItem(name, clean);
      return value;
    },
    setItem: (name, value) => baseStorage.setItem(name, JSON.stringify(value)),
    removeItem: (name) => baseStorage.removeItem(name),
  };
}

const PERSIST_WRITE_DELAY_MS = 5_000;

/**
 * Coalesce persisted writes. Playback updates the store every second; writing
 * (sanitize + serialize + IndexedDB) on each update keeps the phone busy and
 * warm. Only the latest value is written, at most once per delay, and identical
 * state references are skipped completely. Nothing is written while the page is
 * hidden; pending writes are flushed on hide (once), on return to the
 * foreground, and on unload.
 */
export function createThrottledPersistStorage<T>(
  inner: PersistStorage<T>,
  delayMs?: number
): PersistStorage<T>;
export function createThrottledPersistStorage<T>(
  inner: PersistStorage<T> | undefined,
  delayMs?: number
): PersistStorage<T> | undefined;
export function createThrottledPersistStorage<T>(
  inner: PersistStorage<T> | undefined,
  delayMs = PERSIST_WRITE_DELAY_MS
): PersistStorage<T> | undefined {
  if (!inner) return undefined;
  let pending: {
    name: string;
    value: Parameters<PersistStorage<T>["setItem"]>[1];
  } | null = null;
  let lastCommitted: {
    name: string;
    state: T;
    version: number | undefined;
  } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const isHidden = () =>
    typeof document !== "undefined" && document.visibilityState === "hidden";

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const next = pending;
    pending = null;
    if (next) {
      lastCommitted = {
        name: next.name,
        state: next.value.state,
        version: next.value.version,
      };
      return inner.setItem(next.name, next.value);
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", () => void flush());
    document.addEventListener("visibilitychange", () => void flush());
  }

  return {
    getItem: (name) => inner.getItem(name),
    setItem: (name, value) => {
      if (
        !pending &&
        lastCommitted &&
        lastCommitted.name === name &&
        Object.is(lastCommitted.state, value.state) &&
        lastCommitted.version === value.version
      ) {
        return;
      }
      if (
        pending &&
        pending.name === name &&
        Object.is(pending.value.state, value.state) &&
        pending.value.version === value.version
      ) {
        return;
      }
      pending = { name, value };
      // Never write in the background; the pending value is saved when the
      // page becomes visible again (or on pagehide).
      if (isHidden()) return;
      timer ??= setTimeout(() => void flush(), delayMs);
    },
    removeItem: (name) => {
      if (pending?.name === name) pending = null;
      if (lastCommitted?.name === name) lastCommitted = null;
      return inner.removeItem(name);
    },
  };
}

export const useMusicStore = create<MusicState>()(
  persist(
    (...a) => ({
      ...createFavoritesSlice(...a),
      ...createPlaylistSlice(...a),
      ...createPlaybackSlice(...a),
      ...createSearchSlice(...a),
      ...createUiSlice(...a),
      ...createDownloadSettingsSlice(...a),
      ...createSleepTimerSlice(...a),
    }),
    {
      name: storeKey.MusicStore,
      storage: createThrottledPersistStorage(
        createMusicPersistStorage(idbStorage)
      ),
      version: MUSIC_STORE_VERSION,
      migrate: (persistedState) => sanitizePersistedMusicState(persistedState),
      merge: (persisted, current) => {
        const state = {
          ...current,
          ...sanitizePersistedMusicState(persisted),
        };
        // 合并 sourceConfigs：过滤已移除的音源，追加新增音源
        const validSources = new Set(
          DEFAULT_SOURCE_CONFIGS.map((c) => c.source)
        );
        state.sourceConfigs = Array.isArray(state.sourceConfigs)
          ? state.sourceConfigs.filter(
              (c) =>
                typeof c === "object" &&
                c !== null &&
                validSources.has(c.source)
            )
          : [];
        const existingSources = new Set(
          state.sourceConfigs.map((c) => c.source)
        );
        const newConfigs = DEFAULT_SOURCE_CONFIGS.filter(
          (c) => !existingSources.has(c.source)
        );
        if (newConfigs.length > 0) {
          state.sourceConfigs = [...state.sourceConfigs, ...newConfigs];
        }
        return state;
      },
      partialize: createMemoizedPartialize(),
    }
  )
);
