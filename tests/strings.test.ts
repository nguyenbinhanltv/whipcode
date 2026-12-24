import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decompose, drawable, letters } from '../src/shared/letters';
import { TRANSLATIONS, languageOf, roughTime, say, sayLabel } from '../src/shared/strings';
import { textRise, textWidth } from '../src/renderer/font';

/** Every English text with its translation into every language. */
const texts = Object.entries(TRANSLATIONS).flatMap(([language, translations]) =>
  Object.entries(translations).map(([english, translation]) => ({ language, english, translation })),
);

test('every translation has the same blanks as the English text', () => {
  const blanks = (text: string): string[] => (text.match(/\{\d\}|[$%]WHIPPER_\w+/g) ?? []).sort();
  for (const { english, translation } of texts) {
    assert.deepEqual(blanks(translation), blanks(english), translation);
  }
});

test('the pixel font can draw every translation', () => {
  for (const { translation } of texts) {
    assert.equal(drawable(translation, 1000), translation);
  }
});

test('what a bot says fits into its bubble', () => {
  // The first texts of the list, up to the surprises.
  const spoken = Object.keys(TRANSLATIONS.vi);
  const bubbles = new Set(spoken.slice(0, spoken.indexOf('Standup time!') + 1));
  const values: Record<string, string> = {
    'Allow {0}?': 'Bash',
    'Denied: {0}': 'Bash',
    'Asleep till {0}': '17:05',
    'Watching {0} jobs': '2',
    '{0} helpers': '3',
    'Exit code {0}': '127',
  };
  for (const { language, english, translation } of texts) {
    if (!bubbles.has(english)) continue;
    const said = translation.replace('{0}', values[english] ?? '12m');
    // Side desks have room for 17. What is gone in a moment may be cut there.
    const limit = english.endsWith('!') || english === 'Who hit the switch?' ? 20 : 17;
    assert.ok([...said].length <= limit, `${language}: ${said}`);
  }
});

test('texts are said in the chosen language', () => {
  assert.equal(say('en', 'Done in {0}!', '4m'), 'Done in 4m!');
  assert.equal(say('vi', 'Done in {0}!', '4 phút'), 'Xong sau 4 phút!');
  assert.equal(roughTime('vi', 3900), '1h 5p');
  assert.equal(sayLabel('vi', 'Allow Bash?'), 'Duyệt Bash?');
  assert.equal(sayLabel('vi', 'Thinking...'), 'Đang nghĩ...');
  assert.equal(sayLabel('fr', 'Allow Bash?'), 'OK pour Bash ?');
  assert.equal(sayLabel('de', 'Exit code 2'), 'Exit-Code 2');
  assert.deepEqual(['pt-BR', 'pt_PT', 'de', 'ja-JP', ''].map(languageOf), ['pt', 'pt', 'de', 'en', 'en']);
  // Labels of other programs may look like anything.
  assert.equal(sayLabel('vi', 'toString'), 'toString');
  assert.equal(sayLabel('vi', 'Deploying'), 'Deploying');
});

test('labels keep Vietnamese letters and lose what the font lacks', () => {
  assert.equal(drawable('Đang  chạy\nthử…', 40), 'Đang chạy thử...');
  assert.equal(drawable('ship it 🚀', 40), 'ship it ?');
  assert.equal(drawable('naïve façade, Straße, ¿qué?', 40), 'naïve façade, Straße, ¿qué?');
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
