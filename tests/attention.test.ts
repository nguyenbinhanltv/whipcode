import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Attention } from '../src/main/attention';
import { Presence } from '../src/main/presence';
import { say } from '../src/shared/strings';
import type { OverlayEvent } from '../src/shared/types';

const MINUTE = 60_000;

function setup() {
  let now = 1_000_000;
  const ignored = new Set<string>();
  const attention = new Attention(({ session }) => ignored.has(session), () => now);
  const hear = (session: string, state: OverlayEvent['state'], rest: Partial<OverlayEvent> = {}) =>
    attention.hear({ agent: 'claude', session, state, ...rest });
  const ask = (session: string, label = 'Allow Bash?') => hear(session, 'idle', { label });
  const wait = (ms: number): void => void (now += ms);
  const waiting = (): string => attention.waiting.map(({ event }) => event.session).join(' ');
  const missed = (since: number): string | null =>
    attention.missed(since, (text, ...values) => say('en', text, ...values), 'en');
  return { attention, hear, ask, wait, waiting, missed, ignored, now: () => now };
}

test('whoever waits longest comes first, and an answer ends the wait', () => {
  const { attention, hear, ask, wait, waiting } = setup();
  ask('a');
  wait(MINUTE);
  ask('b');
  wait(MINUTE);
  // The notification that follows a question does not start it again.
  ask('a', 'Need input!');
  assert.equal(waiting(), 'a b');
  assert.equal(attention.waiting[0]?.since, 1_000_000);
  hear('a', 'working');
  assert.equal(waiting(), 'b');
  hear('b', 'idle', { gone: true });
  assert.equal(waiting(), '');
});

test('a session counts once, however many subagents ask', () => {
  const { hear, ask, waiting } = setup();
  ask('a/one');
  ask('a/two');
  assert.equal(waiting(), 'a/one');
  hear('a', 'idle', { gone: true });
  assert.equal(waiting(), '');
});

test('muted sessions and forgotten questions do not count', () => {
  const { ask, wait, waiting, ignored } = setup();
  ask('a');
  ask('b');
  ignored.add('a');
  assert.equal(waiting(), 'b');
  wait(61 * MINUTE);
  assert.equal(waiting(), '');
});

test('a problem that only you can solve waits for you, a refused command does not', () => {
  const { hear, waiting } = setup();
  hear('a', 'error', { problem: 'limit', turnOver: true });
  hear('b', 'error', { problem: 'blocked' });
  assert.equal(waiting(), 'a');
});

test('a turn is timed from your prompt, through questions and background commands', () => {
  const { hear, ask, wait } = setup();
  hear('a', 'working', { newTurn: true });
  wait(2 * MINUTE);
  ask('a');
  wait(MINUTE);
  hear('a', 'working');
  wait(MINUTE);
  assert.equal(hear('a', 'done'), 240);
  assert.equal(hear('a', 'done'), null);
  // A build goes on after the turn, and Claude reports when it is over.
  hear('a', 'working', { newTurn: true });
  hear('a', 'idle', { background: 1 });
  wait(20 * MINUTE);
  hear('a', 'working', { newTurn: true });
  assert.equal(hear('a', 'done'), 1200);
});

test('a server in the background does not make later turns longer', () => {
  const { hear, wait } = setup();
  hear('a', 'working', { newTurn: true });
  hear('a', 'idle', { background: 1 });
  wait(60 * MINUTE);
  hear('a', 'working', { newTurn: true });
  wait(MINUTE);
  assert.equal(hear('a', 'done', { background: 1 }), 60);
});

test('what happened while you were away fits in one line', () => {
  const { hear, ask, wait, missed, now } = setup();
  hear('old', 'done');
  wait(1);
  const left = now();
  assert.equal(missed(left), null);
  hear('a', 'done');
  hear('b', 'done');
  hear('b/helper', 'done');
  hear('c', 'error', { turnOver: true });
  hear('d', 'error');
  ask('e');
  wait(12 * MINUTE);
  assert.equal(missed(left), '2 done, 1 failed, 1 waiting for 12m');
});

test('you are away when the screen is locked or nothing moves for five minutes', () => {
  let now = 0;
  let idle = 0;
  const returns: number[] = [];
  const presence = new Presence(() => idle, (left) => void returns.push(left), () => now);
  const pass = (seconds: number, touched = false): void => {
    now += seconds * 1000;
    idle = touched ? 0 : idle + seconds;
    presence.check();
  };
  pass(200);
  pass(5, true);
  assert.deepEqual(returns, []);
  pass(310);
  pass(300);
  pass(5, true);
  assert.deepEqual(returns, [205_000]);
  // A lock counts at once, and the mouse on the lock screen does not end it.
  presence.leave(true);
  const locked = now;
  pass(180, true);
  presence.unlock();
  assert.deepEqual(returns, [205_000, locked]);
  // A short lock is not worth a word.
  presence.leave(true);
  now += 30_000;
  presence.unlock();
  assert.equal(returns.length, 2);
});
