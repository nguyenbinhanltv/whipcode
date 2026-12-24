import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Quests, type QuestKind } from '../src/main/quests';
import { Stats } from '../src/main/stats';
import { Store } from '../src/main/store';
import { finisherFor } from '../src/renderer/finishers';
import { Surprises, type Surprise } from '../src/renderer/surprises';
import { MAX_LEVEL, levelFor } from '../src/shared/levels';

const dir = mkdtempSync(join(tmpdir(), 'claude-whipper-play-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('a bot goes up a level after more and more turns', () => {
  assert.deepEqual([0, 2, 3, 9, 10, 49, 50, 999].map(levelFor), [1, 1, 2, 2, 3, 4, 5, 9]);
  assert.equal(levelFor(100_000), MAX_LEVEL);
});

test('levels are counted per project, and can be forgotten', () => {
  const unlocked: string[] = [];
  const path = join(dir, 'levels.json');
  const stats = new Stats(path, (title) => unlocked.push(title));
  for (let i = 0; i < 50; i++) stats.finish('claude', 'shop');
  for (let i = 0; i < 4; i++) stats.finish('codex', 'api');
  stats.finish('codex');
  assert.equal(stats.level('shop'), 5);
  assert.equal(stats.level('unknown'), 1);
  assert.ok(unlocked.includes('Senior Bot'));
  assert.deepEqual(stats.levels('en', (project) => project !== 'api'), ['shop: level 5, 50 turns']);
  stats.flush();
  const again = new Stats(path, () => {});
  assert.deepEqual(again.levels('vi', () => true), ['shop: cấp 5, 50 lượt', 'api: cấp 2, 4 lượt']);
  again.forgetProjects();
  assert.equal(again.level('shop'), 1);
  assert.equal(again.totals.finished.claude, 50);
});

test('a project may have any name', () => {
  const path = join(dir, 'names.json');
  const stats = new Stats(path, () => {});
  for (const name of ['__proto__', 'constructor', 'toString']) stats.finish('claude', name);
  stats.flush();
  const again = new Stats(path, () => {});
  assert.deepEqual([...again.totals.projects.keys()].sort(), ['__proto__', 'constructor', 'toString']);
});

/** Quests with a clock and dice that the test holds. */
function setup(name: string, possible: (kind: QuestKind) => boolean = () => true) {
  let now = new Date(2026, 2, 1, 12);
  let dice = 0;
  const done: string[] = [];
  const open = (): Quests =>
    new Quests(
      join(dir, name),
      possible,
      ({ kind }, streak) => done.push(streak === null ? kind : `${kind}, day ${streak}`),
      () => now,
      () => dice,
    );
  return {
    open,
    done,
    kinds: (quests: Quests) => quests.today.map(({ kind }) => kind),
    nextDay: () => (now = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9)),
    roll: (value: number) => (dice = value),
  };
}

test('three quests a day, and new ones the next day', () => {
  const { open, done, kinds, nextDay } = setup('quests.json');
  const quests = open();
  assert.deepEqual(kinds(quests), ['whips', 'coffees', 'turns']);
  for (let i = 0; i < 25; i++) quests.add('whips');
  quests.add('strokes');
  quests.add('coffees');
  assert.deepEqual(done, ['whips']);
  assert.deepEqual(quests.today.map(({ progress }) => progress), [20, 1, 0]);
  quests.flush();
  const again = open();
  assert.deepEqual(again.today.map(({ progress }) => progress), [20, 1, 0]);
  again.add('coffees');
  for (let i = 0; i < 5; i++) again.add('turns');
  assert.deepEqual(done.slice(1), ['coffees', 'turns, day 1']);
  assert.equal(again.streak, 1);
  nextDay();
  assert.deepEqual(kinds(again), ['combo', 'strokes', 'projects']);
  assert.equal(again.streak, 1);
});

test('good days add up, and a day off starts over', () => {
  const { open, done, nextDay } = setup('streak.json');
  const quests = open();
  const finishAll = (): void => {
    for (const { kind, goal } of quests.today) for (let i = 0; i < goal; i++) quests.add(kind);
  };
  finishAll();
  nextDay();
  finishAll();
  assert.equal(quests.streak, 2);
  nextDay();
  assert.equal(quests.streak, 2);
  nextDay();
  assert.equal(quests.streak, 0);
  finishAll();
  assert.match(done.at(-1) ?? '', /day 1$/);
});

test('a weapon or a project counts once a day', () => {
  const { open, done, roll } = setup('meet.json');
  roll(0.5);
  const quests = open();
  assert.deepEqual(quests.today.map(({ kind }) => kind), ['weapons', 'strokes', 'projects']);
  quests.meet('projects', 'shop');
  quests.meet('projects', 'shop');
  assert.deepEqual(done, []);
  quests.meet('projects', 'api');
  assert.deepEqual(done, ['projects']);
});

test('only quests that are possible, whatever the file says', () => {
  const { open, kinds, roll } = setup('odd.json', (kind) => kind !== 'beats' && kind !== 'strokes');
  roll(0.99);
  const broken = [null, 7, { kind: 'rob a bank' }, { kind: 'whips', progress: -3 }];
  writeFileSync(join(dir, 'odd.json'), JSON.stringify({ day: '2026-02-28', quests: broken, streak: 'x' }));
  const quests = open();
  assert.deepEqual(kinds(quests), ['force', 'coffees', 'answers']);
  assert.equal(quests.streak, 0);
  for (const text of ['{', '[]', 'null', '"x"']) {
    writeFileSync(join(dir, 'odd.json'), text);
    assert.equal(open().today.length, 3);
  }
});

test('long combos end with a bang', () => {
  assert.equal(finisherFor(8, 9), null);
  assert.equal(finisherFor(9, 10), 'lightning');
  // A whip at full force counts twice, and must not jump over it.
  assert.equal(finisherFor(9, 11), 'lightning');
  assert.equal(finisherFor(10, 11), null);
  assert.equal(finisherFor(24, 26), 'stamp');
  assert.equal(finisherFor(26, 27), null);
  assert.equal(finisherFor(49, 50), 'stamp');
});

test('surprises wait for a quiet moment, and a click ends them', () => {
  const solved: Surprise[] = [];
  const remarks: string[] = [];
  const surprises = new Surprises({
    remark: (text) => remarks.push(text),
    solved: (kind) => solved.push(kind),
  });
  const office = { desksFrom: 90, free: 200, carefree: true };
  const work = (minutes: number, rest: Partial<typeof office> = {}): void => {
    for (let i = 0; i < minutes * 60; i++) surprises.update(1, { ...office, ...rest });
  };
  work(120, { carefree: false });
  assert.equal(surprises.active, false);
  work(19);
  assert.equal(surprises.active, false);
  for (let i = 0; i < 27 * 60 && !surprises.active; i++) surprises.update(1, office);
  assert.ok(surprises.kind);
  assert.equal(remarks.length, 1);
  assert.equal(surprises.fix(200, 85), false);
  assert.equal(surprises.fix(66, 85), true);
  assert.equal(solved.length, 1);
  assert.equal(surprises.kind, null);
  work(0.1);
  assert.equal(surprises.active, false);
  // A question is more important.
  surprises.start('blackout');
  surprises.update(1, { ...office, carefree: false });
  assert.equal(surprises.kind, null);
});

test('no room, no surprise', () => {
  const surprises = new Surprises({ remark: () => {}, solved: () => {} });
  for (let i = 0; i < 10_000; i++) surprises.update(1, { desksFrom: 90, free: 20, carefree: true });
  assert.equal(surprises.active, false);
});

test('your own lines are cut to what the font can draw', () => {
  const stored = (lines: unknown): unknown => {
    const path = join(dir, 'lines.json');
    writeFileSync(path, JSON.stringify({ lines }));
    return new Store(path).get('lines');
  };
  assert.deepEqual(stored({ shout: ['Nhanh lên!', '  ', 7, 'A line that is much too long'], done: 'x' }), {
    shout: ['Nhanh lên!', 'A line that is much'],
    answer: [],
    done: [],
  });
  assert.deepEqual(stored(null), { shout: [], answer: [], done: [] });
  const many = stored({ answer: Array.from({ length: 50 }, (_, i) => `Line ${i}`) }) as { answer: string[] };
  assert.equal(many.answer.length, 20);
});
