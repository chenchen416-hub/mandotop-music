import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';

const outFile = path.join(os.tmpdir(), `mandotop-tests-${Date.now()}.mjs`);

await build({
  entryPoints: [path.resolve('src/__tests__/core.test.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: outFile,
});

const result = spawnSync(process.execPath, ['--test', outFile], {
  stdio: 'inherit',
});

fs.rmSync(outFile, { force: true });
process.exit(result.status ?? 1);
