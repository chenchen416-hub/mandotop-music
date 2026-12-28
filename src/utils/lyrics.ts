import type { LyricLine } from '../types/music';

const TIME_TAG_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Parses standard LRC synced lyrics or plain multiline text into sorted LyricLine[].
 */
export function parseLrc(raw: string): LyricLine[] {
  if (!raw || !raw.trim()) return [];
  const lines = raw.split(/\r?\n/);
  const synced: LyricLine[] = [];
  const plain: LyricLine[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip LRC metadata tags like [ti:...], [ar:...], [al:...], [by:...]
    if (/^\[(ti|ar|al|by|offset|re|ve):/i.test(trimmed)) continue;

    TIME_TAG_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIME_TAG_RE.exec(trimmed)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] || '0';
      const frac =
        fracRaw.length === 3
          ? Number(fracRaw) / 1000
          : fracRaw.length === 2
            ? Number(fracRaw) / 100
            : Number(fracRaw) / 10;
      timestamps.push(mins * 60 + secs + frac);
    }

    const text = trimmed.replace(TIME_TAG_RE, '').trim();
    if (timestamps.length > 0) {
      if (text) {
        for (const t of timestamps) {
          synced.push({ time: t, text });
        }
      }
    } else if (text) {
      plain.push({ time: -1, text });
    }
  }

  if (synced.length > 0) {
    synced.sort((a, b) => a.time - b.time);
    return synced;
  }
  return plain;
}

export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0 || lines[0].time < 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= currentTime + 0.25) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}
