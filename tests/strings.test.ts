import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decompose, drawable, letters } from '../src/shared/letters';
import { roughTime, say, sayLabel, texts } from '../src/shared/strings';
import { textRise, textWidth } from '../src/renderer/font';

test('every translation has the same blanks as the English text', () => {
  const blanks = (text: string): string[] => (text.match(/\{\d\}/g) ?? []).sort();
  for (const [english, vietnamese] of texts()) {
    assert.deepEqual(blanks(vietnamese), blanks(english), english);
  }
});

test('the pixel font can draw every translation', () => {
  for (const [, vietnamese] of texts()) {
    assert.equal(drawable(vietnamese, 1000), vietnamese);
  }
});

test('texts are said in the chosen language', () => {
  assert.equal(say('en', 'Done in {0}!', '4m'), 'Done in 4m!');
  assert.equal(say('vi', 'Done in {0}!', '4 phút'), 'Xong sau 4 phút!');
  assert.equal(roughTime('vi', 3900), '1h 5p');
  assert.equal(sayLabel('vi', 'Allow Bash?'), 'Duyệt Bash?');
  assert.equal(sayLabel('vi', 'Thinking...'), 'Đang nghĩ...');
  // Labels of other programs may look like anything.
  assert.equal(sayLabel('vi', 'toString'), 'toString');
  assert.equal(sayLabel('vi', 'Deploying'), 'Deploying');
});

test('labels keep Vietnamese letters and lose what the font lacks', () => {
  assert.equal(drawable('Đang  chạy\nthử…', 40), 'Đang chạy thử...');
  assert.equal(drawable('ship it 🚀', 40), 'ship it ?');
  assert.equal(drawable('naïve façade', 40), 'naïve facade');
  assert.equal(drawable('Tiê\u0301ng Viê\u0323t', 6), 'Tiếng');
  assert.equal(drawable('', 5), '');
});

test('an accented letter is as wide as a plain one', () => {
  const { base, accents } = decompose('ệ');
  assert.equal(base, 'e');
  assert.equal(accents.length, 2);
  assert.equal(letters('Việt').length, 4);
  assert.equal(textWidth('Việt'), textWidth('Viet'));
  assert.equal(textRise('viet'), 0);
  assert.ok(textRise('Ấ') > textRise('ấ'));
});
