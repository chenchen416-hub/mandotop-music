import type { Track } from '../types/music';

interface ITunesResultItem {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  trackViewUrl?: string;
}

export interface ITunesEnrichment {
  coverUrl?: string;
  previewUrl?: string;
  duration?: number;
  appleMusicUrl?: string;
}

const CACHE_STORAGE_KEY = 'mandotop_itunes_cache_v1';

const memoryCache = new Map<string, ITunesEnrichment>();
const inFlight = new Map<string, Promise<ITunesEnrichment | null>>();

function loadCacheOnce() {
  if (memoryCache.size > 0 || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, ITunesEnrichment>;
    for (const [k, v] of Object.entries(parsed)) {
      memoryCache.set(k, v);
    }
  } catch {
    // ignore corrupted cache
  }
}

function persistCache() {
  if (typeof localStorage === 'undefined') return;
  try {
    const obj: Record<string, ITunesEnrichment> = {};
    for (const [k, v] of memoryCache.entries()) {
      obj[k] = v;
    }
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // quota full
  }
}

function upgradeArtwork(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/100x100bb/i, '600x600bb').replace(/^http:\/\//i, 'https://');
}

function normalizeStr(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s\-_'".,!?()（）【】[\]&/·•]/g, '')
    .replace(/live|remix|伴奏|纯音乐|翻唱|dj/g, '');
}

/**
 * JSONP fallback for browsers/networks where Apple iTunes API CORS headers are strict.
 */
function fetchITunesJsonp(params: URLSearchParams): Promise<ITunesResultItem[]> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('No document for JSONP'));
      return;
    }
    const cbName = `__itunes_cb_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    params.set('callback', cbName);
    const script = document.createElement('script');
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('iTunes JSONP timeout'));
    }, 8000);

    const cleanup = () => {
      window.clearTimeout(timeout);
      delete (window as unknown as Record<string, unknown>)[cbName];
      script.remove();
    };

    (window as unknown as Record<string, unknown>)[cbName] = (data: {
      results?: ITunesResultItem[];
    }) => {
      cleanup();
      resolve(data?.results ?? []);
    };

    script.onerror = () => {
      cleanup();
      reject(new Error('iTunes JSONP network error'));
    };

    script.src = `https://itunes.apple.com/search?${params.toString()}`;
    document.head.appendChild(script);
  });
}

async function queryITunes(term: string, limit = 6): Promise<ITunesResultItem[]> {
  const cnParams = new URLSearchParams({
    term,
    media: 'music',
    entity: 'song',
    country: 'CN',
    lang: 'zh_cn',
    limit: String(limit),
  });

  // Prefer JSONP in browser to avoid CORS console errors when Apple returns 429 or omits headers
  if (typeof document !== 'undefined') {
    try {
      const items = await fetchITunesJsonp(new URLSearchParams(cnParams));
      if (items.length > 0) return items;
    } catch {
      // fall through to TW storefront
    }
    const twParams = new URLSearchParams({
      term,
      media: 'music',
      entity: 'song',
      country: 'TW',
      lang: 'zh_tw',
      limit: String(limit),
    });
    try {
      return await fetchITunesJsonp(twParams);
    } catch {
      return [];
    }
  }

  try {
    const res = await fetch(`https://itunes.apple.com/search?${cnParams.toString()}`);
    if (res.ok) {
      const json = (await res.json()) as { results?: ITunesResultItem[] };
      return json.results ?? [];
    }
  } catch {
    return [];
  }
  return [];
}

function pickBestMatch(
  items: ITunesResultItem[],
  title: string,
  artist: string,
  album?: string,
): ITunesResultItem | null {
  if (items.length === 0) return null;
  const targetTitle = normalizeStr(title);
  const primaryArtist = normalizeStr(artist.split('&')[0]);
  const targetAlbum = album ? normalizeStr(album) : '';

  let best: ITunesResultItem | null = null;
  let bestScore = -1;

  for (const item of items) {
    let score = 0;
    const t = normalizeStr(item.trackName || '');
    const a = normalizeStr(item.artistName || '');
    const c = normalizeStr(item.collectionName || '');
    if (t === targetTitle) score += 70;
    else if (t.includes(targetTitle) || targetTitle.includes(t)) score += 38;
    else continue; // Require title relevance to prevent mismatched album covers

    if (a.includes(primaryArtist) || primaryArtist.includes(a)) score += 35;
    if (targetAlbum && c && (c.includes(targetAlbum) || targetAlbum.includes(c))) {
      score += 18;
    }
    if (item.previewUrl) score += 10;
    if (/karaoke|伴奏|翻唱|cover|instrumental/i.test(item.trackName || '')) {
      score -= 60;
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore >= 40 ? best : null;
}

export function getCachedITunes(trackId: string): ITunesEnrichment | undefined {
  loadCacheOnce();
  return memoryCache.get(trackId);
}

export async function enrichTrackFromITunes(
  track: Track,
): Promise<ITunesEnrichment | null> {
  loadCacheOnce();
  const cached = memoryCache.get(track.id);
  if (cached && cached.coverUrl && cached.previewUrl) {
    return cached;
  }

  const existing = inFlight.get(track.id);
  if (existing) return existing;

  const task = (async () => {
    const query = track.searchHint || `${track.title} ${track.artist.split('&')[0].trim()}`;
    const results = await queryITunes(query, 8);
    const best = pickBestMatch(results, track.title, track.artist, track.album);
    if (!best) return null;

    const enrichment: ITunesEnrichment = {
      coverUrl: upgradeArtwork(best.artworkUrl100),
      previewUrl: best.previewUrl,
      duration: best.trackTimeMillis ? Math.round(best.trackTimeMillis / 1000) : undefined,
      appleMusicUrl: best.trackViewUrl,
    };
    memoryCache.set(track.id, enrichment);
    persistCache();
    return enrichment;
  })().finally(() => {
    inFlight.delete(track.id);
  });

  inFlight.set(track.id, task);
  return task;
}

export async function searchITunesMandopop(query: string): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const results = await queryITunes(trimmed, 15);
  return results.map((item) => {
    const year = item.releaseDate ? Number(item.releaseDate.slice(0, 4)) || 2024 : 2024;
    return {
      id: `itunes-${item.trackId}`,
      title: item.trackName,
      artist: item.artistName,
      album: item.collectionName || '单曲',
      year,
      genres: ['流行金曲'],
      duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30,
      palette: ['#be185d', '#3b82f6', '#111827'],
      coverUrl: upgradeArtwork(item.artworkUrl100),
      previewUrl: item.previewUrl,
      appleMusicUrl: item.trackViewUrl,
      source: 'itunes',
    };
  });
}
