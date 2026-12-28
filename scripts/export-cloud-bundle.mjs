import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { PcLibraryStore } from './pc-library.mjs';
import { optimizeMp4FaststartFile } from './mp4-faststart.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

function getArgValue(flag, fallback) {
  const idx = process.argv.findIndex((a) => a === flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  const prefix = `${flag}=`;
  const eq = process.argv.find((a) => a.startsWith(prefix));
  if (eq) return eq.slice(prefix.length);
  return fallback;
}

const musicDir = path.resolve(root, getArgValue('--music-dir', 'music'));
const outDir = path.resolve(root, getArgValue('--out', 'cloud-bundle'));
const requestedBitrate = getArgValue('--bitrate', '256k');
const concurrency = Math.max(
  1,
  Math.min(8, Number(getArgValue('--concurrency', String(Math.min(4, os.cpus().length || 2))))),
);
const forceRebuild = process.argv.includes('--force');

function findBinary(name) {
  const envKey = name.toUpperCase() + '_PATH';
  if (process.env[envKey] && fs.existsSync(process.env[envKey])) {
    return process.env[envKey];
  }

  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const first = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    if (first && fs.existsSync(first)) return first;
  } catch {
    // ignore
  }

  const localToolsDir = path.join(root, '.tools');
  if (name === 'ffmpeg' && fs.existsSync(localToolsDir)) {
    const stack = [localToolsDir];
    while (stack.length > 0) {
      const cur = stack.pop();
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, entry.name);
        if (entry.isDirectory()) stack.push(p);
        else if (/^ffmpeg.*\.exe$/i.test(entry.name)) return p;
      }
    }
  }

  return null;
}

const ffmpegBin = findBinary('ffmpeg');
const useWinMediaFoundation = !ffmpegBin && process.platform === 'win32';
const effectiveBitrate = ffmpegBin ? requestedBitrate : '192k';

if (!ffmpegBin && !useWinMediaFoundation) {
  console.error('❌ 未找到 ffmpeg，请先安装 FFmpeg。');
  process.exit(1);
}

const audioDir = path.join(outDir, 'audio');
const coversDir = path.join(outDir, 'covers');
const lyricsDir = path.join(outDir, 'lyrics');
const tempDir = path.join(outDir, '.tmp');
fs.mkdirSync(audioDir, { recursive: true });
fs.mkdirSync(coversDir, { recursive: true });
fs.mkdirSync(lyricsDir, { recursive: true });
fs.mkdirSync(tempDir, { recursive: true });

const store = new PcLibraryStore(musicDir);
const tracks = store.scan();

if (tracks.length === 0) {
  console.error(`❌ 目录 ${musicDir} 中未扫描到任何音频文件`);
  process.exit(1);
}

function extFromMime(mime) {
  if (!mime) return '.jpg';
  const m = mime.toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('webp')) return '.webp';
  return '.jpg';
}

/**
 * Some third-party FLAC files have a non-standard ID3v2 prefix that confuses Windows Media Foundation.
 * If detected, create a clean temporary FLAC starting right at the `fLaC` magic header.
 */
function prepareCleanInput(filePath, id) {
  if (path.extname(filePath).toLowerCase() !== '.flac') {
    return { inputPath: filePath, cleanupPath: null };
  }
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(10);
    if (fs.readSync(fd, hdr, 0, 10, 0) === 10 && hdr.toString('ascii', 0, 3) === 'ID3') {
      const id3Size =
        ((hdr[6] & 0x7f) << 21) |
        ((hdr[7] & 0x7f) << 14) |
        ((hdr[8] & 0x7f) << 7) |
        (hdr[9] & 0x7f);
      const startOffset = 10 + id3Size;
      const cleanPath = path.join(tempDir, `${id}.clean.flac`);
      const stat = fs.statSync(filePath);
      const remaining = stat.size - startOffset;
      if (remaining > 64) {
        const buf = Buffer.alloc(remaining);
        fs.readSync(fd, buf, 0, remaining, startOffset);
        fs.writeFileSync(cleanPath, buf);
        return { inputPath: cleanPath, cleanupPath: cleanPath };
      }
    }
  } catch {
    // Fall back to original file
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return { inputPath: filePath, cleanupPath: null };
}

function exportCoverAndLyrics(track, entry) {
  let coverPath;
  let coverMimeType;
  if (entry.cover) {
    const ext = extFromMime(entry.cover.mimeType);
    const coverFileName = `${track.id}${ext}`;
    const coverOutPath = path.join(coversDir, coverFileName);
    if (entry.cover.coverFilePath && fs.existsSync(entry.cover.coverFilePath)) {
      fs.copyFileSync(entry.cover.coverFilePath, coverOutPath);
      coverPath = `covers/${coverFileName}`;
      coverMimeType = entry.cover.mimeType || 'image/jpeg';
    } else if (
      typeof entry.cover.offset === 'number' &&
      typeof entry.cover.length === 'number' &&
      entry.cover.length > 0
    ) {
      const fd = fs.openSync(entry.filePath, 'r');
      try {
        const buf = Buffer.alloc(entry.cover.length);
        fs.readSync(fd, buf, 0, entry.cover.length, entry.cover.offset);
        fs.writeFileSync(coverOutPath, buf);
        coverPath = `covers/${coverFileName}`;
        coverMimeType = entry.cover.mimeType || 'image/jpeg';
      } finally {
        fs.closeSync(fd);
      }
    }
  }

  let lyricsPath;
  const lrcFileName = `${track.id}.lrc`;
  const lrcOutPath = path.join(lyricsDir, lrcFileName);
  if (entry.lrcPath && fs.existsSync(entry.lrcPath)) {
    fs.copyFileSync(entry.lrcPath, lrcOutPath);
    lyricsPath = `lyrics/${lrcFileName}`;
  } else if (entry.embeddedLyrics && entry.embeddedLyrics.trim()) {
    fs.writeFileSync(lrcOutPath, entry.embeddedLyrics, 'utf8');
    lyricsPath = `lyrics/${lrcFileName}`;
  }

  return { coverPath, coverMimeType, lyricsPath };
}

function runWinBatchWorker(jobs, workerIdx, onLine) {
  return new Promise((resolve, reject) => {
    const jobsFile = path.join(tempDir, `jobs-${workerIdx}.json`);
    fs.writeFileSync(jobsFile, JSON.stringify(jobs), 'utf8');

    const psScript = path.join(__dirname, 'win-transcode.ps1');
    const proc = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        psScript,
        '-JobsFile',
        jobsFile,
        '-Bitrate',
        '192000',
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );

    let buf = '';
    let errText = '';
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        if (line.trim()) onLine(line.trim());
      }
    });
    proc.stderr.on('data', (chunk) => {
      errText += chunk.toString('utf8');
    });
    proc.on('close', (code) => {
      if (buf.trim()) onLine(buf.trim());
      try {
        fs.unlinkSync(jobsFile);
      } catch {
        // ignore
      }
      if (code === 0) resolve();
      else reject(new Error(`WinTranscoder worker ${workerIdx} exited ${code}: ${errText.slice(0, 300)}`));
    });
    proc.on('error', reject);
  });
}

console.log(
  `\n🚀 开始构建云端便携曲库 (${tracks.length} 首, ${useWinMediaFoundation ? 'Windows Media Foundation AAC 192k + MP4 faststart' : `FFmpeg AAC ${effectiveBitrate}`}, 并发=${concurrency})`,
);
console.log(`   输出目录: ${outDir}\n`);

const trackById = new Map(tracks.map((t) => [t.id, t]));
const toTranscode = [];
const reusedIds = new Set();
const cleanupPaths = [];

for (const track of tracks) {
  const entry = store.getFileEntry(track.id);
  if (!entry || !fs.existsSync(entry.filePath)) continue;

  const audioOutPath = path.join(audioDir, `${track.id}.m4a`);
  const srcStat = fs.statSync(entry.filePath);

  if (!forceRebuild && fs.existsSync(audioOutPath)) {
    const dstStat = fs.statSync(audioOutPath);
    if (dstStat.size > 10 * 1024 && dstStat.mtimeMs >= srcStat.mtimeMs) {
      reusedIds.add(track.id);
      continue;
    }
  }

  const prep = prepareCleanInput(entry.filePath, track.id);
  if (prep.cleanupPath) cleanupPaths.push(prep.cleanupPath);
  toTranscode.push({
    id: track.id,
    input: prep.inputPath,
    output: path.join(audioDir, `.${track.id}.tmp.m4a`),
    finalOutput: audioOutPath,
  });
}

const transcodeStatus = new Map();
for (const id of reusedIds) transcodeStatus.set(id, { ok: true, reused: true });

let doneCount = reusedIds.size;

if (toTranscode.length > 0) {
  if (useWinMediaFoundation) {
    // Shard evenly across N PowerShell WinRT worker processes
    const shards = Array.from({ length: Math.min(concurrency, toTranscode.length) }, () => []);
    toTranscode.forEach((job, idx) => shards[idx % shards.length].push(job));

    await Promise.all(
      shards.map((shard, wIdx) =>
        runWinBatchWorker(shard, wIdx, (line) => {
          const parts = line.split('\t');
          const status = parts[0];
          const id = parts[1];
          const track = trackById.get(id);
          const job = shard.find((j) => j.id === id);
          if (!job || !track) return;

          if (status === 'OK' && fs.existsSync(job.output)) {
            fs.renameSync(job.output, job.finalOutput);
            const fastInfo = optimizeMp4FaststartFile(job.finalOutput);
            const sizeMb = (fs.statSync(job.finalOutput).size / (1024 * 1024)).toFixed(1);
            doneCount += 1;
            transcodeStatus.set(id, {
              ok: true,
              reused: false,
              durationSec: fastInfo.durationSec,
            });
            console.log(
              `[${String(doneCount).padStart(3, ' ')}/${tracks.length}] 转码+faststart ${track.artist} - ${track.title} (${sizeMb} MB)`,
            );
          } else {
            if (fs.existsSync(job.output)) {
              try {
                fs.unlinkSync(job.output);
              } catch {
                // ignore
              }
            }
            doneCount += 1;
            transcodeStatus.set(id, { ok: false, error: parts[2] || 'Unknown error' });
            console.error(
              `❌ [${String(doneCount).padStart(3, ' ')}/${tracks.length}] 转码失败 ${track.artist} - ${track.title}: ${parts[2] || 'Unknown'}`,
            );
          }
        }),
      ),
    );
  } else {
    let cursor = 0;
    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= toTranscode.length) return;
        const job = toTranscode[idx];
        const track = trackById.get(job.id);
        try {
          await execFileAsync(
            ffmpegBin,
            [
              '-hide_banner',
              '-loglevel',
              'error',
              '-y',
              '-i',
              job.input,
              '-vn',
              '-c:a',
              'aac',
              '-b:a',
              effectiveBitrate,
              '-ar',
              '44100',
              '-movflags',
              '+faststart',
              job.output,
            ],
            { windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
          );
          fs.renameSync(job.output, job.finalOutput);
          const fastInfo = optimizeMp4FaststartFile(job.finalOutput);
          const sizeMb = (fs.statSync(job.finalOutput).size / (1024 * 1024)).toFixed(1);
          doneCount += 1;
          transcodeStatus.set(job.id, {
            ok: true,
            reused: false,
            durationSec: fastInfo.durationSec,
          });
          console.log(
            `[${String(doneCount).padStart(3, ' ')}/${tracks.length}] 转码完成 ${track.artist} - ${track.title} (${sizeMb} MB)`,
          );
        } catch (err) {
          if (fs.existsSync(job.output)) {
            try {
              fs.unlinkSync(job.output);
            } catch {
              // ignore
            }
          }
          doneCount += 1;
          transcodeStatus.set(job.id, { ok: false, error: err.message });
          console.error(
            `❌ [${String(doneCount).padStart(3, ' ')}/${tracks.length}] 转码失败 ${track.artist} - ${track.title}: ${err.message}`,
          );
        }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  }
}

// Cleanup temporary stripped FLAC files
for (const p of cleanupPaths) {
  try {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // ignore
  }
}
try {
  fs.rmSync(tempDir, { recursive: true, force: true });
} catch {
  // ignore
}

// Build final manifest, with safe MP3/direct fallback if any quirky file could not be transcoded
const manifestTracks = [];
let totalSrcBytes = 0;
let totalOutBytes = 0;
let failedCount = 0;
let fallbackCopyCount = 0;

for (const track of tracks) {
  const entry = store.getFileEntry(track.id);
  if (!entry || !fs.existsSync(entry.filePath)) continue;

  const srcSize = fs.statSync(entry.filePath).size;
  const st = transcodeStatus.get(track.id);
  let audioFileName = `${track.id}.m4a`;
  let audioOutPath = path.join(audioDir, audioFileName);
  let formatLabel = `AAC ${effectiveBitrate.toUpperCase()}`;
  let durationSec = st?.durationSec || track.duration;

  if (!st?.ok || !fs.existsSync(audioOutPath)) {
    // Fallback: if source is already iOS-compatible MP3/M4A, copy directly so zero tracks are lost
    const srcExt = path.extname(entry.filePath).toLowerCase();
    if (srcExt === '.mp3' || srcExt === '.m4a') {
      audioFileName = `${track.id}${srcExt}`;
      audioOutPath = path.join(audioDir, audioFileName);
      fs.copyFileSync(entry.filePath, audioOutPath);
      formatLabel = srcExt.slice(1).toUpperCase();
      fallbackCopyCount += 1;
    } else {
      failedCount += 1;
      continue;
    }
  } else if (!durationSec) {
    try {
      const info = optimizeMp4FaststartFile(audioOutPath);
      durationSec = info.durationSec;
    } catch {
      // optional duration
    }
  }

  const outSize = fs.statSync(audioOutPath).size;
  const { coverPath, coverMimeType, lyricsPath } = exportCoverAndLyrics(track, entry);
  totalSrcBytes += srcSize;
  totalOutBytes += outSize;

  manifestTracks.push({
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    year: track.year,
    ...(durationSec ? { duration: durationSec } : {}),
    format: formatLabel,
    audioPath: `audio/${audioFileName}`,
    ...(coverPath ? { coverPath, coverMimeType } : {}),
    ...(lyricsPath ? { lyricsPath } : {}),
    size: outSize,
    palette: track.palette,
  });
}

manifestTracks.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));

const coversCount = manifestTracks.filter((t) => t.coverPath).length;
const lyricsCount = manifestTracks.filter((t) => t.lyricsPath).length;

const manifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  name: '华语拾光云曲库',
  audioProfile: `AAC ${effectiveBitrate.toUpperCase()} (.m4a faststart)`,
  totalTracks: manifestTracks.length,
  totalBytes: totalOutBytes,
  tracks: manifestTracks,
};

fs.writeFileSync(
  path.join(outDir, 'library.json'),
  JSON.stringify(manifest, null, 2),
  'utf8',
);

const r2Cors = [
  {
    AllowedOrigins: ['*'],
    AllowedMethods: ['GET', 'HEAD'],
    AllowedHeaders: ['Range', 'Content-Type', 'Origin', 'Accept'],
    ExposeHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag'],
    MaxAgeSeconds: 86400,
  },
];
fs.writeFileSync(
  path.join(outDir, 'r2-cors.json'),
  JSON.stringify(r2Cors, null, 2),
  'utf8',
);

const srcGB = (totalSrcBytes / 1024 ** 3).toFixed(2);
const outMB = (totalOutBytes / 1024 ** 2).toFixed(1);
console.log('\n==================================================');
console.log('✅ 云端便携曲库打包完成！');
console.log(
  `   成功曲目: ${manifestTracks.length} / ${tracks.length} 首${fallbackCopyCount > 0 ? ` (其中 ${fallbackCopyCount} 首原样直拷)` : ''}${failedCount > 0 ? ` (失败 ${failedCount} 首)` : ''}`,
);
console.log(`   音频体积: ${srcGB} GB (原无损) → ${outMB} MB (AAC ${effectiveBitrate} faststart)`);
console.log(`   高清封面: ${coversCount} 张 | 同步歌词: ${lyricsCount} 份`);
console.log(`   索引文件: ${path.join(outDir, 'library.json')}`);
console.log(`   CORS 配置: ${path.join(outDir, 'r2-cors.json')}`);
console.log('==================================================\n');

if (failedCount > 0) {
  process.exit(1);
}
