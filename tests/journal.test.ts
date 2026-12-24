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
  assert.equal(Object.keys(saved).filter((key) => /^\d/.test(key)).length, 30);
  assert.deepEqual(saved['2026-06-10'], { shop: { worked: 180, waited: 0, done: 0 } });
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

test('today is kept as stretches, and touching ones are one', () => {
  const { path, journal, say, pass } = setup();
  say('a', 'working');
  for (let i = 0; i < 5; i++) {
    pass(1);
    say('a', 'working');
  }
  say('a', 'idle', { label: 'Allow Bash?' });
  pass(2);
  say('a', 'working');
  pass(1);
  say('a', 'done');
  pass(30);
  say('a', 'working');
  pass(1);
  const lengths = journal.view('en').today.map(({ doing, from, to }) => `${doing} ${(to - from) / MINUTE}`);
  assert.deepEqual(lengths, ['worked 5', 'waited 2', 'worked 1', 'worked 1']);
  journal.flush();
  const again = setup(readFileSync(path, 'utf8'));
  assert.equal(again.journal.view('en').today.length, 4);
  // Yesterday has no stretches.
  again.pass(24 * 60);
  assert.deepEqual(again.journal.view('en').today, []);
});

test('an answer counts from the question of the same session or subagent', () => {
  const { journal, say, pass } = setup();
  const answers = (): string => journal.view('en').answers.map((a) => `${a.count}:${a.median}`).join(' ');
  say('a', 'idle', { label: 'Allow Bash?' });
  pass(1);
  // The notification about it comes a little later.
  say('a', 'idle', { label: 'Need input!' });
  pass(1);
  say('a', 'working');
  assert.equal(answers(), '1:120 0:null');
  say('a/one', 'idle', { label: 'Allow Edit?' });
  pass(1);
  say('a/two', 'working');
  pass(3);
  say('a/one', 'working');
  assert.equal(answers(), '2:180 0:null');
  // Pressing Esc is no answer, and neither is a hook that says yes at once.
  say('a', 'idle', { label: 'Allow Bash?' });
  pass(1);
  say('a', 'idle');
  say('a', 'idle', { label: 'Allow Bash?' });
  say('a', 'working');
  assert.equal(answers(), '2:180 0:null');
  pass(8 * 24 * 60);
  assert.equal(answers(), '0:null 2:180');
});

test('tools and finished turns are added up per day', () => {
  const { journal, say, enable } = setup();
  say('a', 'working', { used: { tool: 'Bash', time: 3 } });
  say('a/sub', 'working', { used: { tool: 'Bash', time: 1.5 } });
  say('a', 'working', { used: { tool: 'constructor', time: 1 } });
  say('a', 'done');
  say('a/sub', 'done');
  enable(false);
  say('a', 'working', { used: { tool: 'Bash', time: 99 } });
  say('a', 'done');
  const { days } = journal.view('en');
  assert.equal(days.length, 30);
  assert.deepEqual(days.at(-1)?.tools, [
    { tool: 'Bash', uses: 2, time: 4.5 },
    { tool: 'constructor', uses: 1, time: 1 },
  ]);
  assert.equal(days.at(-1)?.projects[0]?.done, 1);
});

test('the summary is about the last day with work before today', () => {
  const { journal, say, pass } = setup();
  assert.equal(journal.note('en'), null);
  say('a', 'working');
  pass(12);
  say('a', 'done');
  say('b', 'working', { project: 'blog' });
  pass(2);
  say('b', 'idle', { project: 'blog' });
  assert.equal(journal.note('en'), null);
  // From Wednesday to Saturday.
  pass(3 * 24 * 60);
  assert.equal(
    journal.note('en'),
    'Wednesday, June 10\n- shop: 12m of agent work, 1 turn done\n- blog: 2m of agent work',
  );
  assert.match(journal.note('vi') ?? '', /^Thứ Tư.*10.*\n- shop: agent làm 12 phút, xong 1 lượt\n/);
});

test('the table for a spreadsheet holds no formulas', () => {
  const day = {
    '=HYPERLINK("x")': { worked: 90, waited: 30, done: 2 },
    'a,b': { worked: 60, waited: 0 },
  };
  const { journal } = setup(JSON.stringify({ '2026-06-09': day }));
  assert.equal(
    journal.csv(),
    [
      'date,project,worked_minutes,waited_minutes,turns_done',
      `2026-06-09,"'=HYPERLINK(""x"")",1.5,0.5,2`,
      '2026-06-09,"a,b",1.0,0.0,0',
      '',
    ].join('\r\n'),
  );
});
