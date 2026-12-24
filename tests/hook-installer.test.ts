import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import claudeHooks from '../claude-hooks-snippet.json';
import claudeWindowsHooks from '../hooks/claude-windows.json';
import { HookInstaller, TARGETS } from '../src/main/hook-installer';
import { AGENTS } from '../src/shared/types';

let home = '';
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claude-whipper-hooks-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const installer = (port = 4789, platform: NodeJS.Platform = 'darwin'): HookInstaller =>
  new HookInstaller(port, home, {}, platform);
const read = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, 'utf8'));

/** A Claude settings file with the user's own keys and hooks in it. */
const MINE = {
  model: 'opus',
  hooks: {
    Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }],
    PreToolUse: [
      { matcher: 'Bash', hooks: [{ type: 'command', command: 'curl http://127.0.0.1:9000/event' }] },
    ],
    SessionStart: [],
  },
  permissions: { allow: ['Read'], deny: [] },
};
function writeMine(content: unknown = MINE): string {
  mkdirSync(join(home, '.claude'), { recursive: true });
  const path = join(home, '.claude', 'settings.json');
  writeFileSync(path, JSON.stringify(content, null, 2));
  return path;
}

test('an agent that is not on this computer is left alone', () => {
  for (const agent of AGENTS) assert.equal(installer().status(agent), 'missing');
});

test('connecting creates a file where there was none, for every agent', () => {
  for (const agent of AGENTS) {
    mkdirSync(join(home, ...TARGETS[agent].home), { recursive: true });
    assert.equal(installer().status(agent), 'off');
    assert.equal(installer().install(agent), null);
    assert.equal(installer().status(agent), 'on');
    if (TARGETS[agent].script) continue;
    assert.deepEqual(read(installer().path(agent)), TARGETS[agent].hooks);
  }
});

test('an agent that loads a program gets one, with the port in use', () => {
  const on = new HookInstaller(4800, home, {});
  mkdirSync(join(home, ...TARGETS.opencode.home), { recursive: true });
  on.install('opencode');
  const path = on.path('opencode');
  assert.match(readFileSync(path, 'utf8'), /127\.0\.0\.1:4800\/hook\/opencode/);
  assert.equal(on.status('opencode'), 'on');
  assert.equal(new HookInstaller(4789, home, {}).status('opencode'), 'outdated');
  on.uninstall('opencode');
  assert.equal(existsSync(path), false);
  assert.equal(on.status('opencode'), 'off');
  // Somebody else's plugin with the same name is none of our business.
  writeFileSync(path, 'export default {};');
  assert.equal(on.status('opencode'), 'broken');
});

test('connecting and disconnecting leaves the rest of the file as it was', () => {
  const path = writeMine();
  chmodSync(path, 0o600);
  const backup = installer().install('claude');
  const merged = read(path) as typeof MINE;
  assert.equal(merged.model, 'opus');
  assert.deepEqual(merged.permissions, MINE.permissions);
  assert.deepEqual(merged.hooks.Stop[0], MINE.hooks.Stop[0]);
  assert.equal(merged.hooks.Stop.length, 2);
  assert.deepEqual(merged.hooks.PreToolUse[0], MINE.hooks.PreToolUse[0]);
  // Windows has no such modes.
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.ok(backup);
  assert.deepEqual(read(backup), MINE);
  installer().uninstall('claude');
  assert.deepEqual(read(path), MINE);
});

test('connecting twice changes nothing', () => {
  const path = writeMine();
  installer().install('claude');
  const once = readFileSync(path, 'utf8');
  installer().install('claude');
  assert.equal(readFileSync(path, 'utf8'), once);
});

test('hooks from an older version, or for another port, are replaced', () => {
  const old = { type: 'command', command: `curl -d '{"state":"done"}' http://127.0.0.1:4789/event` };
  const path = writeMine({
    ...MINE,
    hooks: { Stop: [{ hooks: [...(MINE.hooks.Stop[0]?.hooks ?? []), old] }] },
  });
  assert.equal(installer().status('claude'), 'outdated');
  installer().install('claude');
  assert.equal(installer().status('claude'), 'on');
  assert.ok(!readFileSync(path, 'utf8').includes('/event'));
  assert.ok(readFileSync(path, 'utf8').includes('say done'));

  assert.equal(installer(5000).status('claude'), 'outdated');
  installer(5000).install('claude');
  assert.ok(!readFileSync(path, 'utf8').includes('4789'));
  assert.ok(readFileSync(path, 'utf8').includes('127.0.0.1:5000/hook/claude'));
});

test('on Windows, Claude reports without a shell, and replaces commands from before', () => {
  const path = writeMine();
  installer().install('claude');
  const windows = installer(4789, 'win32');
  assert.equal(windows.status('claude'), 'outdated');
  windows.install('claude');
  assert.equal(windows.status('claude'), 'on');
  const { hooks } = read(path) as { hooks: Record<string, { hooks: { type: string }[] }[]> };
  assert.deepEqual(Object.keys(hooks).sort(), [...Object.keys(claudeHooks.hooks), 'SessionStart'].sort());
  assert.equal(hooks['Stop']?.at(-1)?.hooks[0]?.type, 'http');
  assert.doesNotMatch(readFileSync(path, 'utf8'), /curl -s/);
  windows.uninstall('claude');
  assert.deepEqual(read(path), MINE);
});

test('the PowerShell hook delivers its input and stays silent', { skip: process.platform !== 'win32' }, async () => {
  const received: string[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push(body);
      res.end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const command = claudeWindowsHooks.hooks.SessionEnd[0]?.hooks[0]?.command.replace('4789', String(port)) ?? '';
  const run = (): Promise<{ code: number | null; output: string }> =>
    new Promise((resolve) => {
      const shell = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', command]);
      let output = '';
      shell.stdout.on('data', (chunk) => (output += chunk));
      shell.stderr.on('data', (chunk) => (output += chunk));
      shell.on('close', (code) => resolve({ code, output }));
      shell.stdin.end('{"session_id":"a"}');
    });
  assert.deepEqual(await run(), { code: 0, output: '' });
  assert.deepEqual(received, ['{"session_id":"a"}']);
  await new Promise((resolve) => server.close(resolve));
  assert.deepEqual(await run(), { code: 0, output: '' });
});

test('a file with a mistake in it is never touched', () => {
  const path = writeMine();
  writeFileSync(path, '{ "model": "opus", }');
  assert.equal(installer().status('claude'), 'broken');
  assert.throws(() => installer().install('claude'));
  assert.equal(readFileSync(path, 'utf8'), '{ "model": "opus", }');
  assert.deepEqual(readdirSync(join(home, '.claude')), ['settings.json']);
});

test('a linked settings file stays a link', { skip: process.platform === 'win32' }, () => {
  mkdirSync(join(home, 'dotfiles'));
  mkdirSync(join(home, '.claude'));
  const real = join(home, 'dotfiles', 'claude.json');
  writeFileSync(real, JSON.stringify(MINE));
  symlinkSync(real, join(home, '.claude', 'settings.json'));
  installer().install('claude');
  assert.ok(lstatSync(join(home, '.claude', 'settings.json')).isSymbolicLink());
  assert.ok(readFileSync(real, 'utf8').includes('/hook/claude'));
  assert.ok(existsSync(real));
});

const withUsage = (usage: boolean, platform: NodeJS.Platform = 'darwin'): HookInstaller =>
  new HookInstaller(5123, home, {}, platform, () => usage);

test('the status line comes and goes with the setting', () => {
  const path = writeMine();
  for (const platform of ['darwin', 'win32'] as const) {
    withUsage(false, platform).install('claude');
    assert.equal(read(path)['statusLine'], undefined);
    assert.equal(withUsage(true, platform).status('claude'), 'outdated');
    withUsage(true, platform).install('claude');
    assert.match(JSON.stringify(read(path)['statusLine']), /127\.0\.0\.1:5123\/hook\/claude\/StatusLine/);
    assert.equal(withUsage(true, platform).status('claude'), 'on');
    assert.equal(withUsage(true, platform).statusLineTaken, false);
    assert.equal(withUsage(false, platform).status('claude'), 'outdated');
  }
  withUsage(true).uninstall('claude');
  assert.deepEqual(read(path), { ...MINE, hooks: { ...MINE.hooks } });
});

test("the user's own status line stays, even with our address in it", () => {
  for (const command of [
    '~/.claude/statusline.sh',
    'tee >(curl -s -d @- http://127.0.0.1:5123/hook/claude/StatusLine) | ~/.claude/statusline.sh',
  ]) {
    const statusLine = { type: 'command', command };
    const path = writeMine({ ...MINE, statusLine });
    const installer = withUsage(true);
    assert.equal(installer.statusLineTaken, true);
    installer.install('claude');
    assert.deepEqual(read(path)['statusLine'], statusLine);
    assert.equal(installer.status('claude'), 'on');
    installer.uninstall('claude');
    assert.deepEqual(read(path)['statusLine'], statusLine);
  }
});
