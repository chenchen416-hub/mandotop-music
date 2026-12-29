import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Zero-dependency S3-compatible uploader (Cloudflare R2 / Aliyun OSS / Tencent COS / B2 / S3).
 * Uses standard AWS Signature Version 4 with Node's built-in crypto + fetch.
 *
 * Environment variables (or .env.cloud file in project root):
 *   S3_ENDPOINT           e.g. https://<ACCOUNT_ID>.r2.cloudflarestorage.com
 *   S3_BUCKET             e.g. mandotop-music
 *   S3_ACCESS_KEY_ID      R2 / S3 Access Key ID
 *   S3_SECRET_ACCESS_KEY  R2 / S3 Secret Access Key
 *   S3_REGION             default: auto (use "auto" for Cloudflare R2)
 *   S3_PREFIX             optional key prefix, e.g. "music"
 *   CLOUD_PUBLIC_URL      optional public URL shown after upload, e.g. https://pub-xxx.r2.dev
 */

const root = process.cwd();
const bundleDir = path.resolve(root, process.argv[2] || 'cloud-bundle');

// Load optional .env.cloud file if present (never committed to git)
const envFile = path.join(root, '.env.cloud');
if (fs.existsSync(envFile)) {
  for (const rawLine of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[k]) process.env[k] = v;
  }
}

const endpointRaw = (process.env.S3_ENDPOINT || '').trim().replace(/\/+$/, '');
const bucket = (process.env.S3_BUCKET || '').trim();
const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
const keyPrefix = (process.env.S3_PREFIX || '').trim().replace(/^\/+|\/+$/g, '');

if (!endpointRaw || !bucket || !accessKeyId || !secretAccessKey) {
  console.error('❌ 缺少云存储上传配置，请在项目根目录创建 .env.cloud 文件（或设置环境变量）：\n');
  console.error('# 腾讯云 COS 示例:');
  console.error('S3_ENDPOINT=https://cos.ap-guangzhou.myqcloud.com');
  console.error('S3_BUCKET=mandotop-125xxxxxxxx');
  console.error('S3_ACCESS_KEY_ID=<腾讯云 SecretId>');
  console.error('S3_SECRET_ACCESS_KEY=<腾讯云 SecretKey>');
  console.error('S3_REGION=ap-guangzhou\n');
  console.error('# 阿里云 OSS 示例:');
  console.error('S3_ENDPOINT=https://oss-cn-hangzhou.aliyuncs.com');
  console.error('S3_BUCKET=mandotop-music');
  console.error('S3_ACCESS_KEY_ID=<阿里云 AccessKey ID>');
  console.error('S3_SECRET_ACCESS_KEY=<阿里云 AccessKey Secret>\n');
  console.error('# Cloudflare R2 示例:');
  console.error('S3_ENDPOINT=https://<账户ID>.r2.cloudflarestorage.com');
  console.error('S3_BUCKET=mandotop-music');
  console.error('S3_ACCESS_KEY_ID=<R2 AccessKeyID>');
  console.error('S3_SECRET_ACCESS_KEY=<R2 SecretAccessKey>');
  console.error('S3_REGION=auto');
  console.error('CLOUD_PUBLIC_URL=https://pub-xxxxxxxx.r2.dev\n');
  process.exit(1);
}

const endpointParsed = new URL(endpointRaw);
const endpointHostLower = endpointParsed.host.toLowerCase();
const isAliyunOss = endpointHostLower.endsWith('.aliyuncs.com');
const isTencentCos = endpointHostLower.endsWith('.myqcloud.com');

// Auto-infer Tencent COS region (e.g. cos.ap-guangzhou.myqcloud.com -> ap-guangzhou) if omitted
const cosRegionMatch = endpointHostLower.match(/(?:^|\.)cos\.([a-z0-9-]+)\.myqcloud\.com$/);
const region = (process.env.S3_REGION || (cosRegionMatch ? cosRegionMatch[1] : 'auto')).trim();

// Tencent COS & Aliyun OSS require Virtual-Hosted-Style (bucket.endpoint/key); R2 uses Path-Style
const useVirtualHost =
  isAliyunOss ||
  isTencentCos ||
  String(process.env.S3_VIRTUAL_HOST || '').toLowerCase() === 'true';

const virtualHost = endpointHostLower.startsWith(`${bucket.toLowerCase()}.`)
  ? endpointParsed.host
  : `${bucket}.${endpointParsed.host}`;

const publicUrl = (
  process.env.CLOUD_PUBLIC_URL ||
  (useVirtualHost ? `${endpointParsed.protocol}//${virtualHost}` : '')
)
  .trim()
  .replace(/\/+$/, '');

if (!fs.existsSync(bundleDir) || !fs.existsSync(path.join(bundleDir, 'library.json'))) {
  console.error(`❌ 未找到 ${bundleDir}/library.json，请先运行 npm run export-cloud 生成便携曲库包。`);
  process.exit(1);
}

const MIME_MAP = {
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.lrc': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeS3Path(key) {
  return key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildSignedRequest(method, key, body, extraHeaders = {}) {
  const fullKey = keyPrefix ? `${keyPrefix}/${key}` : key;
  const encodedKey = encodeS3Path(fullKey);

  // Aliyun OSS native V1 HMAC-SHA1 signature (virtual-hosted-style, universally supported across all OSS regions)
  if (isAliyunOss) {
    const url = `${endpointParsed.protocol}//${virtualHost}/${encodedKey}`;
    const dateStr = new Date().toUTCString();
    const contentType = extraHeaders['content-type'] || '';
    const canonicalResource = `/${bucket}/${fullKey}`;
    const stringToSign = `${method}\n\n${contentType}\n${dateStr}\n${canonicalResource}`;
    const sig = crypto
      .createHmac('sha1', secretAccessKey)
      .update(stringToSign, 'utf8')
      .digest('base64');

    const fetchHeaders = {
      Date: dateStr,
      Authorization: `OSS ${accessKeyId}:${sig}`,
      ...extraHeaders,
    };
    return { url, fetchHeaders };
  }

  // Standard AWS Signature V4 (supports Tencent COS Virtual-Hosted-Style & Cloudflare R2 / S3 Path-Style)
  const host = useVirtualHost ? virtualHost : endpointParsed.host;
  const canonicalUri = useVirtualHost
    ? `/${encodedKey}`
    : `/${encodeURIComponent(bucket)}/${encodedKey}`;
  const url = `${endpointParsed.protocol}//${host}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = body ? sha256Hex(body) : sha256Hex('');

  const headers = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extraHeaders,
  };

  const sortedKeys = Object.keys(headers)
    .map((k) => k.toLowerCase())
    .sort();
  const canonicalHeaders = sortedKeys
    .map((k) => `${k}:${String(headers[k] ?? headers[Object.keys(headers).find((x) => x.toLowerCase() === k)]).trim()}\n`)
    .join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign)
    .digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const fetchHeaders = { ...headers, Authorization: authorization };
  delete fetchHeaders.host;

  return { url, fetchHeaders };
}

function collectFiles(dir, base = dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, base, acc);
    } else if (entry.isFile()) {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      if (rel === 'r2-cors.json') continue;
      acc.push({ full, rel, size: fs.statSync(full).size });
    }
  }
  return acc;
}

const files = collectFiles(bundleDir);
// Always upload library.json last so clients never see references before audio files exist
files.sort((a, b) => {
  if (a.rel === 'library.json') return 1;
  if (b.rel === 'library.json') return -1;
  return a.rel.localeCompare(b.rel);
});

console.log(`\n☁️ 开始上传云曲库到 ${bucket}（共 ${files.length} 个文件）...`);

let uploaded = 0;
let skipped = 0;
let failed = 0;
let cursor = 0;

async function uploadOne(item, index) {
  const ext = path.extname(item.full).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';
  const isManifest = item.rel === 'library.json';

  if (!isManifest) {
    try {
      const headReq = buildSignedRequest('HEAD', item.rel, null);
      const headRes = await fetch(headReq.url, {
        method: 'HEAD',
        headers: headReq.fetchHeaders,
      });
      if (headRes.ok && Number(headRes.headers.get('content-length')) === item.size) {
        skipped += 1;
        console.log(`[${String(index + 1).padStart(3, ' ')}/${files.length}] 跳过(已存在) ${item.rel}`);
        return;
      }
    } catch {
      // Proceed to PUT
    }
  }

  const buf = fs.readFileSync(item.full);
  const cacheControl = isManifest
    ? 'no-cache, max-age=0'
    : 'public, max-age=31536000, immutable';
  const putHeaders = {
    'content-type': contentType,
    'cache-control': cacheControl,
  };
  if (ext === '.m4a' || ext === '.mp3' || ext === '.flac' || ext === '.wav') {
    putHeaders['content-disposition'] = 'inline';
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const putReq = buildSignedRequest('PUT', item.rel, buf, putHeaders);
      const res = await fetch(putReq.url, {
        method: 'PUT',
        headers: putReq.fetchHeaders,
        body: buf,
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} ${errText.slice(0, 180)}`);
      }
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }
  }
  if (lastErr) throw lastErr;

  uploaded += 1;
  const kb = (item.size / 1024).toFixed(0);
  console.log(`[${String(index + 1).padStart(3, ' ')}/${files.length}] 已上传 ${item.rel} (${kb} KB)`);
}

// Upload all non-manifest files concurrently, then upload library.json last
const mediaFiles = files.filter((f) => f.rel !== 'library.json');
const manifestFile = files.find((f) => f.rel === 'library.json');

async function worker() {
  while (true) {
    const idx = cursor++;
    if (idx >= mediaFiles.length) return;
    try {
      await uploadOne(mediaFiles[idx], idx);
    } catch (err) {
      failed += 1;
      console.error(`❌ 上传失败 ${mediaFiles[idx].rel}: ${err.message}`);
    }
  }
}

await Promise.all(Array.from({ length: 4 }, () => worker()));

if (failed === 0 && manifestFile) {
  try {
    await uploadOne(manifestFile, files.length - 1);
  } catch (err) {
    failed += 1;
    console.error(`❌ 上传 library.json 失败: ${err.message}`);
  }
}

console.log('\n==================================================');
console.log(`☁️ 云端上传完成：新上传 ${uploaded} 个，跳过 ${skipped} 个，失败 ${failed} 个`);
if (publicUrl) {
  const finalBase = keyPrefix ? `${publicUrl}/${keyPrefix}` : publicUrl;
  console.log(`🎵 你的云端曲库网址: ${finalBase}`);
  console.log('   在手机 App「服务」页填入此网址，即可关掉电脑随时 5G 听歌！');
}
console.log('==================================================\n');

if (failed > 0) process.exit(1);
