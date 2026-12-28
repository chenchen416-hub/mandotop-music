import type { Track } from '../types/music';
import { normalizeMatchKey } from './matcher';

export interface Listen1RawTrack {
  id?: string;
  title?: string;
  name?: string;
  artist?: string;
  singer?: string;
  album?: string;
  img_url?: string;
  cover?: string;
}

export interface Listen1RawPlaylist {
  info?: {
    id?: string;
    title?: string;
    cover_img_url?: string;
  };
  title?: string;
  name?: string;
  tracks?: Listen1RawTrack[];
}

export interface ImportedPlaylistDraft {
  name: string;
  tracks: Track[];
}

export interface ParsedListen1Result {
  playlists: ImportedPlaylistDraft[];
  totalTracks: number;
}

const IMPORTED_PALETTES: [string, string, string][] = [
  ['#be185d', '#6366f1', '#141126'],
  ['#0f766e', '#0ea5e9', '#0b1d26'],
  ['#b45309', '#ec4899', '#1f1218'],
  ['#4338ca', '#2dd4bf', '#101428'],
  ['#9f1239', '#f59e0b', '#1e1014'],
];

function stableHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function pickPalette(seed: string): [string, string, string] {
  let sum = 0;
  for (let i = 0; i < seed.length; i++) sum += seed.charCodeAt(i);
  return IMPORTED_PALETTES[sum % IMPORTED_PALETTES.length];
}

function sanitizeCoverUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^http:\/\//i, 'https://');
  }
  return undefined;
}

function toTrack(raw: Listen1RawTrack): Track | null {
  const title = (raw.title || raw.name || '').trim();
  if (!title) return null;
  const artist = (raw.artist || raw.singer || '未知歌手').trim() || '未知歌手';
  const album = (raw.album || 'Listen 1 导入歌单').trim() || 'Listen 1 导入歌单';

  const key = normalizeMatchKey(`${title}-${artist}`) || `${title}-${artist}`;
  const id = `l1-${stableHash(key)}`;

  return {
    id,
    title,
    artist,
    album,
    year: new Date().getFullYear(),
    genres: ['流行金曲'],
    palette: pickPalette(`${artist}-${album}`),
    coverUrl: sanitizeCoverUrl(raw.img_url || raw.cover),
    source: 'curated',
    note: '从 Listen 1 歌单备份导入',
  };
}

function extractPlaylistDraft(
  raw: Listen1RawPlaylist,
  fallbackName: string,
): ImportedPlaylistDraft | null {
  if (!raw || !Array.isArray(raw.tracks)) return null;
  const name = (raw.info?.title || raw.title || raw.name || fallbackName).trim();
  const seen = new Set<string>();
  const tracks: Track[] = [];

  for (const item of raw.tracks) {
    if (!item || typeof item !== 'object') continue;
    const t = toTrack(item);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    tracks.push(t);
  }

  if (tracks.length === 0) return null;
  return { name: name || fallbackName, tracks };
}

/**
 * Parses Listen 1 backup JSON files (Chrome extension, Desktop, and Mobile exports).
 * Only imports playlist structure and track metadata (never third-party scraping streams).
 */
export function parseListen1Backup(jsonText: string): ParsedListen1Result {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('JSON 文件格式无效，请确认是从 Listen 1 导出的 .json 备份文件');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('文件内容为空或格式不受支持');
  }

  const playlists: ImportedPlaylistDraft[] = [];
  const consumedKeys = new Set<string>();

  // Case 1: Array of playlists directly
  if (Array.isArray(parsed)) {
    parsed.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        const draft = extractPlaylistDraft(
          item as Listen1RawPlaylist,
          `Listen 1 歌单 ${idx + 1}`,
        );
        if (draft) playlists.push(draft);
      }
    });
  } else {
    const obj = parsed as Record<string, unknown>;

    // Case 2: Single playlist object `{ info, tracks }` or `{ title, tracks }`
    if (Array.isArray(obj.tracks)) {
      const single = extractPlaylistDraft(
        obj as unknown as Listen1RawPlaylist,
        'Listen 1 导入歌单',
      );
      if (single) playlists.push(single);
    }

    // Case 3: Standard Listen 1 full backup `{ playerlists: [...], favoriteplayerlists: [...], myplaylist_xxx: {...} }`
    const idLists: string[] = [];
    for (const listKey of ['playerlists', 'favoriteplayerlists']) {
      const val = obj[listKey];
      if (Array.isArray(val)) {
        for (const id of val) {
          if (typeof id === 'string') idLists.push(id);
        }
      }
    }

    for (const pid of idLists) {
      if (consumedKeys.has(pid)) continue;
      consumedKeys.add(pid);
      const entry = obj[pid];
      if (entry && typeof entry === 'object') {
        const draft = extractPlaylistDraft(
          entry as Listen1RawPlaylist,
          `Listen 1 歌单 (${pid.slice(-4)})`,
        );
        if (draft) playlists.push(draft);
      }
    }

    // Case 4: Mobile / variant keys (`myplaylists`, `playlists`, or any root key holding `{ info, tracks }`)
    for (const arrKey of ['myplaylists', 'favoriteplaylists', 'playlists']) {
      const val = obj[arrKey];
      if (Array.isArray(val)) {
        val.forEach((item, idx) => {
          if (item && typeof item === 'object') {
            const draft = extractPlaylistDraft(
              item as Listen1RawPlaylist,
              `Listen 1 歌单 ${idx + 1}`,
            );
            if (draft) playlists.push(draft);
          }
        });
      }
    }

    for (const [k, v] of Object.entries(obj)) {
      if (consumedKeys.has(k) || !v || typeof v !== 'object' || Array.isArray(v)) {
        continue;
      }
      if (Array.isArray((v as Listen1RawPlaylist).tracks)) {
        const draft = extractPlaylistDraft(
          v as Listen1RawPlaylist,
          `Listen 1 歌单 (${k.slice(-4)})`,
        );
        if (draft) playlists.push(draft);
      }
    }
  }

  if (playlists.length === 0) {
    throw new Error(
      '未在 JSON 中找到有效的 Listen 1 歌单（请确认在 Listen 1 设置中点击「导出备份到文件」）',
    );
  }

  const totalTracks = playlists.reduce((sum, pl) => sum + pl.tracks.length, 0);
  return { playlists, totalTracks };
}
