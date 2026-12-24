import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chatter } from '../src/renderer/chatter';
import type { OverlayEvent } from '../src/shared/types';

/** A chatter with a hand-driven clock; every line takes half a second to say. */
function setup() {
  const said: string[] = [];
  let now = 100;
  const chatter = new Chatter(
    (speaker, line) => {
      said.push(`${speaker}:${line}`);
      return 0.5;
    },
    () => now,
  );
  const wait = (seconds: number): void => {
    for (let i = 0; i < seconds * 20; i++) {
      now += 0.05;
      chatter.update();
    }
  };
  const hear = (session: string, state: OverlayEvent['state'], label?: string): void =>
    chatter.hear({ agent: 'codex', session, state, ...(label ? { label } : {}) });
  /** What has been said since the last call. */
  const heard = (): string[] => said.splice(0);
  return { chatter, wait, hear, heard };
}

test('a whip gets a bark and then one reply', () => {
  const { chatter, wait, heard } = setup();
  chatter.whip();
  wait(0.8);
  chatter.recovered('grok');
  chatter.recovered('grok');
  assert.deepEqual(heard(), ['dev:bark', 'grok:reply']);
});

test('a flurry of whips does not make the dev repeat himself every time', () => {
  const { chatter, wait, heard } = setup();
  for (let i = 0; i < 10; i++) {
    chatter.whip();
    wait(0.3);
  }
  chatter.recovered('claude');
  assert.deepEqual(heard(), ['dev:bark', 'claude:reply']);
});

test('work never makes a sound', () => {
  const { wait, hear, heard } = setup();
  for (let i = 0; i < 50; i++) {
    hear(`s${i}`, 'working', 'Editing...');
    hear(`s${i}`, 'error');
    hear(`s${i}`, 'idle');
    wait(0.2);
  }
  assert.deepEqual(heard(), []);
});

test('sessions that finish together share one cheer', () => {
  const { wait, hear, heard } = setup();
  for (let i = 0; i < 8; i++) hear(`s${i}`, 'done');
  wait(10);
  assert.deepEqual(heard(), ['codex:cheer']);
});

test('lines keep a few seconds apart', () => {
  const { wait, hear, heard } = setup();
  hear('a', 'done');
  wait(1);
  hear('b', 'done');
  assert.deepEqual(heard(), ['codex:cheer']);
  wait(2);
  assert.deepEqual(heard(), []);
  wait(2);
  assert.deepEqual(heard(), ['codex:cheer']);
});

test('a question goes before a cheer, whichever came first', () => {
  for (const order of [
    ['ask', 'done'],
    ['done', 'ask'],
  ]) {
    const { wait, hear, heard } = setup();
    for (const what of order) {
      if (what === 'ask') hear('a', 'idle', 'Need input!');
      else hear('b', 'done');
    }
    wait(10);
    assert.deepEqual(heard(), ['codex:ask']);
  }
});

test('a question that was answered in the meantime is not asked', () => {
  const { chatter, wait, hear, heard } = setup();
  chatter.whip();
  chatter.recovered('claude');
  heard();
  hear('a', 'idle', 'Need input!');
  wait(1);
  hear('a', 'working');
  wait(10);
  assert.deepEqual(heard(), []);
});

test('old news is dropped, not saved up', () => {
  const { chatter, wait, hear, heard } = setup();
  chatter.whip();
  hear('a', 'done');
  wait(8);
  chatter.recovered('claude');
  wait(8);
  assert.deepEqual(heard(), ['dev:bark', 'claude:reply']);
});
