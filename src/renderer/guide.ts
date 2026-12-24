import type { Text } from '../shared/strings';
import { AGENTS, type SettingsApi, type SettingsPayload, type Size } from '../shared/types';
import { drawBotSheet } from './bot-art';
import { drawDevSheet } from './dev-art';
import { card, checkbox, el, select } from './settings-kit';
import { rowsFor } from './settings-rows';
import { BOT_LAYOUT, DEV_LAYOUT, SpriteSheet, type DevAnimation } from './sprites';
import { STATE_SIGNS, signPath, type StateSign } from './state-signs';

declare global {
  interface Window {
    readonly settings: SettingsApi;
  }
}

/** The guide that opens on the first start, one step at a time. It writes the usual settings. */

const api = window.settings;
const page = document.getElementById('step') as HTMLElement;
const bar = document.getElementById('steps') as HTMLElement;
const stage = document.getElementById('stage') as HTMLCanvasElement;
let now: SettingsPayload;
let step = 0;
const { say, row, toggle, agentRow, languageRow, loginRow } = rowsFor(() => now, api);

const text = (line: Text, ...values: string[]): HTMLElement => el('p', {}, say(line, ...values));
const note = (line: Text): HTMLElement =>
  el('div', { className: 'row' }, el('div', { className: 'label' }, say(line)));

const LEGEND: readonly (readonly [StateSign, Text])[] = [
  ['works', 'It works.'],
  ['asks', 'It needs you.'],
  ['done', 'It is done.'],
  ['failed', 'Something failed.'],
  ['rests', 'It rests.'],
];

function legendRow([sign, meaning]: (typeof LEGEND)[number]): HTMLElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 7 7');
  svg.style.color = STATE_SIGNS[sign].color;
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', signPath(sign));
  svg.append(path);
  const picture = el('div', { className: 'sign' });
  picture.append(svg);
  return el('div', { className: 'row' }, picture, el('div', { className: 'label' }, say(meaning)));
}

function whoIsWho(): HTMLElement[] {
  const legend = card(...LEGEND.map(legendRow));
  legend.classList.add('legend');
  const whip = el('button', { type: 'button', id: 'whip', onclick: () => api.act('whip') }, say('Crack the Whip'));
  const label = el('div', { className: 'label' });
  label.append(el('small', {}, say('Only a picture and a sound. Nothing is sent to your terminal.')));
  return [
    text('You stand at one end of the screen. Your coding agents sit at the other, each session at a desk of its own.'),
    legend,
    text('Move the mouse over someone to see a few buttons. Everywhere else, clicks go through.'),
    card(el('div', { className: 'row' }, label, whip)),
  ];
}

function connect(): HTMLElement[] {
  const present = AGENTS.filter((agent) => now.hooks[agent].status !== 'missing');
  if (present.length === 0) return [text('No coding agent found on this computer. Connect one later in the menu.')];
  return [
    text('Hooks tell the overlay what an agent is doing. You are asked before anything changes, and a second click undoes it.'),
    card(...present.map(agentRow)),
  ];
}

const SIZES: readonly (readonly [Size, Text])[] = [
  ['small', 'Small'],
  ['medium', 'Medium'],
  ['large', 'Large'],
];

function makeItYours(): HTMLElement[] {
  const { values } = now;
  const sizes = SIZES.map(([size, name]) => [size, say(name)] as const);
  return [
    text('All of this, and much more, is in the settings.'),
    card(
      languageRow(),
      row('size', 'Size', select(sizes, values.size, (size) => api.change({ size }))),
      row('sound', 'Sound on', checkbox(!values.muted, (on) => api.change({ muted: !on }))),
      toggle('swapped', 'Bots on the Left'),
      toggle('close', 'Stand Close Together'),
      toggle('bigText', 'Bigger Text'),
      toggle('stateSigns', 'Show States as Shapes', 'For everyone who cannot tell the colours apart.'),
      toggle('reduceMotion', 'Reduce Flashes and Shaking'),
    ),
  ];
}

function goodToKnow(): HTMLElement[] {
  const mac = now.platform === 'darwin';
  const { hotkey } = now.values;
  const keys = hotkey.replace('CommandOrControl', mac ? 'Cmd' : 'Ctrl').replaceAll('+', ' + ');
  const shortcut = say('Press {0} to crack the whip from anywhere.', keys);
  return [
    card(
      note(
        mac
          ? 'Everything is in a menu. Look for the little robot in the menu bar.'
          : 'Everything is in a menu. Look for the little robot next to the clock.',
      ),
      hotkey && now.hotkeysActive.hotkey
        ? el('div', { className: 'row' }, el('div', { className: 'label' }, shortcut))
        : null,
      loginRow(),
      toggle('checkUpdates', 'Tell me about new versions', 'Asks GitHub once a week. Nothing about you is sent.'),
    ),
  ];
}

const STEPS: readonly (readonly [Text, () => HTMLElement[]])[] = [
  ['Who Is Who', whoIsWho],
  ['Connect Your Agents', connect],
  ['Make It Yours', makeItYours],
  ['Good to Know', goodToKnow],
];

function go(to: number): void {
  if (to >= STEPS.length) return window.close();
  step = to;
  render();
  page.scrollTop = 0;
  // So that a screen reader starts at the top of the new step.
  page.querySelector('h1')?.focus();
}

function render(): void {
  document.documentElement.lang = now.language;
  document.title = say('Welcome');
  const [title, rows] = STEPS[step] ?? STEPS[0]!;
  const focused = document.activeElement?.id;
  const { scrollTop } = page;
  page.replaceChildren(el('h1', { tabIndex: -1 }, say(title)), ...rows());
  page.scrollTop = scrollTop;
  const last = step === STEPS.length - 1;
  bar.replaceChildren(
    el('span', {}, `${step + 1} / ${STEPS.length}`),
    ...(step === 0 ? [] : [el('button', { type: 'button', id: 'back', onclick: () => go(step - 1) }, say('Back'))]),
    el(
      'button',
      { type: 'button', id: 'next', className: 'main', onclick: () => go(step + 1) },
      say(last ? 'Done' : 'Next'),
    ),
  );
  if (focused) document.getElementById(focused)?.focus();
}

const bots = (['claude', 'codex', 'cursor'] as const).map(
  (agent) => new SpriteSheet(drawBotSheet(agent, 'plain'), BOT_LAYOUT),
);
let dev = { look: '', sheet: null as SpriteSheet<DevAnimation> | null };

/** You and a few of the bots. */
function drawStage(): void {
  const ctx = stage.getContext('2d');
  if (!ctx) return;
  const { character, hair, hairColor, clothes } = now.values;
  const look = { character, hair, hairColor, clothes, outfit: 'plain', handle: false, blankBand: false } as const;
  const key = JSON.stringify(look);
  if (dev.look !== key) dev = { look: key, sheet: new SpriteSheet(drawDevSheet(look), DEV_LAYOUT) };
  const calm = now.values.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const time = calm ? 0 : performance.now() / 1000;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, stage.width, stage.height);
  dev.sheet?.draw(ctx, 'idle', time, 4, 8);
  bots.forEach((bot, i) => bot.draw(ctx, i === 0 ? 'cheer' : 'idle', time + i, 92 + i * 56, 12));
}

api.onUpdate((payload) => {
  // Redrawing would close an open list, so only do it for something new.
  if (JSON.stringify(payload) === JSON.stringify(now)) return;
  now = payload;
  render();
});
void api.load().then((payload) => {
  now = payload;
  render();
  drawStage();
  window.setInterval(drawStage, 160);
});
