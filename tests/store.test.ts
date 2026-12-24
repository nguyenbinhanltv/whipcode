import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Store } from '../src/main/store';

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

test('changes are written to disk together', () => {
  const store = open('write.json', {});
  store.update({ volume: 'low', voice: false });
  const saved = JSON.parse(readFileSync(store.path, 'utf8'));
  assert.equal(saved.volume, 'low');
  assert.equal(saved.voice, false);
  assert.equal(saved.port, 4789);
});
