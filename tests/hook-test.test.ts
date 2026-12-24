import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Connections } from '../src/main/connections';
import { HookInstaller } from '../src/main/hook-installer';
import { startHookServer } from '../src/main/hook-server';
import { TEST_SESSION, playHooks } from '../src/main/hook-test';
import { AGENTS, type OverlayEvent } from '../src/shared/types';

/** A hook server on a free port that keeps what it hears. */
async function listen() {
  const heard: OverlayEvent[] = [];
  const server = await startHookServer(0, (event) => void heard.push(event), () => {});
  return { heard, server, port: Number(new URL(server.url).port) };
}

test('the hooks of every agent play a short turn', async () => {
  const { heard, server, port } = await listen();
  const home = mkdtempSync(join(tmpdir(), 'whipper-'));
  const installer = new HookInstaller(port, home, {});
  try {
    await Promise.all(AGENTS.map((agent) => playHooks(agent, installer.hooks(agent), 20)));
    for (const agent of AGENTS) {
      const events = heard.filter((event) => event.agent === agent);
      assert.deepEqual(events.map(({ state }) => state), ['working', 'working', 'done'], agent);
      assert.ok(events.every(({ session }) => session === TEST_SESSION), agent);
    }
  } finally {
    await server.close();
    rmSync(home, { recursive: true });
  }
});

test('a test that does not arrive is reported as lost', async () => {
  const home = mkdtempSync(join(tmpdir(), 'whipper-'));
  mkdirSync(join(home, '.claude'));
  // Nobody listens on port 9.
  const installer = new HookInstaller(9, home, {});
  installer.install('claude');
  const connections = new Connections(installer, () => {}, 1);
  assert.equal(connections.all.claude.status, 'on');
  await connections.test('claude');
  assert.equal(connections.all.claude.test, 'lost');
  // Agents without our hooks are not tested at all.
  await connections.test('codex');
  assert.equal(connections.all.codex.test, null);
  rmSync(home, { recursive: true });
});

test('news from an agent is noted, a test only as a test', () => {
  const home = mkdtempSync(join(tmpdir(), 'whipper-'));
  mkdirSync(join(home, '.claude'));
  let changes = 0;
  const connections = new Connections(new HookInstaller(9, home, {}), () => void (changes += 1));
  const event = (session: string): OverlayEvent => ({ agent: 'claude', session, state: 'working' });
  assert.equal(connections.hear(event(TEST_SESSION)), true);
  assert.equal(connections.all.claude.heard, null);
  assert.equal(connections.hear(event('real')), false);
  assert.ok(connections.all.claude.heard);
  connections.hear(event('real'));
  assert.equal(changes, 1);
  // Hooks that you have switched off yourself.
  assert.equal(connections.all.claude.disabled, false);
  writeFileSync(join(home, '.claude', 'settings.json'), '{"disableAllHooks":true}');
  assert.equal(connections.all.claude.disabled, true);
  rmSync(home, { recursive: true });
});
