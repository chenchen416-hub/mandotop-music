import type {
  LyricLine,
  ServerConfig,
  ServerPlaylist,
  Track,
} from '../types/music';
import { md5, randomSalt } from '../utils/md5';
import { parseLrc } from '../utils/lyrics';

const SUBSONIC_CLIENT = 'MandoTopPWA';
const SUBSONIC_VERSION = '1.16.1';
const DEVICE_ID_KEY = 'mandotop_device_id_v1';

function getDeviceId(): string {
  if (typeof localStorage === 'undefined') return 'mandotop-web-001';
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = `mandotop-ios-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function wrapWithProxy(targetUrl: string, config: ServerConfig): string {
  if (!config.useProxy) return targetUrl;
  const proxyBase = config.customProxyUrl.trim() || '/api/proxy';
  const separator = proxyBase.includes('?') ? '&' : '?';
  return `${proxyBase}${separator}url=${encodeURIComponent(targetUrl)}`;
}

// ============================================================================
// Subsonic / OpenSubsonic / Navidrome helpers
// ============================================================================

function toHexPassword(password: string): string {
  const bytes = new TextEncoder().encode(password);
  return 'enc:' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildSubsonicUrl(
  config: ServerConfig,
  endpoint: string,
  extraParams: Record<string, string | number | undefined> = {},
): string {
  const base = normalizeServerUrl(config.url);
  const params = new URLSearchParams({
    u: config.username,
    v: SUBSONIC_VERSION,
    c: SUBSONIC_CLIENT,
    f: 'json',
  });

  if (config.legacyAuth) {
    params.set('p', toHexPassword(config.password));
  } else {
    const salt = randomSalt(12);
    params.set('s', salt);
    params.set('t', md5(config.password + salt));
  }

  for (const [key, val] of Object.entries(extraParams)) {
    if (val !== undefined && val !== '') {
      params.set(key, String(val));
    }
  }

  const rawUrl = `${base}/rest/${endpoint}?${params.toString()}`;
  return wrapWithProxy(rawUrl, config);
}

interface SubsonicSongRaw {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  year?: number;
  duration?: number;
  coverArt?: string;
  suffix?: string;
  bitRate?: number;
  genre?: string;
}

const SERVER_PALETTES: [string, string, string][] = [
  ['#1d4e89', '#00b2ca', '#102542'],
  ['#6d28d9', '#ec4899', '#160f29'],
  ['#be185d', '#f59e0b', '#26101b'],
  ['#0f766e', '#38bdf8', '#0a1f22'],
  ['#92400e', '#fbbf24', '#1f150c'],
  ['#334155', '#818cf8', '#0f172a'],
];

function paletteFromString(seed: string): [string, string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return SERVER_PALETTES[hash % SERVER_PALETTES.length];
}

function mapSubsonicSong(song: SubsonicSongRaw, config: ServerConfig): Track {
  const coverId = song.coverArt || song.id;
  return {
    id: `subsonic-${song.id}`,
    title: song.title || '未知曲目',
    artist: song.artist || '未知歌手',
    album: song.album || '未知专辑',
    year: song.year || 2024,
    genres: ['流行金曲'],
    duration: song.duration,
    palette: paletteFromString(`${song.artist}-${song.album}`),
    coverUrl: coverId ? getCoverArtUrl(config, coverId, 500) : undefined,
    source: 'subsonic',
    serverTrackId: song.id,
    serverType: 'subsonic',
    serverFormat: song.suffix ? song.suffix.toUpperCase() : undefined,
    serverBitRate: song.bitRate,
    serverCoverId: coverId,
  };
}

// ============================================================================
// Jellyfin helpers
// ============================================================================

function jellyfinAuthHeader(token?: string): string {
  const base = `MediaBrowser Client="${SUBSONIC_CLIENT}", Device="iPhone PWA", DeviceId="${getDeviceId()}", Version="1.0.0"`;
  return token ? `${base}, Token="${token}"` : base;
}

interface JellyfinItemRaw {
  Id: string;
  Name: string;
  Artists?: string[];
  AlbumArtist?: string;
  Album?: string;
  AlbumId?: string;
  ProductionYear?: number;
  RunTimeTicks?: number;
  ImageTags?: { Primary?: string };
  AlbumPrimaryImageTag?: string;
  MediaSources?: Array<{
    Container?: string;
    Bitrate?: number;
  }>;
}

function mapJellyfinSong(item: JellyfinItemRaw, config: ServerConfig): Track {
  const coverId = item.ImageTags?.Primary
    ? item.Id
    : item.AlbumPrimaryImageTag && item.AlbumId
      ? item.AlbumId
      : item.Id;
  const media = item.MediaSources?.[0];
  return {
    id: `jellyfin-${item.Id}`,
    title: item.Name || '未知曲目',
    artist: item.Artists?.join(' & ') || item.AlbumArtist || '未知歌手',
    album: item.Album || '未知专辑',
    year: item.ProductionYear || 2024,
    genres: ['流行金曲'],
    duration: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 10_000_000) : undefined,
    palette: paletteFromString(`${item.AlbumArtist || ''}-${item.Album || item.Name}`),
    coverUrl: getCoverArtUrl(config, coverId, 500),
    source: 'jellyfin',
    serverTrackId: item.Id,
    serverType: 'jellyfin',
    serverFormat: media?.Container ? media.Container.toUpperCase() : undefined,
    serverBitRate: media?.Bitrate ? Math.round(media.Bitrate / 1000) : undefined,
    serverCoverId: coverId,
  };
}

// ============================================================================
// Unified Public API
// ============================================================================

export function getCoverArtUrl(
  config: ServerConfig,
  coverId: string,
  size = 600,
): string {
  if (config.type === 'subsonic') {
    return buildSubsonicUrl(config, 'getCoverArt.view', { id: coverId, size });
  }
  const base = normalizeServerUrl(config.url);
  const params = new URLSearchParams({
    maxWidth: String(size),
    quality: '88',
  });
  if (config.apiKey) params.set('api_key', config.apiKey);
  return wrapWithProxy(
    `${base}/Items/${encodeURIComponent(coverId)}/Images/Primary?${params.toString()}`,
    config,
  );
}

export function getStreamUrl(config: ServerConfig, serverTrackId: string): string {
  if (config.type === 'subsonic') {
    const extra: Record<string, string | number | undefined> = {
      id: serverTrackId,
    };
    if (config.maxBitRate > 0) {
      extra.maxBitRate = config.maxBitRate;
      extra.format = 'mp3';
    }
    return buildSubsonicUrl(config, 'stream.view', extra);
  }

  const base = normalizeServerUrl(config.url);
  const params = new URLSearchParams();
  if (config.apiKey) params.set('api_key', config.apiKey);

  if (config.maxBitRate > 0) {
    params.set('AudioCodec', 'mp3');
    params.set('AudioBitRate', String(config.maxBitRate * 1000));
    params.set('Container', 'mp3');
  } else {
    params.set('static', 'true');
  }

  return wrapWithProxy(
    `${base}/Audio/${encodeURIComponent(serverTrackId)}/stream?${params.toString()}`,
    config,
  );
}

export interface ConnectionTestResult {
  serverName: string;
  serverVersion: string;
  updatedConfig: ServerConfig;
}

export async function testAndAuthenticateServer(
  config: ServerConfig,
): Promise<ConnectionTestResult> {
  const base = normalizeServerUrl(config.url);
  if (!base || !/^https?:\/\//i.test(base)) {
    throw new Error('请输入以 http:// 或 https:// 开头的完整服务器地址');
  }

  if (config.type === 'subsonic') {
    if (!config.username.trim() || !config.password) {
      throw new Error('请输入 Navidrome / Subsonic 用户名和密码');
    }
    const url = buildSubsonicUrl(config, 'ping.view');
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`服务器返回 HTTP ${res.status}`);
    }
    const data = await res.json();
    const sub = data?.['subsonic-response'];
    if (!sub) {
      throw new Error('响应格式不是标准的 Subsonic API');
    }
    if (sub.status !== 'ok') {
      throw new Error(sub.error?.message || '认证失败，请检查账号密码');
    }
    const serverName = sub.type
      ? String(sub.type).charAt(0).toUpperCase() + String(sub.type).slice(1)
      : 'Subsonic 音乐服';
    const serverVersion = sub.serverVersion || sub.version || SUBSONIC_VERSION;
    return {
      serverName,
      serverVersion,
      updatedConfig: { ...config, url: base, enabled: true },
    };
  }

  // Jellyfin flow
  const infoRes = await fetch(wrapWithProxy(`${base}/System/Info/Public`, config));
  if (!infoRes.ok) {
    throw new Error(`无法连接 Jellyfin 服务器（HTTP ${infoRes.status}）`);
  }
  const info = (await infoRes.json()) as { ServerName?: string; Version?: string };

  let apiKey = config.apiKey?.trim() || '';
  let userId = config.userId?.trim() || '';

  if (apiKey) {
    if (!userId) {
      const usersRes = await fetch(
        wrapWithProxy(`${base}/Users?api_key=${encodeURIComponent(apiKey)}`, config),
        { headers: { 'X-Emby-Authorization': jellyfinAuthHeader(apiKey) } },
      );
      if (!usersRes.ok) {
        throw new Error('API Key 验证失败，请检查密钥是否有效');
      }
      const users = (await usersRes.json()) as Array<{ Id: string; Name: string }>;
      const matchedUser =
        users.find(
          (u) => u.Name.toLowerCase() === config.username.trim().toLowerCase(),
        ) || users[0];
      if (!matchedUser) {
        throw new Error('未在 Jellyfin 中找到可用用户');
      }
      userId = matchedUser.Id;
    }
  } else {
    if (!config.username.trim()) {
      throw new Error('请输入 Jellyfin 用户名和密码（或直接填写 API Key）');
    }
    const authRes = await fetch(
      wrapWithProxy(`${base}/Users/AuthenticateByName`, config),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Emby-Authorization': jellyfinAuthHeader(),
        },
        body: JSON.stringify({
          Username: config.username.trim(),
          Pw: config.password,
        }),
      },
    );
    if (!authRes.ok) {
      throw new Error(`Jellyfin 登录失败（HTTP ${authRes.status}），请检查账号密码`);
    }
    const authData = (await authRes.json()) as {
      AccessToken?: string;
      User?: { Id?: string };
    };
    if (!authData.AccessToken || !authData.User?.Id) {
      throw new Error('Jellyfin 未返回有效的登录令牌');
    }
    apiKey = authData.AccessToken;
    userId = authData.User.Id;
  }

  return {
    serverName: info.ServerName || 'Jellyfin',
    serverVersion: info.Version || '10.x',
    updatedConfig: {
      ...config,
      url: base,
      apiKey,
      userId,
      enabled: true,
    },
  };
}

export async function fetchServerLibraryTracks(
  config: ServerConfig,
  limit = 500,
): Promise<Track[]> {
  if (config.type === 'subsonic') {
    const url = buildSubsonicUrl(config, 'search3.view', {
      query: '',
      songCount: limit,
      albumCount: 0,
      artistCount: 0,
    });
    const res = await fetch(url);
    const data = await res.json();
    let songs: SubsonicSongRaw[] =
      data?.['subsonic-response']?.searchResult3?.song || [];

    // Fallback for legacy Subsonic servers that return empty for blank search3 query
    if (songs.length === 0) {
      const randUrl = buildSubsonicUrl(config, 'getRandomSongs.view', {
        size: Math.min(limit, 500),
      });
      const randRes = await fetch(randUrl);
      const randData = await randRes.json();
      songs = randData?.['subsonic-response']?.randomSongs?.song || [];
    }

    return songs.map((s) => mapSubsonicSong(s, config));
  }

  // Jellyfin
  const base = normalizeServerUrl(config.url);
  if (!config.userId || !config.apiKey) return [];
  const params = new URLSearchParams({
    IncludeItemTypes: 'Audio',
    Recursive: 'true',
    SortBy: 'DateCreated',
    SortOrder: 'Descending',
    Limit: String(limit),
    Fields: 'MediaSources,ProductionYear,AlbumId,Artists,Genres',
    api_key: config.apiKey,
  });
  const res = await fetch(
    wrapWithProxy(`${base}/Users/${config.userId}/Items?${params.toString()}`, config),
    { headers: { 'X-Emby-Authorization': jellyfinAuthHeader(config.apiKey) } },
  );
  if (!res.ok) throw new Error(`拉取 Jellyfin 曲库失败（HTTP ${res.status}）`);
  const data = (await res.json()) as { Items?: JellyfinItemRaw[] };
  return (data.Items || []).map((item) => mapJellyfinSong(item, config));
}

export async function searchServerTracks(
  config: ServerConfig,
  query: string,
): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed || !config.enabled) return [];

  if (config.type === 'subsonic') {
    const url = buildSubsonicUrl(config, 'search3.view', {
      query: trimmed,
      songCount: 60,
      albumCount: 0,
      artistCount: 0,
    });
    const res = await fetch(url);
    const data = await res.json();
    const songs: SubsonicSongRaw[] =
      data?.['subsonic-response']?.searchResult3?.song || [];
    return songs.map((s) => mapSubsonicSong(s, config));
  }

  const base = normalizeServerUrl(config.url);
  if (!config.userId || !config.apiKey) return [];
  const params = new URLSearchParams({
    IncludeItemTypes: 'Audio',
    Recursive: 'true',
    SearchTerm: trimmed,
    Limit: '60',
    Fields: 'MediaSources,ProductionYear,AlbumId,Artists',
    api_key: config.apiKey,
  });
  const res = await fetch(
    wrapWithProxy(`${base}/Users/${config.userId}/Items?${params.toString()}`, config),
    { headers: { 'X-Emby-Authorization': jellyfinAuthHeader(config.apiKey) } },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as { Items?: JellyfinItemRaw[] };
  return (data.Items || []).map((item) => mapJellyfinSong(item, config));
}

export async function fetchServerPlaylists(
  config: ServerConfig,
): Promise<ServerPlaylist[]> {
  if (!config.enabled) return [];

  if (config.type === 'subsonic') {
    const url = buildSubsonicUrl(config, 'getPlaylists.view');
    const res = await fetch(url);
    const data = await res.json();
    const list: Array<{
      id: string;
      name: string;
      songCount?: number;
      duration?: number;
      coverArt?: string;
    }> = data?.['subsonic-response']?.playlists?.playlist || [];
    return list.map((p) => ({
      id: p.id,
      name: p.name,
      songCount: p.songCount || 0,
      duration: p.duration,
      coverUrl: p.coverArt ? getCoverArtUrl(config, p.coverArt, 400) : undefined,
      serverType: 'subsonic',
    }));
  }

  const base = normalizeServerUrl(config.url);
  if (!config.userId || !config.apiKey) return [];
  const params = new URLSearchParams({
    IncludeItemTypes: 'Playlist',
    Recursive: 'true',
    Fields: 'ChildCount',
    api_key: config.apiKey,
  });
  const res = await fetch(
    wrapWithProxy(`${base}/Users/${config.userId}/Items?${params.toString()}`, config),
    { headers: { 'X-Emby-Authorization': jellyfinAuthHeader(config.apiKey) } },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    Items?: Array<{ Id: string; Name: string; ChildCount?: number }>;
  };
  return (data.Items || []).map((p) => ({
    id: p.Id,
    name: p.Name,
    songCount: p.ChildCount || 0,
    coverUrl: getCoverArtUrl(config, p.Id, 400),
    serverType: 'jellyfin',
  }));
}

export async function fetchServerPlaylistTracks(
  config: ServerConfig,
  playlistId: string,
): Promise<Track[]> {
  if (config.type === 'subsonic') {
    const url = buildSubsonicUrl(config, 'getPlaylist.view', { id: playlistId });
    const res = await fetch(url);
    const data = await res.json();
    const entries: SubsonicSongRaw[] =
      data?.['subsonic-response']?.playlist?.entry || [];
    return entries.map((s) => mapSubsonicSong(s, config));
  }

  const base = normalizeServerUrl(config.url);
  if (!config.userId || !config.apiKey) return [];
  const params = new URLSearchParams({
    UserId: config.userId,
    Fields: 'MediaSources,ProductionYear,AlbumId,Artists',
    api_key: config.apiKey,
  });
  const res = await fetch(
    wrapWithProxy(`${base}/Playlists/${playlistId}/Items?${params.toString()}`, config),
    { headers: { 'X-Emby-Authorization': jellyfinAuthHeader(config.apiKey) } },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as { Items?: JellyfinItemRaw[] };
  return (data.Items || []).map((item) => mapJellyfinSong(item, config));
}

export async function fetchServerLyrics(
  config: ServerConfig,
  track: Track,
): Promise<LyricLine[]> {
  if (!config.enabled || !track.serverTrackId) return [];

  try {
    if (config.type === 'subsonic') {
      // OpenSubsonic synced lyrics endpoint
      const syncedUrl = buildSubsonicUrl(config, 'getLyricsBySongId.view', {
        id: track.serverTrackId,
      });
      const res = await fetch(syncedUrl);
      if (res.ok) {
        const data = await res.json();
        const structured =
          data?.['subsonic-response']?.lyricsList?.structuredLyrics?.[0];
        if (structured?.line && Array.isArray(structured.line)) {
          return structured.line
            .map((l: { start?: number; value?: string }) => ({
              time: typeof l.start === 'number' ? l.start / 1000 : -1,
              text: l.value || '',
            }))
            .filter((l: LyricLine) => l.text.trim().length > 0);
        }
      }

      // Legacy Subsonic getLyrics fallback
      const legacyUrl = buildSubsonicUrl(config, 'getLyrics.view', {
        artist: track.artist,
        title: track.title,
      });
      const legacyRes = await fetch(legacyUrl);
      if (legacyRes.ok) {
        const legacyData = await legacyRes.json();
        const text = legacyData?.['subsonic-response']?.lyrics?.value;
        if (typeof text === 'string' && text.trim()) {
          return parseLrc(text);
        }
      }
      return [];
    }

    // Jellyfin 10.9+ native lyrics endpoint
    const base = normalizeServerUrl(config.url);
    if (!config.apiKey) return [];
    const res = await fetch(
      wrapWithProxy(
        `${base}/Audio/${encodeURIComponent(track.serverTrackId)}/Lyrics?api_key=${encodeURIComponent(config.apiKey)}`,
        config,
      ),
      { headers: { 'X-Emby-Authorization': jellyfinAuthHeader(config.apiKey) } },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      Lyrics?: Array<{ Start?: number; Text?: string }>;
    };
    if (!Array.isArray(data.Lyrics)) return [];
    return data.Lyrics.map((l) => ({
      time: typeof l.Start === 'number' ? l.Start / 10_000_000 : -1,
      text: l.Text || '',
    })).filter((l) => l.text.trim().length > 0);
  } catch {
    return [];
  }
}

export async function reportServerScrobble(
  config: ServerConfig,
  serverTrackId: string,
): Promise<void> {
  if (!config.enabled || config.type !== 'subsonic') return;
  try {
    const url = buildSubsonicUrl(config, 'scrobble.view', {
      id: serverTrackId,
      submission: 'true',
    });
    await fetch(url);
  } catch {
    // non-critical
  }
}
