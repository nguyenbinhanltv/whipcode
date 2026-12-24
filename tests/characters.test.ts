import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { Packs, packName } from '../src/main/packs';
import { BOT_LAYOUT, DEV_LAYOUT } from '../src/renderer/sprites';
import { SHEET_SIZES } from '../src/shared/types';

let folder = '';
let packs = new Packs('');
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'claude-whipper-packs-'));
  packs = new Packs(join(folder, 'packs'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Only the start of a PNG, which is all that is checked. */
function png([width, height]: readonly [number, number]): Uint8Array {
  const data = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}
const { dev, bot } = SHEET_SIZES;

test('the sizes asked of a PNG are those of the layouts', () => {
  for (const [layout, size] of [
    [DEV_LAYOUT, dev],
    [BOT_LAYOUT, bot],
  ] as const) {
    const animations = Object.values(layout.animations);
    const columns = Math.max(...animations.map(({ frames }) => frames));
    const rows = Math.max(...animations.map(({ row }) => row)) + 1;
    assert.deepEqual([columns * layout.cellWidth, rows * layout.cellHeight], [...size]);
  }
});

test('a pack keeps the PNGs with known names', () => {
  const added = packs.add('Office Cats', [
    { name: 'Dev-Sheet.png', data: png(dev) },
    { name: 'claude-sheet.png', data: png(bot) },
    { name: 'preview.png', data: png([10, 10]) },
  ]);
  assert.deepEqual(added, { pack: 'Office Cats' });
  assert.deepEqual(packs.list(), ['Office Cats']);
  assert.deepEqual(readdirSync(packs.path('Office Cats')).sort(), ['claude-sheet.png', 'dev-sheet.png']);
  assert.ok(packs.read('Office Cats', 'dev'));
  assert.ok(packs.read('Office Cats', 'claude'));
  assert.equal(packs.read('Office Cats', 'codex'), null);
});

test('bot-sheet.png stands in for every agent without a PNG', () => {
  packs.add('Robots', [{ name: 'bot-sheet.png', data: png(bot) }]);
  assert.ok(packs.read('Robots', 'codex'));
  assert.equal(packs.read('Robots', 'dev'), null);
});

test('one bad file refuses the whole pack', () => {
  const good = { name: 'dev-sheet.png', data: png(dev) };
  for (const [files, problem] of [
    [[], 'nothing'],
    [[{ name: '../evil.png', data: png(dev) }], 'nothing'],
    [[good, { name: 'codex-sheet.png', data: png(dev) }], 'size'],
    [[good, { name: 'codex-sheet.png', data: new Uint8Array(40) }], 'size'],
    [[{ name: 'dev-sheet.png', data: new Uint8Array() }], 'size'],
  ] as const) {
    assert.deepEqual(packs.add('Bad', files), { problem });
  }
  assert.equal(existsSync(join(folder, 'packs')), false);
});

test('a pack cannot leave its folder', () => {
  assert.equal(packName('../../etc'), 'etc');
  assert.equal(packName('  Mèo sếp! '), 'Mèo sếp');
  assert.equal(packName('..'), '');
  writeFileSync(join(folder, 'dev-sheet.png'), png(dev));
  mkdirSync(join(folder, 'packs'));
  for (const name of ['..', '.', '', '../packs']) assert.equal(packs.read(name, 'dev'), null, name);
  assert.deepEqual(packs.add('..', [{ name: 'dev-sheet.png', data: png(dev) }]), { problem: 'nothing' });
});
