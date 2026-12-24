// Bundles each test file and runs it with Node's built-in test runner.
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as esbuild from 'esbuild';

const tests = (await readdir('tests')).filter((name) => name.endsWith('.test.ts'));
const outdir = await mkdtemp(join(tmpdir(), 'claude-whipper-test-'));
try {
  await esbuild.build({
    entryPoints: tests.map((name) => join('tests', name)),
    bundle: true,
    platform: 'node',
    format: 'esm',
    loader: { '.plugin.js': 'text' },
    outdir,
    outExtension: { '.js': '.mjs' },
    logLevel: 'warning',
  });
  const files = tests.map((name) => join(outdir, name.replace(/\.ts$/, '.mjs')));
  process.exitCode = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1;
} finally {
  await rm(outdir, { recursive: true, force: true });
}
