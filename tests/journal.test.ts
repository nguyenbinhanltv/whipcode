import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Journal } from '../src/main/journal';
import type { OverlayEvent } from '../src/shared/types';

const folder = mkdtempSync(join(tmpdir(), 'whipper-journal-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const MINUTE = 60_000;
let files = 0;

function setup(content?: string) {
  const path = join(folder, `${files++}.json`);
  if (content !== undefined) writeFileSync(path, content);
  let now = new Date(2026, 5, 10, 12).getTime();
  let on = true;
  const journal = new Journal(path, () => on, () => now);
  return {
    path,
    journal,
    pass: (minutes: number): void => void (now += minutes * MINUTE),
    enable: (value: boolean): void => void (on = value),
    say: (session: string, state: OverlayEvent['state'], more: Partial<OverlayEvent> = {}): void =>
      journal.hear({ agent: 'claude', session, state, project: 'shop', ...more }),
    today: (): string[] => journal.report('en').find(({ title }) => title === 'Today')?.lines ?? [],
  };
}

test('work and waiting are counted per project', () => {
  const { journal, say, pass, today } = setup();
  say('a', 'working', { newTurn: true });
  pass(10);
  say('a', 'working');
  pass(5);
  say('a', 'idle', { label: 'Allow Bash?' });
  pass(4);
  say('a', 'working');
  say('b', 'working', { project: 'blog' });
  pass(2);
  assert.deepEqual(today(), ['shop: 17m, waited 4m for you', 'blog: 2m']);
  say('a', 'done');
  say('b', 'done', { project: 'blog' });
  pass(300);
  assert.deepEqual(today(), ['shop: 17m, waited 4m for you', 'blog: 2m']);
  journal.clear();
  assert.deepEqual(journal.report('en'), []);
});

test('looking at the journal does not stretch a silence', () => {
  const { say, pass, today } = setup();
  say('a', 'working');
  for (let i = 0; i < 100; i++) {
    pass(1);
    today();
  }
  assert.deepEqual(today(), ['shop: 15m']);
  say('a', 'idle', { label: 'Allow Bash?' });
  for (let i = 0; i < 100; i++) {
    pass(1);
    today();
  }
  assert.deepEqual(today(), ['shop: 15m, waited 1h 0m for you']);
});

test('a session goes on working while its subagents come and go', () => {
  const { say, pass, today } = setup();
  say('a', 'working');
  pass(10);
  say('a/helper', 'working');
  pass(10);
  say('a/helper', 'idle');
  pass(10);
  say('a', 'done');
  assert.deepEqual(today(), ['shop: 30m']);
});

test('a day is kept in the file, and old days are dropped', () => {
  const old = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => [
      `2026-0${i < 20 ? 3 : 4}-${String((i % 20) + 10)}`,
      { shop: { worked: 60, waited: 0 } },
    ]),
  );
  const { path, journal, say, pass } = setup(JSON.stringify(old));
  say('a', 'working');
  pass(3);
  journal.flush();
  const saved = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  assert.equal(Object.keys(saved).length, 30);
  assert.deepEqual(saved['2026-06-10'], { shop: { worked: 180, waited: 0 } });
});

test('turning the journal off stops the clock at once', () => {
  const { say, pass, today, enable } = setup();
  say('a', 'working');
  pass(3);
  assert.deepEqual(today(), ['shop: 3m']);
  enable(false);
  today();
  pass(5);
  assert.deepEqual(today(), ['shop: 3m']);
  enable(true);
  pass(2);
  assert.deepEqual(today(), ['shop: 5m']);
});

test('nothing is noted down while the journal is off, and odd files are harmless', () => {
  for (const content of ['nonsense', '[]', 'null', '{"2026-06-10":{"shop":{"worked":"x"}}}']) {
    const { say, pass, today, enable } = setup(content);
    enable(false);
    say('a', 'working');
    pass(5);
    say('a', 'done');
    assert.ok(today().every((line) => line === 'shop: under 1m'));
  }
});
