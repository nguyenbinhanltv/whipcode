// Watches every bundle and restarts Electron after each successful rebuild.
import { spawn } from 'node:child_process';
import electronPath from 'electron';
import * as esbuild from 'esbuild';
import { buildOptions } from './build.mjs';

let child = null;
let timer = null;
let quitting = false;

function launch() {
  const next = spawn(electronPath, ['.', ...process.argv.slice(2)], { stdio: 'inherit' });
  child = next;
  next.on('exit', () => {
    // Quit from the tray ends the dev session; a restart has already replaced `child`.
    if (child === next && !quitting) void shutdown();
  });
}

function restart() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const old = child;
    if (!old) return launch();
    child = null;
    // Wait for the old instance to go: it holds the single-instance lock and the port.
    old.once('exit', launch);
    old.kill();
  }, 150);
}

const targets = buildOptions({ dev: true });
const ready = new Set();
const contexts = await Promise.all(
  targets.map((options, i) =>
    esbuild.context({
      ...options,
      plugins: [
        {
          name: 'restart-electron',
          setup(build) {
            build.onEnd((result) => {
              if (result.errors.length > 0) return;
              ready.add(i);
              if (ready.size === targets.length) restart();
            });
          },
        },
      ],
    }),
  ),
);

async function shutdown() {
  quitting = true;
  clearTimeout(timer);
  child?.kill();
  await Promise.all(contexts.map((c) => c.dispose()));
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

await Promise.all(contexts.map((c) => c.watch()));
