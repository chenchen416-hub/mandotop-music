import type {
  CloudLibraryConfig,
  CloudManifest,
  CloudManifestTrack,
  LyricLine,
  Track,
} from '../types/music';
import { parseLrc } from '../utils/lyrics';

const FALLBACK_PALETTES: [string, string, string][] = [
  ['#1d4e89', '#00b2ca', '#102542'],
  ['#6d28d9', '#ec4899', '#160f29'],
  ['#be185d', '#f59e0b', '#26101b'],
  ['#0f766e', '#38bdf8', '#0a1f22'],
  ['#92400e', '#fbbf24', '#1f150c'],
  ['#334155', '#818cf8', '#0f172a'],
];

function paletteFromSeed(seed: string): [string, string, string] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return FALLBACK_PALETTES[h % FALLBACK_PALETTES.length];
}

/**
 * Normalizes a user-supplied cloud library base URL (Cloudflare R2, OSS, COS, Nginx, etc.).
 * Accepts either the bucket root URL (https://pub-xxx.r2.dev) or a direct library.json URL.
 */
export function normalizeCloudBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('请填写云端曲库网址（例如 https://pub-xxxx.r2.dev）');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('云端曲库网址格式无效，请以 https:// 开头');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('仅支持 https:// 或 http:// 协议的云端曲库网址');
  }

  const cleanPath = parsed.pathname
    .replace(/\/library\.json$/i, '')
    .replace(/\/+$/, '');

  return `${parsed.origin}${cleanPath}`;
}

/**
 * Domestic object storage default domains (Tencent COS / Aliyun OSS created since 2024)
 * force `Content-Disposition: attachment`, which blocks direct HTML5 <audio> playback on iOS Safari.
 * Fetching the file via CORS Fetch API into a local audio/mp4 Blob bypasses that restriction cleanly
 * without requiring a custom domain or ICP filing.
 */
export function requiresBlobAudioFetch(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.myqcloud.com') || host.endsWith('.aliyuncs.com');
  } catch {
    return false;
  }
}

/**
 * Resolves a relative manifest asset path (e.g. "audio/pc-abc.m4a") against the cloud base URL.
 */
export function resolveCloudAssetUrl(
  baseUrl: string,
  relPath: string,
  accessToken?: string,
): string {
  const normalizedBase = normalizeCloudBaseUrl(baseUrl);
  const raw = relPath.trim();
  let fullUrl: string;

  if (/^https?:\/\//i.test(raw)) {
    fullUrl = raw;
  } else {
    const encodedPath = raw
      .replace(/^\/+/, '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    fullUrl = `${normalizedBase}/${encodedPath}`;
  }

  const token = accessToken?.trim();
  if (token) {
    const sep = fullUrl.includes('?') ? '&' : '?';
    fullUrl = `${fullUrl}${sep}token=${encodeURIComponent(token)}`;
  }

  return fullUrl;
}

export interface ParsedCloudLibrary {
  baseUrl: string;
  name: string;
  audioProfile?: string;
  generatedAt?: string;
  tracks: Track[];
}

export function parseCloudManifest(
  raw: unknown,
  baseUrl: string,
  accessToken?: string,
): ParsedCloudLibrary {
  if (!raw || typeof raw !== 'object') {
    throw new Error('云端 library.json 格式无效');
  }

  const manifest = raw as Partial<CloudManifest>;
  if (!Array.isArray(manifest.tracks)) {
    throw new Error('library.json 中缺少 tracks 歌曲数组');
  }

  const normalizedBase = normalizeCloudBaseUrl(baseUrl);
  const tracks: Track[] = [];

  for (const item of manifest.tracks as CloudManifestTrack[]) {
    if (!item || !item.id || !item.audioPath) continue;
    const title = String(item.title || '未知曲目').trim();
    const artist = String(item.artist || '未知歌手').trim();
    const album = String(item.album || '云端曲库').trim();
    const year =
      typeof item.year === 'number' && item.year >= 1950 && item.year <= 2035
        ? item.year
        : 2024;
    const palette: [string, string, string] =
      Array.isArray(item.palette) && item.palette.length === 3
        ? [item.palette[0], item.palette[1], item.palette[2]]
        : paletteFromSeed(`${artist}-${album}`);

    const cloudStreamUrl = resolveCloudAssetUrl(
      normalizedBase,
      item.audioPath,
      accessToken,
    );
    const coverUrl = item.coverPath
      ? resolveCloudAssetUrl(normalizedBase, item.coverPath, accessToken)
      : undefined;
    const cloudLyricsUrl = item.lyricsPath
      ? resolveCloudAssetUrl(normalizedBase, item.lyricsPath, accessToken)
      : undefined;

    tracks.push({
      id: `cloud-${item.id}`,
      title,
      artist,
      album,
      year,
      duration: typeof item.duration === 'number' && item.duration > 0 ? item.duration : undefined,
      genres: ['流行金曲'],
      palette,
      coverUrl,
      coverMimeType: item.coverMimeType || (coverUrl ? 'image/jpeg' : undefined),
      source: 'cloud',
      cloudStreamUrl,
      cloudLyricsUrl,
      serverFormat: item.format || 'AAC 256k',
      hasLyrics: Boolean(cloudLyricsUrl),
    });
  }

  tracks.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));

  return {
    baseUrl: normalizedBase,
    name: manifest.name?.trim() || '云端曲库',
    audioProfile: manifest.audioProfile,
    generatedAt: manifest.generatedAt,
    tracks,
  };
}

export async function fetchCloudLibrary(
  config: CloudLibraryConfig,
): Promise<ParsedCloudLibrary> {
  const normalizedBase = normalizeCloudBaseUrl(config.baseUrl);
  const manifestUrl = resolveCloudAssetUrl(
    normalizedBase,
    'library.json',
    config.accessToken,
  );

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(manifestUrl, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`拉取 library.json 失败（HTTP ${res.status}）`);
    }
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    if (!text.trim().startsWith('{') && contentType.includes('text/html')) {
      throw new Error('目标地址返回了网页而非 library.json，请检查云曲库根目录是否正确');
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('library.json 内容无法解析，请确认已完整上传 cloud-bundle 文件夹');
    }
    return parseCloudManifest(data, normalizedBase, config.accessToken);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('连接云端曲库超时，请检查网络或云存储域名是否可访问');
    }
    if (err instanceof TypeError) {
      throw new Error(
        '浏览器无法读取云端曲库（多为未配置 CORS 跨域规则或网络不可达，请在 R2/OSS 中允许 GET/HEAD 跨域）',
      );
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function fetchCloudLyrics(url: string): Promise<LyricLine[]> {
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const text = await res.text();
    return text ? parseLrc(text) : [];
  } catch {
    return [];
  }
}
