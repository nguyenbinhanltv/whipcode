import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { startHookServer } from '../src/main/hook-server';
import type { OverlayEvent } from '../src/shared/types';

const WINDOWS = process.platform === 'win32';
const WHIPPER = resolve('bin', WINDOWS ? 'whipper.cmd' : 'whipper');

/** Runs the command in a folder called `shop`, and returns what the overlay heard. */
async function whipper(args: string[], env: NodeJS.ProcessEnv = {}, listening = true) {
  const heard: OverlayEvent[] = [];
  const server = await startHookServer(0, (event) => void heard.push(event), () => {});
  const port = new URL(server.url).port;
  if (!listening) await server.close();
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'whipper-command-')));
  const cwd = join(home, 'shop');
  mkdirSync(cwd);
  try {
    // Node wants a shell for .cmd files. None of the arguments below needs quotes.
    const child = spawn(WHIPPER, args, {
      cwd,
      env: { ...process.env, SSH_CONNECTION: '', ...env, CLAUDE_WHIPPER_PORT: port },
      shell: WINDOWS,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    const code = await new Promise((done) => child.once('close', done));
    return { heard, code, output };
  } finally {
    if (listening) await server.close();
    rmSync(home, { recursive: true, force: true });
  }
}

test('whipper run shows a command that works', async () => {
  const { heard, code, output } = await whipper(['run', 'node', '--version']);
  assert.equal(code, 0);
  assert.match(output, /^v\d+/);
  assert.deepEqual(heard.map(({ state }) => state), ['working', 'done']);
  assert.ok(heard.every(({ name, project }) => name === 'node' && project === 'shop'));
  assert.equal(new Set(heard.map(({ session }) => session)).size, 1);
  assert.equal(heard[1]?.gone, true);
  // Nothing about the arguments.
  assert.doesNotMatch(JSON.stringify(heard), /version/);
});

test('whipper run passes on the exit code of the command', async () => {
  const failing = resolve('tests', 'fixtures', 'exit-3.mjs');
  const { heard, code } = await whipper(['run', '--name', 'Deploy', 'node', failing]);
  assert.equal(code, 3);
  assert.deepEqual(heard.map(({ state, label }) => [state, label]), [
    ['working', 'Running...'],
    ['error', 'Exit code 3'],
  ]);
  assert.equal(heard[0]?.name, 'Deploy');
});

test('whipper run works without the overlay, and without a command it explains itself', async () => {
  const { code, output } = await whipper(['run', 'node', '--version'], {}, false);
  assert.equal(code, 0);
  assert.match(output, /^v\d+/);
  const { heard, code: wrong, output: help } = await whipper(['run']);
  assert.equal(wrong, 2);
  assert.match(help, /Usage/);
  assert.equal(heard.length, 0);
});

test('whipper say reports a single state', async () => {
  const { heard, code } = await whipper(['say', 'idle', 'Ready', '--name', 'Backup']);
  assert.equal(code, 0);
  assert.deepEqual(heard.map(({ state, label, name }) => [state, label, name]), [['idle', 'Ready', 'Backup']]);
});

test('on another machine, whipper says which one', { skip: WINDOWS }, async () => {
  const { heard } = await whipper(['say', 'working'], { SSH_CONNECTION: '10.0.0.1 5000 10.0.0.2 22' });
  assert.ok(heard[0]?.machine);
});
