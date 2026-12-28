export type EraId = '2006-2010' | '2011-2015' | '2016-2020' | '2021-2026';

export type GenreTag =
  | '流行金曲'
  | 'R&B / 中国风'
  | '摇滚 / 乐队'
  | '抒情 / 治愈'
  | '民谣 / 文艺'
  | '影视金曲';

export type TrackSource =
  | 'curated'
  | 'subsonic'
  | 'jellyfin'
  | 'cloud'
  | 'pc'
  | 'local'
  | 'itunes';

export type ServerType = 'subsonic' | 'jellyfin';

export type MaxBitRate = 0 | 320 | 192 | 128;

export type RepeatMode = 'all' | 'one' | 'off';

export interface LyricLine {
  time: number; // seconds, -1 for unsynced plain lines
  text: string;
}

export interface Track {
  id: string;
  rank?: number;
  title: string;
  artist: string;
  album: string;
  year: number;
  era?: EraId;
  genres: GenreTag[];
  note?: string;
  duration?: number;
  palette: [string, string, string];
  coverUrl?: string;
  coverMimeType?: string;
  source: TrackSource;
  // Private server fields (Navidrome / Subsonic / Jellyfin)
  serverTrackId?: string;
  serverType?: ServerType;
  serverFormat?: string;
  serverBitRate?: number;
  serverCoverId?: string;
  // Built-in Windows PC local music directory stream
  pcTrackId?: string;
  // Cloud static library stream (Cloudflare R2 / OSS / COS / Nginx)
  cloudStreamUrl?: string;
  cloudLyricsUrl?: string;
  hasLyrics?: boolean;
  // Official Apple preview / links
  previewUrl?: string;
  appleMusicUrl?: string;
  // Local & offline
  offlineCached?: boolean;
  localFileId?: string;
  searchHint?: string;
}

export interface CuratedPlaylist {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  gradient: [string, string];
  badge: string;
  filter: (tracks: Track[]) => Track[];
}

export interface UserPlaylist {
  id: string;
  name: string;
  createdAt: number;
  trackIds: string[];
}

export interface ServerConfig {
  enabled: boolean;
  type: ServerType;
  url: string;
  username: string;
  password: string;
  // Jellyfin token/userId cached after login, or manual API Key
  apiKey?: string;
  userId?: string;
  // Subsonic auth mode
  legacyAuth?: boolean;
  // Network & Audio options
  useProxy: boolean;
  customProxyUrl: string;
  maxBitRate: MaxBitRate;
}

export interface ServerPlaylist {
  id: string;
  name: string;
  songCount: number;
  duration?: number;
  coverUrl?: string;
  serverType: ServerType;
}

export interface ServerConnectionStatus {
  state: 'idle' | 'connecting' | 'connected' | 'error';
  serverName?: string;
  serverVersion?: string;
  totalTracks?: number;
  matchedTopCount?: number;
  lastSyncAt?: number;
  errorMessage?: string;
}

export interface CloudLibraryConfig {
  enabled: boolean;
  baseUrl: string;
  accessToken?: string;
}

export interface CloudLibraryStatus {
  state: 'idle' | 'connecting' | 'connected' | 'error';
  libraryName?: string;
  audioProfile?: string;
  totalTracks?: number;
  matchedTopCount?: number;
  lastSyncAt?: number;
  errorMessage?: string;
}

export interface CloudManifestTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  year?: number;
  duration?: number;
  format?: string;
  audioPath: string;
  coverPath?: string;
  coverMimeType?: string;
  lyricsPath?: string;
  size?: number;
  palette?: [string, string, string];
}

export interface CloudManifest {
  version: number;
  generatedAt?: string;
  name?: string;
  audioProfile?: string;
  totalTracks?: number;
  totalBytes?: number;
  tracks: CloudManifestTrack[];
}

export interface OfflineAudioRecord {
  id: string; // matches track.id or local:<uuid>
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
  blob: Blob;
}
