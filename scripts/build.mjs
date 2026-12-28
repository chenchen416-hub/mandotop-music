import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const assetsDir = path.join(distDir, 'assets');
const publicDir = path.join(root, 'public');
const defaultCloudLibraryUrl = (process.env.CLOUD_LIBRARY_URL || '').trim();

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });

// Copy static PWA assets (manifest, sw.js, icons)
if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, distDir, { recursive: true });
}

const result = await build({
  entryPoints: [path.join(root, 'src/main.tsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  format: 'esm',
  target: ['es2020', 'safari15'],
  jsx: 'automatic',
  outdir: assetsDir,
  entryNames: 'app-[hash]',
  metafile: true,
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.PROD': 'true',
    'import.meta.env.VITE_CLOUD_LIBRARY_URL': JSON.stringify(defaultCloudLibraryUrl),
  },
});

const outputs = Object.keys(result.metafile.outputs).map((p) =>
  path.relative(distDir, path.resolve(root, p)).replace(/\\/g, '/'),
);
const jsFile = outputs.find((f) => f.endsWith('.js'));
const cssFile = outputs.find((f) => f.endsWith('.css'));

if (!jsFile) {
  throw new Error('Build failed: no JS bundle produced');
}

const htmlTemplate = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const cssTag = cssFile ? `    <link rel="stylesheet" href="./${cssFile}" />\n` : '';
const builtHtml = htmlTemplate
  .replace('</head>', `${cssTag}  </head>`)
  .replace(
    '<script type="module" src="/src/main.tsx"></script>',
    `<script type="module" src="./${jsFile}"></script>`,
  );

fs.writeFileSync(path.join(distDir, 'index.html'), builtHtml, 'utf8');
// SPA fallback + Jekyll disable for GitHub Pages sub-path hosting
fs.writeFileSync(path.join(distDir, '404.html'), builtHtml, 'utf8');
fs.writeFileSync(path.join(distDir, '.nojekyll'), '', 'utf8');

// Inject hashed JS/CSS bundle paths & cache version into dist/sw.js for guaranteed first-load offline shell
const swPath = path.join(distDir, 'sw.js');
if (fs.existsSync(swPath)) {
  const buildHash = crypto
    .createHash('sha1')
    .update(`${jsFile}|${cssFile || ''}|${defaultCloudLibraryUrl}`)
    .digest('hex')
    .slice(0, 10);
  const precacheEntries = [jsFile, cssFile]
    .filter(Boolean)
    .map((f) => `  './${f}',`)
    .join('\n');
  const swSource = fs
    .readFileSync(swPath, 'utf8')
    .replace('__BUILD_HASH__', buildHash)
    .replace('/*__PRECACHE_ASSETS__*/', precacheEntries);
  fs.writeFileSync(swPath, swSource, 'utf8');
}

console.log(
  `Built production PWA to dist/ (${jsFile}${cssFile ? `, ${cssFile}` : ''}${defaultCloudLibraryUrl ? `, cloud=${defaultCloudLibraryUrl}` : ''})`,
);
