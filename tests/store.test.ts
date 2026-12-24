import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Store } from '../src/main/store';
import { ruleFor } from '../src/shared/projects';

const dir = mkdtempSync(join(tmpdir(), 'claude-whipper-store-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function open(name: string, content: unknown): Store {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(content));
  return new Store(path);
}

test('a config from before the sound settings keeps its values and gains the defaults', () => {
  const store = open('old.json', { port: 5000, muted: true, alwaysOnTop: false, position: null });
  assert.equal(store.get('port'), 5000);
  assert.equal(store.get('muted'), true);
  assert.equal(store.get('alwaysOnTop'), false);
  assert.equal(store.get('volume'), 'medium');
  assert.equal(store.get('voice'), true);
  assert.equal(store.get('typing'), false);
});

test('malformed sound settings fall back one by one', () => {
  const store = open('bad.json', { volume: 'deafening', voice: 'yes', typing: true });
  assert.equal(store.get('volume'), 'medium');
  assert.equal(store.get('voice'), true);
  assert.equal(store.get('typing'), true);
});

test('a birthday is a day of the year, or nothing', () => {
  const stored = (birthday: unknown): string => open('birthday.json', { birthday }).get('birthday');
  assert.equal(stored('02-29'), '02-29');
  assert.equal(stored('12-31'), '12-31');
  for (const bad of ['02-30', '13-01', '00-10', '1990-05-01', 7, null]) assert.equal(stored(bad), '');
});

test('changes are written to disk together', () => {
  const store = open('write.json', {});
  store.update({ volume: 'low', voice: false });
  const saved = JSON.parse(readFileSync(store.path, 'utf8'));
  assert.equal(saved.volume, 'low');
  assert.equal(saved.voice, false);
  assert.equal(saved.port, 4789);
});

test('sounds and project rules keep what makes sense', () => {
  const store = open('rules.json', {
    sounds: { question: 'bird', done: 'explosion' },
    projects: {
      shop: { mark: 'pinned', color: 'teal', secret: 1 },
      constructor: { mark: 'hidden' },
      nothing: {},
      odd: 5,
    },
  });
  assert.deepEqual(store.get('sounds'), { question: 'bird', done: 'chime', error: 'low' });
  assert.deepEqual(store.get('projects'), {
    shop: { mark: 'pinned', color: 'teal' },
    constructor: { mark: 'hidden' },
  });
  assert.deepEqual(ruleFor(store.get('projects'), 'shop'), { mark: 'pinned', color: 'teal' });
  assert.deepEqual(ruleFor({}, 'constructor'), {});
  assert.deepEqual(ruleFor(store.get('projects'), undefined), {});
  // The settings window sends the whole table when one rule changes.
  assert.deepEqual(store.accept({ projects: { shop: { mark: undefined, color: 'red' } } }), {
    projects: { shop: { color: 'red' } },
  });
});
