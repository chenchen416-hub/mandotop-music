import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { context } from 'esbuild';
import { PcLibraryStore } from './pc-library.mjs';

const root = process.cwd();
const port = Number(process.env.PORT || 5173);
const isPreview = process.argv.includes('--preview');
const outDir = isPreview
  ? path.join(root, 'dist')
  : path.join(root, '.dev-dist');

function resolveMusicDir() {
  const argIdx = process.argv.findIndex((a) => a === '--music-dir');
  if (argIdx >= 0 && process.argv[argIdx + 1]) {
    return process.argv[argIdx + 1];
  }
  const eqArg = process.argv.find((a) => a.startsWith('--music-dir='));
  if (eqArg) return eqArg.slice('--music-dir='.length);
  if (process.env.MUSIC_DIR) return process.env.MUSIC_DIR;
  return path.join(root, 'music');
}

const pcLibrary = new PcLibraryStore(resolveMusicDir());
pcLibrary.scan();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

function getLanInterfaces() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const [iface, entries] of Object.entries(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) {
        const isHotspot = net.address.startsWith('172.20.10.');
        list.push({
          iface,
          address: net.address,
          url: `http://${net.address}:${port}`,
          isHotspot,
        });
      }
    }
  }
  // Put iPhone personal hotspot subnet (172.20.10.x) first
  list.sort((a, b) => Number(b.isHotspot) - Number(a.isHotspot));
  return list;
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function handlePcStream(req, res, trackId) {
  let entry = pcLibrary.getFileEntry(trackId);
  if (!entry) {
    pcLibrary.scan();
    entry = pcLibrary.getFileEntry(trackId);
  }
  if (!entry || !fs.existsSync(entry.filePath)) {
    sendJson(res, 404, { error: 'Audio file not found' });
    return;
  }

  const stat = fs.statSync(entry.filePath);
  const total = stat.size;
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', entry.mimeType);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=3600');

  const isHead = req.method === 'HEAD';
  const pipeRange = (opts) => {
    if (isHead) {
      res.end();
      return;
    }
    const stream = fs.createReadStream(entry.filePath, opts);
    stream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  };

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? Number(match[1]) : 0;
    const end = match && match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${total}`);
      res.end();
      return;
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    pipeRange({ start, end });
  } else {
    res.statusCode = 200;
    res.setHeader('Content-Length', String(total));
    pipeRange(undefined);
  }
}

function handlePcCover(req, res, trackId) {
  let entry = pcLibrary.getFileEntry(trackId);
  if (!entry) {
    pcLibrary.scan();
    entry = pcLibrary.getFileEntry(trackId);
  }
  if (!entry || !entry.cover) {
    res.statusCode = 404;
    res.end();
    return;
  }

  const { coverFilePath, offset, length, mimeType } = entry.cover;
  const sourcePath = coverFilePath || entry.filePath;
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    res.statusCode = 404;
    res.end();
    return;
  }

  const contentLen = coverFilePath ? fs.statSync(coverFilePath).size : length;
  res.statusCode = 200;
  res.setHeader('Content-Type', mimeType || 'image/jpeg');
  res.setHeader('Content-Length', String(contentLen));
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=86400');

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = coverFilePath
    ? fs.createReadStream(coverFilePath)
    : fs.createReadStream(sourcePath, { start: offset, end: offset + length - 1 });
  stream.on('error', () => {
    if (!res.writableEnded) res.end();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function handleApiProxy(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Range, Authorization, X-Emby-Authorization, X-Emby-Token',
    );
    res.end();
    return;
  }

  try {
    const parsed = new URL(req.url || '', 'http://localhost');
    const target = parsed.searchParams.get('url');
    if (!target) {
      sendJson(res, 400, { error: 'Missing url parameter' });
      return;
    }

    const targetUrl = new URL(target);
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      sendJson(res, 400, { error: 'Invalid protocol' });
      return;
    }

    const forwardHeaders = {};
    for (const key of [
      'accept',
      'content-type',
      'range',
      'authorization',
      'x-emby-authorization',
      'x-emby-token',
    ]) {
      const val = req.headers[key];
      if (typeof val === 'string') forwardHeaders[key] = val;
    }

    let body;
    if (req.method && !['GET', 'HEAD'].includes(req.method.toUpperCase())) {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      body = new Uint8Array(Buffer.concat(chunks));
    }

    const upstream = await fetch(targetUrl.toString(), {
      method: req.method || 'GET',
      headers: forwardHeaders,
      body,
    });

    res.statusCode = upstream.status;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    );

    for (const h of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'cache-control',
      'etag',
    ]) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }

    if (!upstream.body) {
      res.end();
      return;
    }
    const stream = Readable.fromWeb(upstream.body);
    stream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    stream.pipe(res);
  } catch (err) {
    sendJson(res, 502, {
      error: 'Upstream request failed',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

let ctx = null;
if (!isPreview) {
  const assetsDir = path.join(outDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.cpSync(path.join(root, 'public'), outDir, { recursive: true });

  const htmlTemplate = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const devHtml = htmlTemplate
    .replace('</head>', '    <link rel="stylesheet" href="/assets/app.css" />\n  </head>')
    .replace(
      '<script type="module" src="/src/main.tsx"></script>',
      '<script type="module" src="/assets/app.js"></script>',
    );
  fs.writeFileSync(path.join(outDir, 'index.html'), devHtml, 'utf8');

  ctx = await context({
    entryPoints: [path.join(root, 'src/main.tsx')],
    bundle: true,
    sourcemap: true,
    format: 'esm',
    target: ['es2020', 'safari15'],
    jsx: 'automatic',
    outfile: path.join(assetsDir, 'app.js'),
    define: {
      'process.env.NODE_ENV': '"development"',
      'import.meta.env.PROD': 'false',
      'import.meta.env.VITE_CLOUD_LIBRARY_URL': JSON.stringify(
        (process.env.CLOUD_LIBRARY_URL || '').trim(),
      ),
    },
  });
  await ctx.watch();
}

const server = http.createServer(async (req, res) => {
  try {
    const rawUrl = req.url || '/';

    if (rawUrl.startsWith('/api/proxy')) {
      await handleApiProxy(req, res);
      return;
    }

    if (rawUrl.startsWith('/api/pc-library')) {
      const tracks = pcLibrary.scan();
      sendJson(res, 200, {
        musicDir: pcLibrary.musicDir,
        count: tracks.length,
        tracks,
        interfaces: getLanInterfaces(),
      });
      return;
    }

    if (rawUrl.startsWith('/api/pc-stream/')) {
      const id = decodeURIComponent(rawUrl.slice('/api/pc-stream/'.length).split('?')[0]);
      handlePcStream(req, res, id);
      return;
    }

    if (rawUrl.startsWith('/api/pc-cover/')) {
      const id = decodeURIComponent(rawUrl.slice('/api/pc-cover/'.length).split('?')[0]);
      handlePcCover(req, res, id);
      return;
    }

    if (rawUrl.startsWith('/api/pc-lyrics/')) {
      const id = decodeURIComponent(rawUrl.slice('/api/pc-lyrics/'.length).split('?')[0]);
      let entry = pcLibrary.getFileEntry(id);
      if (!entry) {
        pcLibrary.scan();
        entry = pcLibrary.getFileEntry(id);
      }
      if (entry && entry.lrcPath && fs.existsSync(entry.lrcPath)) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        const lrcStream = fs.createReadStream(entry.lrcPath);
        lrcStream.on('error', () => {
          if (!res.writableEnded) res.end();
        });
        lrcStream.pipe(res);
        return;
      }
      if (entry && entry.embeddedLyrics) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(entry.embeddedLyrics);
        return;
      }
      res.statusCode = 404;
      res.end('');
      return;
    }

    if (rawUrl.startsWith('/api/health')) {
      sendJson(res, 200, {
        ok: true,
        pid: process.pid,
        port,
        mode: isPreview ? 'preview' : 'dev',
        tracks: pcLibrary.tracks.length,
        uptimeSec: Math.round(process.uptime()),
      });
      return;
    }

    if (rawUrl.startsWith('/api/network-info')) {
      sendJson(res, 200, {
        port,
        musicDir: pcLibrary.musicDir,
        interfaces: getLanInterfaces(),
      });
      return;
    }

    const urlPath = decodeURIComponent(rawUrl.split('?')[0]);
    const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(
      outDir,
      safePath === '/' || safePath === '\\' ? 'index.html' : safePath,
    );

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(outDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    if (ext === '.html') {
      res.setHeader('Cache-Control', 'no-cache');
    }
    const fileStream = fs.createReadStream(filePath);
    fileStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    res.on('close', () => fileStream.destroy());
    fileStream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, {
        error: 'Internal Server Error',
        detail: err instanceof Error ? err.message : String(err),
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE') {
    try {
      const check = await fetch(`http://127.0.0.1:${port}/api/network-info`);
      if (check.ok) {
        console.log(`ℹ️ 端口 ${port} 已有华语拾光服务正常运行，跳过重复启动。`);
        if (ctx) await ctx.dispose();
        process.exit(0);
        return;
      }
    } catch {
      // Port is occupied by another service
    }
    console.error(`❌ 端口 ${port} 已被其他进程占用，无法启动华语拾光服务。`);
    if (ctx) await ctx.dispose();
    process.exit(1);
    return;
  }
  console.error('Server error:', err);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
});

server.listen(port, '0.0.0.0', () => {
  const ifaces = getLanInterfaces();
  console.log(`\n🎵 华语拾光 PWA 已启动 (${isPreview ? '生产预览模式' : '开发热编译模式'})`);
  console.log(`   本机访问:     http://localhost:${port}`);
  for (const item of ifaces) {
    const tag = item.isHotspot ? 'iPhone 热点直连' : `局域网 (${item.iface})`;
    console.log(`   ${tag}: ${item.url}`);
  }
  console.log(`   电脑完整曲库: ${pcLibrary.musicDir} (已扫描 ${pcLibrary.tracks.length} 首完整版音频)`);
  console.log('   提示: iPhone 用 Safari 打开「iPhone 热点直连」地址 → 分享 → 添加到主屏幕\n');
});

const shutdown = async () => {
  server.close();
  if (ctx) await ctx.dispose();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
