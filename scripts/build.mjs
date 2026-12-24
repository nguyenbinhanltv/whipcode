// Bundles main, preload and renderer into dist/.
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

/** @returns {import('esbuild').BuildOptions[]} */
export function buildOptions({ dev = false } = {}) {
  const common = {
    bundle: true,
    logLevel: 'info',
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
  };
  const node = {
    ...common,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    loader: { '.plugin.js': 'text' },
  };
  return [
    { ...node, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.js' },
    // The preloads run sandboxed, so each has to be one self-contained CommonJS file.
    { ...node, entryPoints: ['index', 'settings', 'journal'].map((name) => `src/preload/${name}.ts`), outdir: 'dist/preload' },
    {
      ...common,
      platform: 'browser',
      format: 'iife',
      target: 'chrome130',
      entryPoints: [
        ...['app.ts', 'styles.css', 'index.html'],
        ...['settings', 'guide', 'journal'].flatMap((page) => [`${page}.ts`, `${page}.css`, `${page}.html`]),
      ].map((name) => `src/renderer/${name}`),
      loader: { '.html': 'copy' },
      outdir: 'dist/renderer',
    },
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await rm('dist', { recursive: true, force: true });
  await Promise.all(buildOptions().map((o) => esbuild.build(o)));
}
