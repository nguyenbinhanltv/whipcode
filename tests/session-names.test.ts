import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionNames } from '../src/main/session-names';
import type { OverlayEvent } from '../src/shared/types';

const HOUR = 60 * 60 * 1000;

function setup() {
  let now = 0;
  const names = new SessionNames(() => now);
  const nick = (session: string, rest: Partial<OverlayEvent> = {}): string | undefined =>
    names.nick({ agent: 'claude', state: 'working', project: 'shop', session, ...rest });
  const wait = (ms: number): void => void (now += ms);
  return { nick, wait };
}

test('the second session in a project gets a number and keeps it', () => {
  const { nick } = setup();
  assert.equal(nick('a'), undefined);
  assert.equal(nick('b'), 'shop 2');
  assert.equal(nick('c'), 'shop 3');
  assert.equal(nick('a'), undefined);
  assert.equal(nick('b'), 'shop 2');
  // Other projects, worktrees and agents are not mixed up with it.
  assert.equal(nick('d', { project: 'api' }), undefined);
  assert.equal(nick('e', { branch: 'fix-login' }), undefined);
  assert.equal(nick('f', { agent: 'codex' }), undefined);
});

test('a number is free again when its session is over or silent for hours', () => {
  const { nick, wait } = setup();
  nick('a');
  assert.equal(nick('b'), 'shop 2');
  nick('a', { gone: true });
  assert.equal(nick('b'), 'shop 2');
  assert.equal(nick('c'), undefined);
  wait(3 * HOUR);
  assert.equal(nick('d'), undefined);
  // The one that was silent comes back and finds its number taken.
  assert.equal(nick('c'), 'shop 2');
});

test('the title you gave a session goes before any number', () => {
  const { nick } = setup();
  nick('a');
  assert.equal(nick('b', { title: 'Payments' }), 'Payments');
  assert.equal(nick('c'), 'shop 3');
});

test('a subagent shares the number of its session', () => {
  const { nick } = setup();
  nick('a');
  assert.equal(nick('b'), 'shop 2');
  assert.equal(nick('b/helper'), 'shop 2');
  assert.equal(nick('b/helper', { gone: true }), 'shop 2');
  assert.equal(nick('c'), 'shop 3');
});
