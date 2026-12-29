import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MANDOPOP_TOP_TRACKS } from '../data/mandopopTop';
import type {
  CloudLibraryConfig,
  CloudLibraryStatus,
  LyricLine,
  RepeatMode,
  ServerConfig,
  ServerConnectionStatus,
  ServerPlaylist,
  Track,
  UserPlaylist,
} from '../types/music';
import {
  fetchCloudLibrary,
  fetchCloudLyrics,
  normalizeCloudBaseUrl,
  requiresBlobAudioFetch,
} from '../services/cloudLibrary';
import {
  enrichTrackFromITunes,
  getCachedITunes,
} from '../services/itunes';
import {
  fetchServerLibraryTracks,
  fetchServerLyrics,
  fetchServerPlaylists,
  getStreamUrl,
  reportServerScrobble,
  testAndAuthenticateServer,
} from '../services/musicServer';
import {
  clearAllOfflineAudio,
  deleteOfflineAudio,
  getOfflineAudio,
  importLocalAudioFiles,
  listOfflineAudioMeta,
  saveOfflineAudio,
} from '../services/offlineStore';
import { matchTopTracksWithServer, normalizeMatchKey } from '../utils/matcher';
import { parseLrc } from '../utils/lyrics';
import { parseListen1Backup } from '../utils/listen1Import';

const STORAGE_SERVER_KEY = 'mandotop_server_config_v1';
const STORAGE_CLOUD_KEY = 'mandotop_cloud_library_v1';
const STORAGE_CLOUD_CACHE_KEY = 'mandotop_cloud_tracks_cache_v1';
const STORAGE_CLOUD_DEFAULT_KEY = 'mandotop_cloud_default_url_v1';
const STORAGE_FAV_KEY = 'mandotop_favorites_v1';
const STORAGE_PLAYLISTS_KEY = 'mandotop_user_playlists_v1';
const STORAGE_IMPORTED_TRACKS_KEY = 'mandotop_imported_tracks_v1';
const STORAGE_FULL_ONLY_KEY = 'mandotop_full_only_v1';

// 1-frame silent WAV used only to unlock iOS Safari persistent <audio> inside a user gesture before async Blob fetch
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const BUILD_DEFAULT_CLOUD_URL =
  typeof import.meta !== 'undefined' &&
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CLOUD_LIBRARY_URL
    ? String(
        (import.meta as unknown as { env?: Record<string, string> }).env
          ?.VITE_CLOUD_LIBRARY_URL,
      ).trim()
    : '';

const DEFAULT_CLOUD_CONFIG: CloudLibraryConfig = {
  enabled: Boolean(BUILD_DEFAULT_CLOUD_URL),
  baseUrl: BUILD_DEFAULT_CLOUD_URL,
  accessToken: '',
};

const DEFAULT_SERVER_CONFIG: ServerConfig = {
  enabled: false,
  type: 'subsonic',
  url: '',
  username: '',
  password: '',
  apiKey: '',
  userId: '',
  legacyAuth: false,
  useProxy: false,
  customProxyUrl: '',
  maxBitRate: 0,
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export interface OfflineMetaItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  duration: number;
  mimeType: string;
  size: number;
  savedAt: number;
  isLocalImport: boolean;
  coverDataUrl?: string;
  lyricsText?: string;
  palette?: [string, string, string];
}

export interface NetworkInterfaceInfo {
  iface: string;
  address: string;
  url: string;
  isHotspot: boolean;
}

interface MusicContextValue {
  // Catalogs
  topTracks: Track[];
  serverTracks: Track[];
  cloudTracks: Track[];
  pcTracks: Track[];
  localTracks: Track[];
  serverPlaylists: ServerPlaylist[];
  allKnownTracks: Track[];
  // Cloud Static Library (R2 / OSS / COS / Nginx)
  cloudConfig: CloudLibraryConfig;
  cloudStatus: CloudLibraryStatus;
  connectCloudLibrary: (config: CloudLibraryConfig) => Promise<void>;
  disconnectCloudLibrary: () => void;
  syncCloudLibrary: (overrideConfig?: CloudLibraryConfig) => Promise<void>;
  // PC Local Music Server & Network Info
  pcMusicDir: string;
  networkInterfaces: NetworkInterfaceInfo[];
  refreshPcLibrary: () => Promise<number>;
  // Playback policy
  fullOnlyMode: boolean;
  setFullOnlyMode: (fullOnly: boolean) => void;
  hasFullSource: (track: Track) => boolean;
  // Player state
  queue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  currentTime: number;
  duration: number;
  playbackModeLabel: string;
  shuffle: boolean;
  repeatMode: RepeatMode;
  sleepMinutesLeft: number | null;
  lyrics: LyricLine[];
  lyricsLoading: boolean;
  playerExpanded: boolean;
  setPlayerExpanded: (open: boolean) => void;
  // Player actions
  playTrack: (track: Track, list?: Track[]) => void;
  playQueue: (tracks: Track[], startIndex?: number, shuffled?: boolean) => void;
  togglePlayPause: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (seconds: number) => void;
  addToNextInQueue: (track: Track) => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  setSleepTimer: (minutes: number | null) => void;
  // Favorites & User playlists
  favoriteIds: Set<string>;
  toggleFavorite: (trackId: string) => void;
  userPlaylists: UserPlaylist[];
  createUserPlaylist: (name: string) => void;
  deleteUserPlaylist: (id: string) => void;
  addTrackToUserPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromUserPlaylist: (playlistId: string, trackId: string) => void;
  importListen1Json: (
    jsonText: string,
  ) => { playlistCount: number; trackCount: number; matchedFullCount: number };
  // Private Server
  serverConfig: ServerConfig;
  serverStatus: ServerConnectionStatus;
  connectServer: (config: ServerConfig) => Promise<void>;
  disconnectServer: () => void;
  syncServerLibrary: (overrideConfig?: ServerConfig) => Promise<void>;
  // Offline & Local audio
  offlineIds: Set<string>;
  offlineItems: OfflineMetaItem[];
  cachingTrackIds: Set<string>;
  cacheTrackOffline: (track: Track) => Promise<void>;
  removeOfflineTrack: (id: string) => Promise<void>;
  clearOfflineCache: () => Promise<void>;
  importLocalFiles: (files: FileList | File[]) => Promise<void>;
  // UI helpers
  toast: string | null;
  showToast: (msg: string) => void;
  requestArtworkForTracks: (tracks: Track[]) => void;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  // Persisted state
  const [serverConfig, setServerConfig] = useState<ServerConfig>(() => ({
    ...DEFAULT_SERVER_CONFIG,
    ...loadJson<Partial<ServerConfig>>(STORAGE_SERVER_KEY, {}),
  }));
  const [cloudConfig, setCloudConfig] = useState<CloudLibraryConfig>(() => {
    const saved = loadJson<Partial<CloudLibraryConfig>>(STORAGE_CLOUD_KEY, {});
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        const queryCloud = params.get('cloud')?.trim();
        const queryToken = params.get('token')?.trim();
        if (queryCloud) {
          const normalized = normalizeCloudBaseUrl(queryCloud);
          const merged: CloudLibraryConfig = {
            enabled: true,
            baseUrl: normalized,
            accessToken: queryToken || saved.accessToken || '',
          };
          localStorage.setItem(STORAGE_CLOUD_KEY, JSON.stringify(merged));
          params.delete('cloud');
          params.delete('token');
          const rest = params.toString();
          const cleanUrl = `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
          return merged;
        }
      } catch {
        // Ignore invalid query cloud param
      }
    }
    // If the deployed build updated its default cloud library URL (e.g. migrated from pages.dev to Tencent COS / Aliyun OSS),
    // automatically adopt the new default when the user was still pointing at the old built-in default.
    if (typeof window !== 'undefined' && BUILD_DEFAULT_CLOUD_URL) {
      const prevBuiltDefault = localStorage.getItem(STORAGE_CLOUD_DEFAULT_KEY) || '';
      if (prevBuiltDefault !== BUILD_DEFAULT_CLOUD_URL) {
        localStorage.setItem(STORAGE_CLOUD_DEFAULT_KEY, BUILD_DEFAULT_CLOUD_URL);
        if (!saved.baseUrl || saved.baseUrl === prevBuiltDefault) {
          const nextCfg: CloudLibraryConfig = {
            enabled: true,
            baseUrl: BUILD_DEFAULT_CLOUD_URL,
            accessToken: '',
          };
          localStorage.setItem(STORAGE_CLOUD_KEY, JSON.stringify(nextCfg));
          localStorage.removeItem(STORAGE_CLOUD_CACHE_KEY);
          return nextCfg;
        }
      }
    }
    return {
      ...DEFAULT_CLOUD_CONFIG,
      ...saved,
    };
  });
  const [cloudTracks, setCloudTracks] = useState<Track[]>(() =>
    loadJson<Track[]>(STORAGE_CLOUD_CACHE_KEY, []),
  );
  const [cloudStatus, setCloudStatus] = useState<CloudLibraryStatus>(() =>
    loadJson<Track[]>(STORAGE_CLOUD_CACHE_KEY, []).length > 0
      ? {
          state: 'connected',
          libraryName: '云端曲库（缓存）',
          totalTracks: loadJson<Track[]>(STORAGE_CLOUD_CACHE_KEY, []).length,
        }
      : { state: 'idle' },
  );
  const [favoriteList, setFavoriteList] = useState<string[]>(() =>
    loadJson<string[]>(STORAGE_FAV_KEY, []),
  );
  const [userPlaylists, setUserPlaylists] = useState<UserPlaylist[]>(() =>
    loadJson<UserPlaylist[]>(STORAGE_PLAYLISTS_KEY, []),
  );
  const [importedTracks, setImportedTracks] = useState<Track[]>(() =>
    loadJson<Track[]>(STORAGE_IMPORTED_TRACKS_KEY, []),
  );
  // Default ON: full-length songs only (no 30s previews)
  const [fullOnlyMode, setFullOnlyModeState] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_FULL_ONLY_KEY, true),
  );

  const setFullOnlyMode = useCallback((val: boolean) => {
    setFullOnlyModeState(val);
    localStorage.setItem(STORAGE_FULL_ONLY_KEY, JSON.stringify(val));
  }, []);

  // Runtime catalog state
  const [itunesMap, setItunesMap] = useState<
    Record<string, { coverUrl?: string; previewUrl?: string; duration?: number; appleMusicUrl?: string }>
  >(() => {
    const initial: Record<
      string,
      { coverUrl?: string; previewUrl?: string; duration?: number; appleMusicUrl?: string }
    > = {};
    for (const t of MANDOPOP_TOP_TRACKS) {
      const cached = getCachedITunes(t.id);
      if (cached) initial[t.id] = cached;
    }
    return initial;
  });

  const [serverTracks, setServerTracks] = useState<Track[]>([]);
  const [pcTracks, setPcTracks] = useState<Track[]>([]);
  const [pcMusicDir, setPcMusicDir] = useState<string>('');
  const [networkInterfaces, setNetworkInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [serverPlaylists, setServerPlaylists] = useState<ServerPlaylist[]>([]);
  const [serverStatus, setServerStatus] = useState<ServerConnectionStatus>({
    state: 'idle',
  });
  const [offlineItems, setOfflineItems] = useState<OfflineMetaItem[]>([]);
  const [cachingTrackIds, setCachingTrackIds] = useState<Set<string>>(new Set());

  // Player state
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackModeLabel, setPlaybackModeLabel] = useState('');
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [playerExpanded, setPlayerExpanded] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const audioUnlockedRef = useRef(false);
  const cloudAudioAbortRef = useRef<AbortController | null>(null);
  const cloudBlobCacheRef = useRef<Map<string, Blob>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const playRequestIdRef = useRef(0);
  const shouldKeepPlayingRef = useRef(false);
  const lastForegroundAtRef = useRef(0);
  const lastMediaKeyRef = useRef('');
  const resumeTimersRef = useRef<number[]>([]);
  const gestureResumeArmedRef = useRef(false);

  const cancelPendingResumes = useCallback(() => {
    for (const tid of resumeTimersRef.current) {
      window.clearTimeout(tid);
    }
    resumeTimersRef.current = [];
    gestureResumeArmedRef.current = false;
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const offlineIds = useMemo(
    () => new Set(offlineItems.map((i) => i.id)),
    [offlineItems],
  );

  const favoriteIds = useMemo(() => new Set(favoriteList), [favoriteList]);

  // Derived local & offline-only tracks (keeps cached songs playable even when PC/cloud is unreachable)
  const localTracks = useMemo<Track[]>(
    () =>
      offlineItems.map((i) => ({
        id: i.id,
        title: i.title,
        artist: i.artist,
        album: i.album,
        year: i.year,
        genres: ['流行金曲'],
        duration: i.duration || undefined,
        palette: i.palette || ['#0f766e', '#38bdf8', '#0c1926'],
        coverUrl: i.coverDataUrl,
        source: i.isLocalImport ? 'local' : 'cloud',
        offlineCached: true,
        localFileId: i.id,
        hasLyrics: Boolean(i.lyricsText),
      })),
    [offlineItems],
  );

  const decoratedCloudTracks = useMemo(
    () =>
      cloudTracks.map((t) => ({
        ...t,
        offlineCached: offlineIds.has(t.id),
      })),
    [cloudTracks, offlineIds],
  );

  const decoratedPcTracks = useMemo(
    () =>
      pcTracks.map((t) => ({
        ...t,
        offlineCached: offlineIds.has(t.id),
      })),
    [pcTracks, offlineIds],
  );

  const decoratedServerTracks = useMemo(
    () =>
      serverTracks.map((t) => ({
        ...t,
        offlineCached: offlineIds.has(t.id),
      })),
    [serverTracks, offlineIds],
  );

  // Merge Top 80 with iTunes artwork + private server + cloud library + Windows PC local library + offline status
  const { topTracks, matchedTopCount } = useMemo(() => {
    const enriched = MANDOPOP_TOP_TRACKS.map((track) => {
      const it = itunesMap[track.id];
      return {
        ...track,
        coverUrl: it?.coverUrl || track.coverUrl,
        previewUrl: it?.previewUrl || track.previewUrl,
        duration: it?.duration || track.duration,
        appleMusicUrl: it?.appleMusicUrl || track.appleMusicUrl,
        offlineCached: offlineIds.has(track.id),
      };
    });
    const combinedFullSources = [...serverTracks, ...cloudTracks, ...pcTracks];
    const { mergedTopTracks, matchedCount } = matchTopTracksWithServer(
      enriched,
      combinedFullSources,
    );
    return { topTracks: mergedTopTracks, matchedTopCount: matchedCount };
  }, [itunesMap, serverTracks, cloudTracks, pcTracks, offlineIds]);

  const resolvedImportedTracks = useMemo(() => {
    if (importedTracks.length === 0) return [];
    const withOffline = importedTracks.map((t) => ({
      ...t,
      offlineCached: offlineIds.has(t.id),
    }));
    const { mergedTopTracks } = matchTopTracksWithServer(withOffline, [
      ...serverTracks,
      ...cloudTracks,
      ...pcTracks,
    ]);
    return mergedTopTracks;
  }, [importedTracks, serverTracks, cloudTracks, pcTracks, offlineIds]);

  const allKnownTracks = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of topTracks) map.set(t.id, t);
    for (const t of decoratedServerTracks) map.set(t.id, t);
    for (const t of decoratedCloudTracks) map.set(t.id, t);
    for (const t of decoratedPcTracks) map.set(t.id, t);
    for (const t of localTracks) {
      if (!map.has(t.id)) map.set(t.id, t);
    }
    for (const t of resolvedImportedTracks) {
      if (!map.has(t.id)) map.set(t.id, t);
    }
    for (const t of queue) {
      if (!map.has(t.id)) map.set(t.id, t);
    }
    return Array.from(map.values());
  }, [
    topTracks,
    decoratedServerTracks,
    decoratedCloudTracks,
    decoratedPcTracks,
    localTracks,
    resolvedImportedTracks,
    queue,
  ]);

  const hasFullSource = useCallback(
    (track: Track) =>
      Boolean(
        offlineIds.has(track.id) ||
          track.offlineCached ||
          track.cloudStreamUrl ||
          track.pcTrackId ||
          (track.serverTrackId && serverConfig.enabled),
      ),
    [offlineIds, serverConfig.enabled],
  );

  // Keep currentTrack synced with latest metadata/server-match/offline badge
  const currentTrack = useMemo(() => {
    if (currentIndex < 0 || currentIndex >= queue.length) return null;
    const raw = queue[currentIndex];
    const updated = allKnownTracks.find((t) => t.id === raw.id);
    return updated ? { ...raw, ...updated } : raw;
  }, [queue, currentIndex, allKnownTracks]);

  // Persist favorites & user playlists
  useEffect(() => {
    localStorage.setItem(STORAGE_FAV_KEY, JSON.stringify(favoriteList));
  }, [favoriteList]);

  useEffect(() => {
    localStorage.setItem(STORAGE_PLAYLISTS_KEY, JSON.stringify(userPlaylists));
  }, [userPlaylists]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_IMPORTED_TRACKS_KEY,
      JSON.stringify(importedTracks),
    );
  }, [importedTracks]);

  // Load IndexedDB offline list on startup
  const refreshOfflineList = useCallback(async () => {
    try {
      const items = await listOfflineAudioMeta();
      setOfflineItems(items);
    } catch {
      // IndexedDB unavailable in private mode
    }
  }, []);

  useEffect(() => {
    refreshOfflineList();
  }, [refreshOfflineList]);

  // Fetch PC local music directory & hotspot network info from built-in server (silently skipped on static HTTPS hosts)
  const refreshPcLibrary = useCallback(async (): Promise<number> => {
    try {
      const res = await fetch('/api/pc-library');
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) return 0;
      const data = (await res.json()) as {
        musicDir?: string;
        tracks?: Track[];
        interfaces?: NetworkInterfaceInfo[];
      };
      if (data.musicDir) setPcMusicDir(data.musicDir);
      if (Array.isArray(data.interfaces)) setNetworkInterfaces(data.interfaces);
      const list = Array.isArray(data.tracks) ? data.tracks : [];
      setPcTracks(list);
      return list.length;
    } catch {
      return 0;
    }
  }, []);

  useEffect(() => {
    void refreshPcLibrary();
  }, [refreshPcLibrary]);

  // Lazy artwork enrichment queue (gentle single-lane pacing to respect Apple 20 req/min limit)
  const requestedArtIdsRef = useRef<Set<string>>(new Set());
  const artQueueRef = useRef<Track[]>([]);
  const artWorkerRunningRef = useRef(false);

  const requestArtworkForTracks = useCallback((tracks: Track[]) => {
    const toFetch = tracks.filter(
      (t) =>
        t.source === 'curated' &&
        !t.coverUrl &&
        !requestedArtIdsRef.current.has(t.id),
    );
    if (toFetch.length === 0) return;

    for (const t of toFetch.slice(0, 12)) {
      requestedArtIdsRef.current.add(t.id);
      artQueueRef.current.push(t);
    }

    if (artWorkerRunningRef.current) return;
    artWorkerRunningRef.current = true;

    const runQueue = async () => {
      let consecutiveFailures = 0;
      while (artQueueRef.current.length > 0 && consecutiveFailures < 3) {
        const track = artQueueRef.current.shift()!;
        try {
          const info = await enrichTrackFromITunes(track);
          if (info && (info.coverUrl || info.previewUrl)) {
            consecutiveFailures = 0;
            setItunesMap((prev) => ({ ...prev, [track.id]: info }));
          } else {
            consecutiveFailures += 1;
          }
        } catch {
          consecutiveFailures += 1;
        }
        await new Promise((r) => window.setTimeout(r, 420));
      }
      artWorkerRunningRef.current = false;
    };
    void runQueue();
  }, []);

  // Pre-warm artwork for the top 8 tracks on mount
  useEffect(() => {
    requestArtworkForTracks(MANDOPOP_TOP_TRACKS.slice(0, 8));
  }, [requestArtworkForTracks]);

  // Private server sync
  const syncServerLibrary = useCallback(
    async (overrideConfig?: ServerConfig) => {
      const cfg = overrideConfig || serverConfig;
      if (!cfg.enabled || !cfg.url) return;
      setServerStatus((prev) => ({
        ...prev,
        state: 'connecting',
        errorMessage: undefined,
      }));
      try {
        const testRes = await testAndAuthenticateServer(cfg);
        const activeCfg = testRes.updatedConfig;
        setServerConfig(activeCfg);
        localStorage.setItem(STORAGE_SERVER_KEY, JSON.stringify(activeCfg));

        const [tracks, playlists] = await Promise.all([
          fetchServerLibraryTracks(activeCfg, 500),
          fetchServerPlaylists(activeCfg).catch(() => []),
        ]);
        setServerTracks(tracks);
        setServerPlaylists(playlists);

        const { matchedCount } = matchTopTracksWithServer(MANDOPOP_TOP_TRACKS, [
          ...tracks,
          ...pcTracks,
        ]);
        setServerStatus({
          state: 'connected',
          serverName: testRes.serverName,
          serverVersion: testRes.serverVersion,
          totalTracks: tracks.length,
          matchedTopCount: matchedCount,
          lastSyncAt: Date.now(),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '连接服务器失败';
        setServerStatus({
          state: 'error',
          errorMessage: msg,
        });
        throw err;
      }
    },
    [serverConfig, pcTracks],
  );

  // Auto-sync on launch if server was previously connected
  const didAutoSyncRef = useRef(false);
  useEffect(() => {
    if (didAutoSyncRef.current) return;
    didAutoSyncRef.current = true;
    if (serverConfig.enabled && serverConfig.url) {
      syncServerLibrary(serverConfig).catch(() => {
        // Error already displayed in status badge
      });
    }
  }, [serverConfig, syncServerLibrary]);

  // Update matchedTopCount in status whenever serverTracks or pcTracks change
  useEffect(() => {
    setServerStatus((prev) =>
      prev.state === 'connected'
        ? { ...prev, matchedTopCount }
        : prev,
    );
  }, [matchedTopCount]);

  const connectServer = useCallback(
    async (newConfig: ServerConfig) => {
      await syncServerLibrary({ ...newConfig, enabled: true });
      showToast('已成功连接私有音乐服务器并完成 Top 80 完整版匹配');
    },
    [syncServerLibrary, showToast],
  );

  const disconnectServer = useCallback(() => {
    const cleared: ServerConfig = { ...serverConfig, enabled: false };
    setServerConfig(cleared);
    localStorage.setItem(STORAGE_SERVER_KEY, JSON.stringify(cleared));
    setServerTracks([]);
    setServerPlaylists([]);
    setServerStatus({ state: 'idle' });
    showToast('已断开私有音乐服务器');
  }, [serverConfig, showToast]);

  // Cloud Static Library sync (Cloudflare R2 / OSS / COS / Nginx)
  const syncCloudLibrary = useCallback(
    async (overrideConfig?: CloudLibraryConfig) => {
      const cfg = overrideConfig || cloudConfig;
      if (!cfg.enabled || !cfg.baseUrl.trim()) return;
      setCloudStatus((prev) => ({
        ...prev,
        state: 'connecting',
        errorMessage: undefined,
      }));
      try {
        const parsed = await fetchCloudLibrary(cfg);
        const activeCfg: CloudLibraryConfig = {
          enabled: true,
          baseUrl: parsed.baseUrl,
          accessToken: cfg.accessToken?.trim() || '',
        };
        setCloudConfig(activeCfg);
        localStorage.setItem(STORAGE_CLOUD_KEY, JSON.stringify(activeCfg));
        setCloudTracks(parsed.tracks);
        try {
          localStorage.setItem(STORAGE_CLOUD_CACHE_KEY, JSON.stringify(parsed.tracks));
        } catch {
          // Ignore quota issues for metadata cache
        }
        const { matchedCount } = matchTopTracksWithServer(
          MANDOPOP_TOP_TRACKS,
          parsed.tracks,
        );
        setCloudStatus({
          state: 'connected',
          libraryName: parsed.name,
          audioProfile: parsed.audioProfile,
          totalTracks: parsed.tracks.length,
          matchedTopCount: matchedCount,
          lastSyncAt: Date.now(),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '连接云端曲库失败';
        setCloudStatus((prev) => ({
          ...prev,
          state: 'error',
          errorMessage: msg,
        }));
        throw err;
      }
    },
    [cloudConfig],
  );

  const didAutoCloudSyncRef = useRef(false);
  useEffect(() => {
    if (didAutoCloudSyncRef.current) return;
    didAutoCloudSyncRef.current = true;
    if (cloudConfig.enabled && cloudConfig.baseUrl.trim()) {
      syncCloudLibrary(cloudConfig).catch(() => {
        // Error surfaced cleanly in status card; cached tracks remain playable
      });
    }
  }, [cloudConfig, syncCloudLibrary]);

  const connectCloudLibrary = useCallback(
    async (newConfig: CloudLibraryConfig) => {
      await syncCloudLibrary({ ...newConfig, enabled: true });
      showToast('已成功接入云端 24 小时曲库（关电脑随时可听）');
    },
    [syncCloudLibrary, showToast],
  );

  const disconnectCloudLibrary = useCallback(() => {
    const cleared: CloudLibraryConfig = {
      enabled: false,
      baseUrl: cloudConfig.baseUrl,
      accessToken: cloudConfig.accessToken,
    };
    setCloudConfig(cleared);
    localStorage.setItem(STORAGE_CLOUD_KEY, JSON.stringify(cleared));
    localStorage.removeItem(STORAGE_CLOUD_CACHE_KEY);
    setCloudTracks([]);
    setCloudStatus({ state: 'idle' });
    showToast('已断开云端曲库');
  }, [cloudConfig, showToast]);

  // Core audio playback loader (single persistent <audio> for iOS Safari reliability)
  const loadAndPlayTrack = useCallback(
    async (track: Track) => {
      const audio = audioRef.current;
      if (!audio) return;

      const reqId = ++playRequestIdRef.current;
      setIsLoadingAudio(true);
      setCurrentTime(0);
      setDuration(track.duration || 0);
      setLyrics([]);

      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
      if (cloudAudioAbortRef.current) {
        cloudAudioAbortRef.current.abort();
        cloudAudioAbortRef.current = null;
      }

      const fetchCloudTrackAsBlobUrl = async (url: string): Promise<string> => {
        const cached = cloudBlobCacheRef.current.get(url);
        if (cached) {
          const blobUrl = URL.createObjectURL(cached);
          activeBlobUrlRef.current = blobUrl;
          return blobUrl;
        }
        // Unlock persistent <audio> inside the user-gesture turn before async network download on iOS Safari
        if (!audioUnlockedRef.current && audio.paused && !audio.src) {
          try {
            audio.src = SILENT_WAV_DATA_URI;
            await audio.play().catch(() => {});
            audio.pause();
            audioUnlockedRef.current = true;
          } catch {
            // Ignore unlock error; play() below will still run
          }
        }
        const controller = new AbortController();
        cloudAudioAbortRef.current = controller;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const rawBuf = await res.arrayBuffer();
        const lower = url.toLowerCase();
        const mime = lower.includes('.mp3')
          ? 'audio/mpeg'
          : lower.includes('.flac')
            ? 'audio/flac'
            : lower.includes('.wav')
              ? 'audio/wav'
              : 'audio/mp4';
        const blob = new Blob([rawBuf], { type: mime });
        // Keep a tiny 4-track in-memory LRU cache to avoid redundant mobile downloads
        if (cloudBlobCacheRef.current.size >= 4) {
          const oldestKey = cloudBlobCacheRef.current.keys().next().value;
          if (oldestKey) cloudBlobCacheRef.current.delete(oldestKey);
        }
        cloudBlobCacheRef.current.set(url, blob);
        const blobUrl = URL.createObjectURL(blob);
        activeBlobUrlRef.current = blobUrl;
        return blobUrl;
      };

      try {
        let resolvedUrl = '';
        let modeLabel = '';
        let usedCloudBlobFallback = false;

        // 1. Offline IndexedDB blob (local import or cached full track)
        const offlineRecord = await getOfflineAudio(track.id).catch(() => null);
        if (reqId !== playRequestIdRef.current) return;

        if (offlineRecord) {
          const blobUrl = URL.createObjectURL(offlineRecord.blob);
          activeBlobUrlRef.current = blobUrl;
          resolvedUrl = blobUrl;
          modeLabel = offlineRecord.isLocalImport
            ? '本地导入 · 完整版'
            : '离线缓存 · 完整版';
        } else if (track.serverTrackId && serverConfig.enabled) {
          // 2. Private music server full stream (Navidrome / Subsonic / Jellyfin)
          resolvedUrl = getStreamUrl(serverConfig, track.serverTrackId);
          const serverLabel =
            serverConfig.type === 'jellyfin' ? 'Jellyfin' : 'Navidrome';
          const qualityLabel =
            serverConfig.maxBitRate > 0
              ? `${serverConfig.maxBitRate}k`
              : track.serverFormat || '无损完整版';
          modeLabel = `${serverLabel} · ${qualityLabel}`;
          void reportServerScrobble(serverConfig, track.serverTrackId);
        } else if (track.cloudStreamUrl) {
          // 3. Cloud 24/7 static music library (Tencent COS / Aliyun OSS / Cloudflare R2 / Pages)
          if (requiresBlobAudioFetch(track.cloudStreamUrl)) {
            setPlaybackModeLabel('云端直连 · 加载中...');
            resolvedUrl = await fetchCloudTrackAsBlobUrl(track.cloudStreamUrl);
            if (reqId !== playRequestIdRef.current) return;
            usedCloudBlobFallback = true;
            modeLabel = `国内云曲库 · ${track.serverFormat || 'AAC 192K'}`;
          } else {
            resolvedUrl = track.cloudStreamUrl;
            modeLabel = `云端曲库 · ${track.serverFormat || 'AAC 256k'}`;
          }
        } else if (track.pcTrackId) {
          // 4. Built-in Windows PC local music folder full stream (Range 206)
          resolvedUrl = `/api/pc-stream/${encodeURIComponent(track.pcTrackId)}`;
          modeLabel = `电脑曲库 · ${track.serverFormat || '完整版'}`;
        } else if (!fullOnlyMode) {
          // 4. Optional Apple iTunes 30s preview (only when user disables Full-Only Mode)
          let preview = track.previewUrl;
          if (!preview) {
            const enriched = await enrichTrackFromITunes(track);
            if (reqId !== playRequestIdRef.current) return;
            if (enriched) {
              setItunesMap((prev) => ({ ...prev, [track.id]: enriched }));
              preview = enriched.previewUrl;
            }
          }
          if (preview) {
            resolvedUrl = preview;
            modeLabel = 'Apple 官方试听 (30s)';
          }
        }

        if (!resolvedUrl) {
          shouldKeepPlayingRef.current = false;
          setIsLoadingAudio(false);
          setIsPlaying(false);
          setPlaybackModeLabel('未关联完整版音源');
          showToast(
            fullOnlyMode
              ? `《${track.title}》暂无完整版：请放入电脑 music 文件夹、连接私有服或导入音频`
              : '当前歌曲暂无可用音源',
          );
          return;
        }

        shouldKeepPlayingRef.current = true;
        cancelPendingResumes();
        setPlaybackModeLabel(modeLabel);
        audio.src = resolvedUrl;
        audio.load();
        try {
          await audio.play();
          audioUnlockedRef.current = true;
        } catch (playErr) {
          // If direct streaming on a cloud URL fails (e.g. strict Content-Disposition header), retry once via CORS Blob
          if (track.cloudStreamUrl && !usedCloudBlobFallback && reqId === playRequestIdRef.current) {
            const msg = playErr instanceof Error ? playErr.message : '';
            if (!/notallowed|gesture/i.test(msg)) {
              const fallbackBlobUrl = await fetchCloudTrackAsBlobUrl(track.cloudStreamUrl);
              if (reqId !== playRequestIdRef.current) return;
              audio.src = fallbackBlobUrl;
              audio.load();
              await audio.play();
              audioUnlockedRef.current = true;
            } else {
              throw playErr;
            }
          } else {
            throw playErr;
          }
        }
        if (reqId !== playRequestIdRef.current) return;
        setIsPlaying(true);
        setIsLoadingAudio(false);

        // Fetch synced lyrics from offline cache, private server, cloud library, or PC
        if (offlineRecord?.lyricsText) {
          setLyrics(parseLrc(offlineRecord.lyricsText));
        } else if (track.serverTrackId && serverConfig.enabled) {
          setLyricsLoading(true);
          fetchServerLyrics(serverConfig, track)
            .then((lines) => {
              if (reqId === playRequestIdRef.current) setLyrics(lines);
            })
            .finally(() => {
              if (reqId === playRequestIdRef.current) setLyricsLoading(false);
            });
        } else if (track.cloudLyricsUrl) {
          setLyricsLoading(true);
          fetchCloudLyrics(track.cloudLyricsUrl)
            .then((lines) => {
              if (reqId === playRequestIdRef.current) setLyrics(lines);
            })
            .finally(() => {
              if (reqId === playRequestIdRef.current) setLyricsLoading(false);
            });
        } else if (track.pcTrackId) {
          setLyricsLoading(true);
          fetch(`/api/pc-lyrics/${encodeURIComponent(track.pcTrackId)}`)
            .then((r) => (r.ok ? r.text() : ''))
            .then((raw) => {
              if (reqId === playRequestIdRef.current && raw) {
                setLyrics(parseLrc(raw));
              }
            })
            .catch(() => {})
            .finally(() => {
              if (reqId === playRequestIdRef.current) setLyricsLoading(false);
            });
        }
      } catch (err) {
        if (reqId !== playRequestIdRef.current) return;
        shouldKeepPlayingRef.current = false;
        setIsLoadingAudio(false);
        setIsPlaying(false);
        const msg = err instanceof Error ? err.message : '';
        if (/notallowed|gesture/i.test(msg)) {
          showToast('请点击播放按钮启动音频（iOS 浏览器安全策略）');
        } else {
          showToast('音频加载失败，如连接私有服务器请尝试开启 CORS 代理');
        }
      }
    },
    [serverConfig, fullOnlyMode, showToast, cancelPendingResumes],
  );

  const playQueue = useCallback(
    (tracks: Track[], startIndex = 0, shuffled = false) => {
      if (tracks.length === 0) return;
      // In full-only mode, if the clicked list has mixed tracks, prioritize playable full tracks when starting from 0
      let finalQueue = [...tracks];
      let targetIdx = Math.max(0, Math.min(startIndex, finalQueue.length - 1));
      if (fullOnlyMode) {
        const target = finalQueue[targetIdx];
        if (!hasFullSource(target)) {
          const onlyFull = finalQueue.filter(hasFullSource);
          if (onlyFull.length > 0 && startIndex === 0) {
            finalQueue = onlyFull;
            targetIdx = 0;
          }
        }
      }

      if (shuffled) {
        const picked = finalQueue[targetIdx];
        const rest = finalQueue.filter((_, i) => i !== targetIdx);
        for (let i = rest.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        finalQueue = [picked, ...rest];
        targetIdx = 0;
        setShuffle(true);
      }
      setQueue(finalQueue);
      setCurrentIndex(targetIdx);
      void loadAndPlayTrack(finalQueue[targetIdx]);
    },
    [loadAndPlayTrack, fullOnlyMode, hasFullSource],
  );

  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      const sourceList = list && list.length > 0 ? list : [track];
      const idx = sourceList.findIndex((t) => t.id === track.id);
      if (idx >= 0) {
        playQueue(sourceList, idx, false);
      } else {
        playQueue([track, ...sourceList], 0, false);
      }
    },
    [playQueue],
  );

  const playExplicitly = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    shouldKeepPlayingRef.current = true;
    cancelPendingResumes();
    if (!audio.src) {
      void loadAndPlayTrack(currentTrack);
    } else if (audio.paused) {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => showToast('无法继续播放，请重试'));
    }
  }, [currentTrack, loadAndPlayTrack, showToast, cancelPendingResumes]);

  const pauseExplicitly = useCallback(() => {
    shouldKeepPlayingRef.current = false;
    cancelPendingResumes();
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    setIsPlaying(false);
  }, [cancelPendingResumes]);

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      playExplicitly();
    } else {
      pauseExplicitly();
    }
  }, [currentTrack, playExplicitly, pauseExplicitly]);

  const nextTrack = useCallback(() => {
    if (queue.length === 0) return;
    let nextIdx: number;
    if (shuffle && queue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * queue.length);
      } while (nextIdx === currentIndex);
    } else {
      nextIdx = currentIndex + 1;
      if (nextIdx >= queue.length) {
        if (repeatMode === 'all') nextIdx = 0;
        else {
          shouldKeepPlayingRef.current = false;
          setIsPlaying(false);
          return;
        }
      }
    }
    setCurrentIndex(nextIdx);
    void loadAndPlayTrack(queue[nextIdx]);
  }, [queue, shuffle, currentIndex, repeatMode, loadAndPlayTrack]);

  const prevTrack = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 4) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (queue.length === 0) return;
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    setCurrentIndex(prevIdx);
    void loadAndPlayTrack(queue[prevIdx]);
  }, [queue, currentIndex, loadAndPlayTrack]);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(seconds)) return;
    audio.currentTime = Math.max(0, Math.min(seconds, audio.duration || seconds));
    setCurrentTime(audio.currentTime);
  }, []);

  const addToNextInQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        if (prev.length === 0) {
          setCurrentIndex(0);
          void loadAndPlayTrack(track);
          return [track];
        }
        const filtered = prev.filter((t, i) => t.id !== track.id || i === currentIndex);
        const insertAt = Math.min(currentIndex + 1, filtered.length);
        const next = [...filtered];
        next.splice(insertAt, 0, track);
        return next;
      });
      showToast(`已将《${track.title}》加入下一首播放`);
    },
    [currentIndex, loadAndPlayTrack, showToast],
  );

  // iOS Lock Screen & Control Center Media Session API (with absolute artwork URL & playback sync)
  const syncMediaSession = useCallback(
    (track: Track | null, playing: boolean) => {
      if (!('mediaSession' in navigator) || !track) return;
      try {
        const rawArt = track.coverUrl || './icons/icon-512.png';
        let absArt = rawArt;
        try {
          absArt = rawArt.startsWith('data:')
            ? rawArt
            : new URL(rawArt, window.location.href).href;
        } catch {
          // keep original URL
        }
        const lower = rawArt.toLowerCase();
        const artType =
          track.coverMimeType ||
          (lower.endsWith('.png')
            ? 'image/png'
            : lower.endsWith('.webp')
              ? 'image/webp'
              : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
                ? 'image/jpeg'
                : undefined);

        const artwork: MediaImage[] = [
          artType
            ? { src: absArt, sizes: '512x512', type: artType }
            : { src: absArt, sizes: '512x512' },
        ];
        if (!track.coverUrl) {
          artwork.push({
            src: new URL('./icons/icon-192.png', window.location.href).href,
            sizes: '192x192',
            type: 'image/png',
          });
        }

        const mediaKey = `${track.id}|${track.title}|${track.artist}|${track.album}|${track.year}|${absArt}`;
        if (lastMediaKeyRef.current !== mediaKey) {
          lastMediaKeyRef.current = mediaKey;
          navigator.mediaSession.metadata = new MediaMetadata({
            title: track.title,
            artist: track.artist,
            album: track.year ? `${track.album} (${track.year})` : track.album,
            artwork,
          });
        }
        navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';

        const audio = audioRef.current;
        if (
          audio &&
          typeof navigator.mediaSession.setPositionState === 'function' &&
          Number.isFinite(audio.duration) &&
          audio.duration > 0
        ) {
          navigator.mediaSession.setPositionState({
            duration: audio.duration,
            playbackRate: audio.playbackRate || 1,
            position: Math.min(Math.max(0, audio.currentTime || 0), audio.duration),
          });
        }
      } catch {
        // Safari partial support fallback
      }
    },
    [],
  );

  const resumeIfIntended = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !shouldKeepPlayingRef.current || !audio.src || audio.ended) return;
    if (!audio.paused) return;
    audio
      .play()
      .then(() => {
        setIsPlaying(true);
        gestureResumeArmedRef.current = false;
      })
      .catch(() => {
        // If iOS blocks automatic resume during foreground transition, resume on first tap
        gestureResumeArmedRef.current = true;
      });
  }, []);

  const scheduleForegroundResume = useCallback(() => {
    if (!shouldKeepPlayingRef.current) return;
    lastForegroundAtRef.current = Date.now();
    resumeIfIntended();
    for (const delay of [120, 350, 800]) {
      const tid = window.setTimeout(() => {
        resumeIfIntended();
      }, delay);
      resumeTimersRef.current.push(tid);
    }
  }, [resumeIfIntended]);

  // Keep music playing smoothly when returning to the App (iOS Safari / Standalone PWA lifecycle)
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleForegroundResume();
      } else if (shouldKeepPlayingRef.current) {
        const tid = window.setTimeout(() => {
          resumeIfIntended();
        }, 160);
        resumeTimersRef.current.push(tid);
      }
    };
    const onForeground = () => {
      scheduleForegroundResume();
    };
    const onUserGestureResume = () => {
      if (gestureResumeArmedRef.current && shouldKeepPlayingRef.current) {
        resumeIfIntended();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onForeground);
    window.addEventListener('focus', onForeground);
    window.addEventListener('touchstart', onUserGestureResume, { capture: true, passive: true });
    window.addEventListener('pointerdown', onUserGestureResume, { capture: true, passive: true });

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onForeground);
      window.removeEventListener('focus', onForeground);
      window.removeEventListener('touchstart', onUserGestureResume, true);
      window.removeEventListener('pointerdown', onUserGestureResume, true);
      cancelPendingResumes();
    };
  }, [scheduleForegroundResume, resumeIfIntended, cancelPendingResumes]);

  // Audio event bindings
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onDurationChange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        syncMediaSession(currentTrack, !audio.paused);
      }
    };
    const onPlay = () => {
      setIsPlaying(true);
      syncMediaSession(currentTrack, true);
    };
    const onPlaying = () => {
      setIsPlaying(true);
      gestureResumeArmedRef.current = false;
      syncMediaSession(currentTrack, true);
    };
    const onPause = () => {
      // Guard against involuntary iOS WebKit pause when entering/returning to the App
      if (
        shouldKeepPlayingRef.current &&
        !audio.ended &&
        document.visibilityState === 'visible' &&
        Date.now() - lastForegroundAtRef.current < 2200
      ) {
        resumeIfIntended();
        const tid = window.setTimeout(() => resumeIfIntended(), 200);
        resumeTimersRef.current.push(tid);
        return;
      }
      setIsPlaying(false);
      syncMediaSession(currentTrack, false);
    };
    const onEnded = () => {
      if (repeatMode === 'one') {
        audio.currentTime = 0;
        void audio.play();
      } else {
        nextTrack();
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('loadedmetadata', onDurationChange);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('loadedmetadata', onDurationChange);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
    };
  }, [repeatMode, nextTrack, currentTrack, syncMediaSession, resumeIfIntended]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    syncMediaSession(currentTrack, isPlaying);
    try {
      navigator.mediaSession.setActionHandler('play', () => playExplicitly());
      navigator.mediaSession.setActionHandler('pause', () => pauseExplicitly());
      navigator.mediaSession.setActionHandler('stop', () => pauseExplicitly());
      navigator.mediaSession.setActionHandler('previoustrack', () => prevTrack());
      navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekTo(details.seekTime);
          syncMediaSession(currentTrack, isPlaying);
        }
      });
    } catch {
      // Safari partial support fallback
    }
  }, [
    currentTrack,
    isPlaying,
    playExplicitly,
    pauseExplicitly,
    prevTrack,
    nextTrack,
    seekTo,
    syncMediaSession,
  ]);

  // Sleep timer countdown
  useEffect(() => {
    if (!sleepEndAt) {
      setSleepMinutesLeft(null);
      return;
    }
    const tick = () => {
      const diffMs = sleepEndAt - Date.now();
      if (diffMs <= 0) {
        pauseExplicitly();
        setSleepEndAt(null);
        setSleepMinutesLeft(null);
        showToast('定时关闭已触发，祝好梦');
      } else {
        setSleepMinutesLeft(Math.ceil(diffMs / 60000));
      }
    };
    tick();
    const timer = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer);
  }, [sleepEndAt, showToast, pauseExplicitly]);

  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      if (!minutes) {
        setSleepEndAt(null);
        showToast('已取消定时关闭');
      } else {
        setSleepEndAt(Date.now() + minutes * 60 * 1000);
        showToast(`将在 ${minutes} 分钟后自动暂停播放`);
      }
    },
    [showToast],
  );

  // Favorites & Playlists
  const toggleFavorite = useCallback((trackId: string) => {
    setFavoriteList((prev) =>
      prev.includes(trackId)
        ? prev.filter((id) => id !== trackId)
        : [trackId, ...prev],
    );
  }, []);

  const createUserPlaylist = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const pl: UserPlaylist = {
        id: `upl-${Date.now()}`,
        name: trimmed,
        createdAt: Date.now(),
        trackIds: [],
      };
      setUserPlaylists((prev) => [pl, ...prev]);
      showToast(`已创建歌单「${trimmed}」`);
    },
    [showToast],
  );

  const deleteUserPlaylist = useCallback(
    (id: string) => {
      setUserPlaylists((prev) => prev.filter((p) => p.id !== id));
      showToast('已删除歌单');
    },
    [showToast],
  );

  const addTrackToUserPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setUserPlaylists((prev) =>
        prev.map((p) => {
          if (p.id !== playlistId) return p;
          if (p.trackIds.includes(trackId)) return p;
          return { ...p, trackIds: [...p.trackIds, trackId] };
        }),
      );
      showToast('已添加到歌单');
    },
    [showToast],
  );

  const removeTrackFromUserPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setUserPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlistId
            ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) }
            : p,
        ),
      );
    },
    [],
  );

  const importListen1Json = useCallback(
    (jsonText: string) => {
      const parsed = parseListen1Backup(jsonText);
      const fullPool = [
        ...decoratedServerTracks,
        ...decoratedCloudTracks,
        ...decoratedPcTracks,
        ...localTracks,
      ];

      const findExisting = (candidate: Track): Track | null => {
        const cTitle = normalizeMatchKey(candidate.title);
        const cArtist = normalizeMatchKey(candidate.artist.split(/[&/、,]/)[0]);
        const matchIn = (list: Track[]) =>
          list.find((item) => {
            const iTitle = normalizeMatchKey(item.title);
            const iArtist = normalizeMatchKey(item.artist);
            return (
              iTitle === cTitle &&
              (!cArtist || iArtist.includes(cArtist) || cArtist.includes(iArtist))
            );
          }) || null;

        return matchIn(topTracks) || matchIn(fullPool);
      };

      const newImportedTracks: Track[] = [];
      const newPlaylists: UserPlaylist[] = [];
      let totalTracks = 0;
      let matchedFullCount = 0;

      parsed.playlists.forEach((draft, idx) => {
        const trackIds: string[] = [];
        for (const rawTrack of draft.tracks) {
          totalTracks += 1;
          const existing = findExisting(rawTrack);
          if (existing) {
            trackIds.push(existing.id);
            if (hasFullSource(existing)) matchedFullCount += 1;
          } else {
            trackIds.push(rawTrack.id);
            newImportedTracks.push(rawTrack);
          }
        }
        newPlaylists.push({
          id: `upl-l1-${Date.now()}-${idx}`,
          name: draft.name,
          createdAt: Date.now() + idx,
          trackIds: Array.from(new Set(trackIds)),
        });
      });

      if (newImportedTracks.length > 0) {
        setImportedTracks((prev) => {
          const map = new Map(prev.map((t) => [t.id, t]));
          for (const t of newImportedTracks) {
            if (!map.has(t.id)) map.set(t.id, t);
          }
          return Array.from(map.values());
        });
      }

      setUserPlaylists((prev) => [...newPlaylists, ...prev]);

      const msg =
        matchedFullCount > 0
          ? `已导入 ${newPlaylists.length} 个 Listen 1 歌单（共 ${totalTracks} 首，${matchedFullCount} 首已匹配完整版）`
          : `已导入 ${newPlaylists.length} 个 Listen 1 歌单（共 ${totalTracks} 首，关联完整曲库后将自动匹配）`;
      showToast(msg);

      return {
        playlistCount: newPlaylists.length,
        trackCount: totalTracks,
        matchedFullCount,
      };
    },
    [
      topTracks,
      decoratedServerTracks,
      decoratedCloudTracks,
      decoratedPcTracks,
      localTracks,
      hasFullSource,
      showToast,
    ],
  );

  // Offline caching from private server, cloud library, OR Windows PC local library (includes cover + lyrics)
  const cacheTrackOffline = useCallback(
    async (track: Track) => {
      let streamUrl = '';
      let lyricsUrl = '';
      if (track.serverTrackId && serverConfig.enabled) {
        streamUrl = getStreamUrl(serverConfig, track.serverTrackId);
      } else if (track.cloudStreamUrl) {
        streamUrl = track.cloudStreamUrl;
        lyricsUrl = track.cloudLyricsUrl || '';
      } else if (track.pcTrackId) {
        streamUrl = `/api/pc-stream/${encodeURIComponent(track.pcTrackId)}`;
        lyricsUrl = `/api/pc-lyrics/${encodeURIComponent(track.pcTrackId)}`;
      } else {
        showToast('仅支持离线缓存云端曲库、私有服务器或电脑曲库的完整版歌曲');
        return;
      }
      if (cachingTrackIds.has(track.id)) return;

      setCachingTrackIds((prev) => new Set(prev).add(track.id));
      try {
        const res = await fetch(streamUrl);
        if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
        const blob = await res.blob();

        // Best-effort offline save of cover image & synced lyrics
        let coverDataUrl: string | undefined;
        if (track.coverUrl) {
          if (track.coverUrl.startsWith('data:')) {
            coverDataUrl = track.coverUrl;
          } else {
            try {
              const coverRes = await fetch(track.coverUrl);
              if (coverRes.ok) {
                const coverBlob = await coverRes.blob();
                if (coverBlob.size <= 1500 * 1024) {
                  coverDataUrl = await new Promise<string | undefined>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () =>
                      resolve(typeof reader.result === 'string' ? reader.result : undefined);
                    reader.onerror = () => resolve(undefined);
                    reader.readAsDataURL(coverBlob);
                  });
                }
              }
            } catch {
              // Ignore cross-origin cover failure
            }
          }
        }

        let lyricsText: string | undefined;
        if (lyricsUrl) {
          try {
            const lyrRes = await fetch(lyricsUrl);
            if (lyrRes.ok) {
              const txt = await lyrRes.text();
              if (txt.trim()) lyricsText = txt;
            }
          } catch {
            // Optional lyrics
          }
        }

        await saveOfflineAudio({
          id: track.id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          year: track.year,
          duration: track.duration || 0,
          mimeType: blob.type || 'audio/mp4',
          size: blob.size,
          savedAt: Date.now(),
          isLocalImport: false,
          coverDataUrl,
          lyricsText,
          palette: track.palette,
          blob,
        });
        await refreshOfflineList();
        showToast(`《${track.title}》完整版（含封面歌词）已离线缓存到手机`);
      } catch {
        showToast('离线缓存失败，请确认网络连接或云端 CORS 配置');
      } finally {
        setCachingTrackIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [serverConfig, cachingTrackIds, refreshOfflineList, showToast],
  );

  const removeOfflineTrack = useCallback(
    async (id: string) => {
      await deleteOfflineAudio(id);
      await refreshOfflineList();
      showToast('已移除离线音频');
    },
    [refreshOfflineList, showToast],
  );

  const clearOfflineCache = useCallback(async () => {
    await clearAllOfflineAudio();
    await refreshOfflineList();
    showToast('已清空所有离线缓存与本地音频');
  }, [refreshOfflineList, showToast]);

  const importLocalFiles = useCallback(
    async (files: FileList | File[]) => {
      if (!files || files.length === 0) return;
      try {
        const created = await importLocalAudioFiles(files);
        await refreshOfflineList();
        showToast(`成功导入 ${created.length} 首完整版音频`);
      } catch {
        showToast('导入本地音频失败，请确认文件格式为 MP3/M4A/FLAC/WAV');
      }
    },
    [refreshOfflineList, showToast],
  );

  const value: MusicContextValue = {
    topTracks,
    serverTracks: decoratedServerTracks,
    cloudTracks: decoratedCloudTracks,
    pcTracks: decoratedPcTracks,
    localTracks,
    serverPlaylists,
    allKnownTracks,
    cloudConfig,
    cloudStatus,
    connectCloudLibrary,
    disconnectCloudLibrary,
    syncCloudLibrary,
    pcMusicDir,
    networkInterfaces,
    refreshPcLibrary,
    fullOnlyMode,
    setFullOnlyMode,
    hasFullSource,
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    playbackModeLabel,
    shuffle,
    repeatMode,
    sleepMinutesLeft,
    lyrics,
    lyricsLoading,
    playerExpanded,
    setPlayerExpanded,
    playTrack,
    playQueue,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    addToNextInQueue,
    toggleShuffle: () => setShuffle((s) => !s),
    cycleRepeatMode: () =>
      setRepeatMode((m) => (m === 'all' ? 'one' : m === 'one' ? 'off' : 'all')),
    setSleepTimer,
    favoriteIds,
    toggleFavorite,
    userPlaylists,
    createUserPlaylist,
    deleteUserPlaylist,
    addTrackToUserPlaylist,
    removeTrackFromUserPlaylist,
    importListen1Json,
    serverConfig,
    serverStatus,
    connectServer,
    disconnectServer,
    syncServerLibrary,
    offlineIds,
    offlineItems,
    cachingTrackIds,
    cacheTrackOffline,
    removeOfflineTrack,
    clearOfflineCache,
    importLocalFiles,
    toast,
    showToast,
    requestArtworkForTracks,
  };

  return (
    <MusicContext.Provider value={value}>
      <audio
        ref={audioRef}
        playsInline
        preload={currentTrack ? 'auto' : 'none'}
      />
      {children}
    </MusicContext.Provider>
  );
};

export function useMusic(): MusicContextValue {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used inside MusicProvider');
  return ctx;
}
