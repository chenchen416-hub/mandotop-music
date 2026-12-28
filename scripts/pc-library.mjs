import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const AUDIO_EXT_MIME = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
};

const PALETTES = [
  ['#1d4e89', '#00b2ca', '#102542'],
  ['#6d28d9', '#ec4899', '#160f29'],
  ['#be185d', '#f59e0b', '#26101b'],
  ['#0f766e', '#38bdf8', '#0a1f22'],
  ['#92400e', '#fbbf24', '#1f150c'],
  ['#334155', '#818cf8', '#0f172a'],
];

function paletteFromSeed(seed) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

function decodeId3Text(buf) {
  if (!buf || buf.length < 2) return '';
  const enc = buf[0];
  const data = buf.subarray(1);
  try {
    if (enc === 0) {
      return data.toString('latin1').replace(/\0/g, '').trim();
    }
    if (enc === 3) {
      return data.toString('utf8').replace(/\0/g, '').trim();
    }
    if (enc === 1 || enc === 2) {
      // UTF-16 with or without BOM
      let start = 0;
      let isBE = enc === 2;
      if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) {
        start = 2;
        isBE = false;
      } else if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
        start = 2;
        isBE = true;
      }
      const slice = Buffer.from(data.subarray(start));
      if (isBE) {
        for (let i = 0; i + 1 < slice.length; i += 2) {
          const tmp = slice[i];
          slice[i] = slice[i + 1];
          slice[i + 1] = tmp;
        }
      }
      return slice.toString('utf16le').replace(/\0/g, '').trim();
    }
  } catch {
    return '';
  }
  return '';
}

const JUNK_TAG_RE = /^(kuwo|kugou|qqmusic|netease|unknown|未知|www\..+)$/i;

function cleanTagText(raw, isTitle = false) {
  if (!raw) return '';
  let s = raw.trim();
  if (!s || JUNK_TAG_RE.test(s)) return '';
  if (isTitle) {
    s = s.replace(/^[A-Z]{2,6}__\d{1,3}\s*/i, '').replace(/^\d{1,2}\.\s*/, '').trim();
  }
  return JUNK_TAG_RE.test(s) ? '' : s;
}

function detectImageMime(buf, declaredMime = '') {
  if (buf && buf.length >= 4) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.length >= 12 && buf.toString('ascii', 8, 12) === 'WEBP') {
      return 'image/webp';
    }
  }
  const lower = declaredMime.toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (lower.startsWith('image/')) return lower;
  return 'image/jpeg';
}

function parseId3v2Frames(body, verMajor, baseFileOffset) {
  const tags = {};
  let offset = 0;
  while (offset + 10 <= body.length) {
    const frameId = body.toString('ascii', offset, offset + 4);
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      verMajor === 4
        ? ((body[offset + 4] & 0x7f) << 21) |
          ((body[offset + 5] & 0x7f) << 14) |
          ((body[offset + 6] & 0x7f) << 7) |
          (body[offset + 7] & 0x7f)
        : body.readUInt32BE(offset + 4);

    if (frameSize <= 0 || offset + 10 + frameSize > body.length) break;
    const payloadStart = offset + 10;
    const payload = body.subarray(payloadStart, payloadStart + frameSize);

    if (frameId === 'TIT2') {
      const v = cleanTagText(decodeId3Text(payload), true);
      if (v) tags.title = v;
    } else if (frameId === 'TPE1') {
      const v = cleanTagText(decodeId3Text(payload));
      if (v) tags.artist = v;
    } else if (frameId === 'TALB') {
      const v = cleanTagText(decodeId3Text(payload));
      if (v && !/试听小屋/.test(v)) tags.album = v;
    } else if (frameId === 'TYER' || frameId === 'TDRC') {
      const y = Number(decodeId3Text(payload).slice(0, 4));
      if (y >= 1950 && y <= 2035) tags.year = y;
    } else if (frameId === 'USLT' && payload.length > 5) {
      const enc = payload[0];
      let p = 4; // skip encoding + 3-byte language
      if (enc === 1 || enc === 2) {
        while (p + 1 < payload.length && !(payload[p] === 0 && payload[p + 1] === 0)) p += 2;
        p += 2;
      } else {
        while (p < payload.length && payload[p] !== 0) p += 1;
        p += 1;
      }
      if (p < payload.length) {
        const lyr = decodeId3Text(Buffer.concat([Buffer.from([enc]), payload.subarray(p)]));
        if (lyr) tags.embeddedLyrics = lyr;
      }
    } else if (frameId === 'APIC' && payload.length > 16) {
      const enc = payload[0];
      let p = 1;
      while (p < payload.length && payload[p] !== 0) p += 1;
      const mimeRaw = payload.toString('ascii', 1, p).trim();
      p += 1; // skip null
      if (p < payload.length && mimeRaw !== '-->') {
        const picType = payload[p];
        p += 1;
        if (enc === 1 || enc === 2) {
          while (p + 1 < payload.length && !(payload[p] === 0 && payload[p + 1] === 0)) p += 2;
          p += 2;
        } else {
          while (p < payload.length && payload[p] !== 0) p += 1;
          p += 1;
        }
        const dataLen = payload.length - p;
        if (dataLen >= 3000) {
          const magicSlice = payload.subarray(p, p + 12);
          const mimeType = detectImageMime(magicSlice, mimeRaw);
          if (!tags.cover || picType === 3) {
            tags.cover = {
              offset: baseFileOffset + payloadStart + p,
              length: dataLen,
              mimeType,
            };
          }
        }
      }
    }

    offset += 10 + frameSize;
  }
  return tags;
}

function readId3v2Tags(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(10);
    if (fs.readSync(fd, header, 0, 10, 0) < 10) return {};
    if (header.toString('ascii', 0, 3) !== 'ID3') return {};

    const verMajor = header[3];
    const tagSize =
      ((header[6] & 0x7f) << 21) |
      ((header[7] & 0x7f) << 14) |
      ((header[8] & 0x7f) << 7) |
      (header[9] & 0x7f);
    const readLen = Math.min(tagSize, 4 * 1024 * 1024);
    const body = Buffer.alloc(readLen);
    fs.readSync(fd, body, 0, readLen, 10);
    return parseId3v2Frames(body, verMajor, 10);
  } catch {
    return {};
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function readWavTags(filePath) {
  const tags = {};
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.statSync(filePath);
    const riff = Buffer.alloc(12);
    if (fs.readSync(fd, riff, 0, 12, 0) < 12 || riff.toString('ascii', 0, 4) !== 'RIFF') {
      return tags;
    }
    let offset = 12;
    let byteRate = 0;
    let dataSize = 0;
    const ch = Buffer.alloc(8);
    let chunks = 0;

    while (chunks++ < 128 && offset + 8 <= stat.size) {
      if (fs.readSync(fd, ch, 0, 8, offset) < 8) break;
      const id = ch.toString('ascii', 0, 4);
      const sz = ch.readUInt32LE(4);
      const dataOff = offset + 8;

      if (id === 'fmt ' && sz >= 16) {
        const fb = Buffer.alloc(16);
        if (fs.readSync(fd, fb, 0, 16, dataOff) === 16) {
          byteRate = fb.readUInt32LE(8);
        }
      } else if (id === 'data') {
        dataSize = sz;
      } else if ((id === 'id3 ' || id === 'ID3 ') && sz >= 20 && sz <= 4 * 1024 * 1024) {
        const id3Hdr = Buffer.alloc(10);
        if (fs.readSync(fd, id3Hdr, 0, 10, dataOff) === 10 && id3Hdr.toString('ascii', 0, 3) === 'ID3') {
          const verMajor = id3Hdr[3];
          const tagSize =
            ((id3Hdr[6] & 0x7f) << 21) |
            ((id3Hdr[7] & 0x7f) << 14) |
            ((id3Hdr[8] & 0x7f) << 7) |
            (id3Hdr[9] & 0x7f);
          const readLen = Math.min(tagSize, sz - 10, 4 * 1024 * 1024);
          if (readLen > 0) {
            const body = Buffer.alloc(readLen);
            fs.readSync(fd, body, 0, readLen, dataOff + 10);
            Object.assign(tags, parseId3v2Frames(body, verMajor, dataOff + 10));
          }
        }
      }

      offset = dataOff + sz + (sz % 2);
    }

    if (byteRate > 0 && dataSize > 0) {
      tags.duration = Math.round(dataSize / byteRate);
    }
  } catch {
    // ignore WAV parse errors
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return tags;
}

function readFlacTags(filePath) {
  const tags = {};
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    let startOffset = 0;
    const probe = Buffer.alloc(10);
    if (fs.readSync(fd, probe, 0, 10, 0) < 4) return tags;

    // Gracefully skip non-standard leading ID3v2 header if present
    if (probe.toString('ascii', 0, 3) === 'ID3') {
      const id3Size =
        ((probe[6] & 0x7f) << 21) |
        ((probe[7] & 0x7f) << 14) |
        ((probe[8] & 0x7f) << 7) |
        (probe[9] & 0x7f);
      startOffset = 10 + id3Size;
    }

    const magic = Buffer.alloc(4);
    if (fs.readSync(fd, magic, 0, 4, startOffset) < 4 || magic.toString('ascii') !== 'fLaC') {
      return tags;
    }

    const header = Buffer.alloc(4);
    let offset = startOffset + 4;
    let blocksSeen = 0;

    while (blocksSeen < 64 && fs.readSync(fd, header, 0, 4, offset) === 4) {
      blocksSeen += 1;
      const head = header[0];
      const isLast = (head & 0x80) !== 0;
      const blockType = head & 0x7f;
      const blockLen = (header[1] << 16) | (header[2] << 8) | header[3];
      const dataOffset = offset + 4;

      if (blockType === 0 && blockLen >= 34) {
        const info = Buffer.alloc(34);
        if (fs.readSync(fd, info, 0, 34, dataOffset) === 34) {
          const sampleRate = (info[10] << 12) | (info[11] << 4) | (info[12] >> 4);
          const totalSamples = (info[13] & 0x0f) * 2 ** 32 + info.readUInt32BE(14);
          if (sampleRate > 0 && totalSamples > 0) {
            tags.duration = Math.round(totalSamples / sampleRate);
          }
        }
      } else if (blockType === 4 && blockLen > 0 && blockLen <= 1024 * 1024) {
        const body = Buffer.alloc(blockLen);
        if (fs.readSync(fd, body, 0, blockLen, dataOffset) === blockLen) {
          let p = 0;
          if (p + 4 <= blockLen) {
            const vendorLen = body.readUInt32LE(p);
            p += 4 + vendorLen;
            if (p + 4 <= blockLen) {
              const count = body.readUInt32LE(p);
              p += 4;
              for (let i = 0; i < count && p + 4 <= blockLen; i++) {
                const len = body.readUInt32LE(p);
                p += 4;
                if (p + len > blockLen) break;
                const entry = body.toString('utf8', p, p + len);
                p += len;
                const eq = entry.indexOf('=');
                if (eq > 0) {
                  const key = entry.slice(0, eq).toUpperCase();
                  const val = entry.slice(eq + 1).trim();
                  if (key === 'TITLE') {
                    const v = cleanTagText(val, true);
                    if (v) tags.title = v;
                  } else if (key === 'ARTIST') {
                    const v = cleanTagText(val);
                    if (v) tags.artist = v;
                  } else if (key === 'ALBUM') {
                    const v = cleanTagText(val);
                    if (v && !/试听小屋/.test(v)) tags.album = v;
                  } else if (key === 'DATE' || key === 'YEAR') {
                    const y = Number(val.slice(0, 4));
                    if (y >= 1950 && y <= 2035) tags.year = y;
                  } else if ((key === 'LYRICS' || key === 'UNSYNCEDLYRICS') && val) {
                    tags.embeddedLyrics = val;
                  }
                }
              }
            }
          }
        }
      } else if (blockType === 6 && blockLen >= 32) {
        const headCap = Math.min(blockLen, 2048);
        const picHead = Buffer.alloc(headCap);
        if (fs.readSync(fd, picHead, 0, headCap, dataOffset) === headCap) {
          const picType = picHead.readUInt32BE(0);
          const mimeLen = picHead.readUInt32BE(4);
          let p = 8;
          if (p + mimeLen + 4 <= headCap) {
            const mimeRaw = picHead.toString('ascii', p, p + mimeLen) || 'image/jpeg';
            p += mimeLen;
            const descLen = picHead.readUInt32BE(p);
            p += 4 + descLen;
            if (p + 20 <= headCap) {
              p += 16;
              const dataLen = picHead.readUInt32BE(p);
              p += 4;
              if (dataLen >= 3000 && p + dataLen <= blockLen) {
                const magicSlice = Buffer.alloc(12);
                fs.readSync(fd, magicSlice, 0, 12, dataOffset + p);
                const mimeType = detectImageMime(magicSlice, mimeRaw);
                if (!tags.cover || picType === 3) {
                  tags.cover = {
                    offset: dataOffset + p,
                    length: dataLen,
                    mimeType,
                  };
                }
              }
            }
          }
        }
      }

      offset = dataOffset + blockLen;
      if (isLast) break;
    }
  } catch {
    // ignore tag parse errors
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return tags;
}

export function parseFileNameMeta(fileName) {
  const base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/\+\-\+|\-\+/g, ' - ')
    .replace(/\+/g, ' ')
    .replace(/^\d+[\s.\-_]+/, '')
    .trim();
  const parts = base.split(/\s*[-–—]\s*/);
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || '未知歌手',
      title: parts.slice(1).join(' - ').trim() || base,
    };
  }
  return {
    title: base || '未知曲目',
    artist: '本机曲库',
  };
}

function walkAudioFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkAudioFiles(fullPath, acc);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXT_MIME[ext]) {
        acc.push(fullPath);
      }
    }
  }
  return acc;
}

function findSidecarCover(musicDir, filePath, id) {
  const baseNoExt = filePath.replace(/\.[^.]+$/, '');
  const coversDir = path.join(musicDir, '.covers');
  const candidates = [
    [baseNoExt + '.jpg', 'image/jpeg'],
    [baseNoExt + '.jpeg', 'image/jpeg'],
    [baseNoExt + '.png', 'image/png'],
    [baseNoExt + '.webp', 'image/webp'],
    [path.join(coversDir, `${id}.jpg`), 'image/jpeg'],
    [path.join(coversDir, `${id}.png`), 'image/png'],
    [path.join(coversDir, `${id}.webp`), 'image/webp'],
  ];
  for (const [candidatePath, mimeType] of candidates) {
    if (fs.existsSync(candidatePath)) {
      const stat = fs.statSync(candidatePath);
      if (stat.size >= 2000) {
        return { coverFilePath: candidatePath, length: stat.size, mimeType };
      }
    }
  }
  return null;
}

export class PcLibraryStore {
  constructor(musicDir) {
    this.musicDir = path.resolve(musicDir);
    fs.mkdirSync(this.musicDir, { recursive: true });
    this.fileMap = new Map();
    this.tracks = [];
  }

  scan() {
    const files = walkAudioFiles(this.musicDir);
    const nextMap = new Map();
    const nextTracks = [];

    let metaOverrides = {};
    const metaPath = path.join(this.musicDir, '.metadata.json');
    if (fs.existsSync(metaPath)) {
      try {
        metaOverrides = JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
      } catch {
        metaOverrides = {};
      }
    }

    for (const filePath of files) {
      const relPath = path.relative(this.musicDir, filePath).replace(/\\/g, '/');
      const id = 'pc-' + crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 12);
      const ext = path.extname(filePath).toLowerCase();
      const format = ext.slice(1).toUpperCase();
      const stat = fs.statSync(filePath);

      let tags = {};
      if (ext === '.mp3') tags = readId3v2Tags(filePath);
      else if (ext === '.flac') tags = readFlacTags(filePath);
      else if (ext === '.wav') tags = readWavTags(filePath);

      const fallback = parseFileNameMeta(path.basename(filePath));
      const override = metaOverrides[relPath] || {};
      const parentDir = path.basename(path.dirname(filePath));
      const albumFallback =
        path.resolve(path.dirname(filePath)) === this.musicDir ? '电脑本地曲库' : parentDir;

      const title = override.title || tags.title || fallback.title;
      const artist = override.artist || tags.artist || fallback.artist;
      const album = override.album || tags.album || albumFallback;
      const year = override.year || tags.year || new Date(stat.mtimeMs).getFullYear();

      const lrcPath = filePath.replace(/\.[^.]+$/, '.lrc');
      const hasLrcFile = fs.existsSync(lrcPath);
      const hasLyrics = hasLrcFile || Boolean(tags.embeddedLyrics);
      const cover = findSidecarCover(this.musicDir, filePath, id) || tags.cover || null;

      nextMap.set(id, {
        filePath,
        lrcPath: hasLrcFile ? lrcPath : null,
        embeddedLyrics: tags.embeddedLyrics || null,
        cover,
        mimeType: AUDIO_EXT_MIME[ext] || 'audio/mpeg',
        size: stat.size,
      });

      nextTracks.push({
        id,
        title,
        artist,
        album,
        year,
        ...(tags.duration ? { duration: tags.duration } : {}),
        ...(cover
          ? {
              coverUrl: `/api/pc-cover/${encodeURIComponent(id)}`,
              coverMimeType: cover.mimeType,
            }
          : {}),
        genres: ['流行金曲'],
        palette: paletteFromSeed(`${artist}-${album}`),
        source: 'pc',
        pcTrackId: id,
        serverFormat: format,
        hasLyrics,
        size: stat.size,
      });
    }

    nextTracks.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    this.fileMap = nextMap;
    this.tracks = nextTracks;
    return this.tracks;
  }

  getFileEntry(id) {
    return this.fileMap.get(id) || null;
  }
}
