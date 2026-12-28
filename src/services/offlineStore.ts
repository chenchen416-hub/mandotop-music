import type { OfflineAudioRecord, Track } from '../types/music';

const DB_NAME = 'mandotop_offline_audio_v1';
const DB_VERSION = 1;
const STORE_NAME = 'audio_blobs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveOfflineAudio(record: OfflineAudioRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save audio'));
  });
}

export async function getOfflineAudio(id: string): Promise<OfflineAudioRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as OfflineAudioRecord) || null);
    req.onerror = () => reject(req.error || new Error('Failed to read audio'));
  });
}

export async function deleteOfflineAudio(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to delete audio'));
  });
}

export async function clearAllOfflineAudio(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to clear audio'));
  });
}

export async function listOfflineAudioMeta(): Promise<Omit<OfflineAudioRecord, 'blob'>[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = (req.result as OfflineAudioRecord[]) || [];
      resolve(
        items
          .map(({ blob: _blob, ...meta }) => meta)
          .sort((a, b) => b.savedAt - a.savedAt),
      );
    };
    req.onerror = () => reject(req.error || new Error('Failed to list offline audio'));
  });
}

/**
 * Parses filenames like "周杰伦 - 青花瓷.flac" or "01. 稻香 - 周杰伦.mp3"
 */
export function parseAudioFileName(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/^\d+[\s.\-_]+/, '').trim();
  const parts = base.split(/\s*[-–—]\s*/);
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || '本地歌手',
      title: parts.slice(1).join(' - ').trim() || base,
    };
  }
  return {
    title: base || '未知曲目',
    artist: '本地音频',
  };
}

function probeDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const done = (dur: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(dur) ? Math.round(dur) : 0);
    };
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(0);
    audio.src = url;
  });
}

export async function importLocalAudioFiles(files: FileList | File[]): Promise<Track[]> {
  const created: Track[] = [];
  const fileArray = Array.from(files);

  for (const file of fileArray) {
    const { title, artist } = parseAudioFileName(file.name);
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const duration = await probeDuration(file);
    const record: OfflineAudioRecord = {
      id,
      title,
      artist,
      album: '本地导入曲库',
      year: new Date().getFullYear(),
      duration,
      mimeType: file.type || 'audio/mpeg',
      size: file.size,
      savedAt: Date.now(),
      isLocalImport: true,
      blob: file,
    };
    await saveOfflineAudio(record);
    created.push({
      id,
      title,
      artist,
      album: '本地导入曲库',
      year: record.year,
      genres: ['流行金曲'],
      duration: duration || undefined,
      palette: ['#0f766e', '#38bdf8', '#0c1926'],
      source: 'local',
      offlineCached: true,
      localFileId: id,
    });
  }

  return created;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
