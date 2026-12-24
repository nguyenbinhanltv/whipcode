import { isSafeAccelerator } from '../shared/accelerator';
import { say as translate, type Language, type Text } from '../shared/strings';
import {
  AGENTS,
  MAX_DESKS,
  VOLUMES,
  WEAPONS,
  type Agent,
  type HookStatus,
  type Preferences,
  type SettingsApi,
  type SettingsPayload,
  type Size,
  type Volume,
  type Weapon,
} from '../shared/types';
import { drawWeapon } from './props';
import { characterSection, drawCharacter } from './settings-character';
import { card, checkbox, el, select } from './settings-kit';
import { Whip } from './whip';

declare global {
  interface Window {
    readonly settings: SettingsApi;
  }
}

/** The settings window. Every control writes at once, and shows what the app made of it. */

const api = window.settings;
const form = document.getElementById('form') as HTMLElement;
let now: SettingsPayload;
let recording = false;

const say = (text: Text, ...values: (string | number)[]): string =>
  translate(now.language, text, ...values);

const section = (title: Text, ...rows: (HTMLElement | null)[]): HTMLElement =>
  el('section', { id: `section-${title.toLowerCase()}` }, el('h2', {}, say(title)), card(...rows));

/** Scrolls to a section by its English title in small letters. */
const show = (name: string): void =>
  document.getElementById(`section-${name}`)?.scrollIntoView({ block: 'start' });

/** A labelled control. The id also keeps the focus where it was when the page is redrawn. */
function row(id: string, title: Text, control: HTMLElement, note?: Text): HTMLElement {
  control.id = id;
  const label = el('label', { htmlFor: id }, say(title));
  if (note) label.append(el('small', {}, say(note)));
  return el('div', { className: 'row' }, label, control);
}

type Flag = { [K in keyof Preferences]: Preferences[K] extends boolean ? K : never }[keyof Preferences];

const toggle = (key: Flag, title: Text, note?: Text): HTMLElement =>
  row(key, title, checkbox(now.values[key], (on) => api.change({ [key]: on })), note);

// -- Shortcut -------------------------------------------------------------------

const mac = (): boolean => now.platform === 'darwin';

const readable = (accelerator: string): string =>
  accelerator.replace('CommandOrControl', mac() ? 'Cmd' : 'Ctrl').replaceAll('+', ' + ');

const NAMED_KEYS: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};
const PLAIN_KEYS = /^(?:F\d{1,2}|Space|Tab|Home|End|PageUp|PageDown|Insert|Delete)$/;

/** What Electron calls the pressed keys, or null while only modifiers are down. */
function acceleratorOf(event: KeyboardEvent): string | null {
  const { code } = event;
  const letter = /^(?:Key|Digit)(\w)$/.exec(code)?.[1];
  const key = letter ?? NAMED_KEYS[code] ?? (PLAIN_KEYS.test(code) ? code : null);
  if (key === null) return null;
  const main = mac() ? event.metaKey : event.ctrlKey;
  return [
    ...(main ? ['CommandOrControl'] : []),
    ...(mac() && event.ctrlKey ? ['Control'] : []),
    ...(!mac() && event.metaKey ? ['Super'] : []),
    ...(event.altKey ? ['Alt'] : []),
    ...(event.shiftKey ? ['Shift'] : []),
    key,
  ].join('+');
}

function shortcutRow(): HTMLElement {
  const { hotkey } = now.values;
  const label = el('div', { className: 'label' }, say('Shortcut'));
  if (recording) {
    const keys = mac() ? 'Cmd, Ctrl, Option' : 'Ctrl, Alt, Win';
    label.append(el('small', {}, say('Use at least one of {0} with another key, or a function key.', keys)));
  } else if (hotkey && !now.hotkeyActive) {
    const text = say('Another app uses this shortcut, or it is not allowed.');
    label.append(el('small', { className: 'warning' }, text));
  }
  const stop = (): void => {
    recording = false;
    render();
  };
  const record = el(
    'button',
    { type: 'button', id: 'record', onclick: () => ((recording = !recording), render()) },
    say(recording ? 'Press the keys' : 'Record...'),
  );
  record.addEventListener('keydown', (event) => {
    if (!recording) return;
    event.preventDefault();
    if (event.code === 'Escape') return stop();
    const accelerator = acceleratorOf(event);
    // Keep waiting while it would take over a key that people type with.
    if (accelerator === null || !isSafeAccelerator(accelerator)) return;
    recording = false;
    api.change({ hotkey: accelerator });
  });
  record.addEventListener('blur', () => recording && stop());
  const remove = el(
    'button',
    { type: 'button', id: 'no-shortcut', onclick: () => api.change({ hotkey: '' }) },
    say('Remove'),
  );
  return el(
    'div',
    { className: 'row' },
    label,
    el('kbd', {}, hotkey ? readable(hotkey) : say('No shortcut')),
    record,
    ...(hotkey ? [remove] : []),
  );
}

// -- Weapons --------------------------------------------------------------------

const PREVIEW = { width: 60, height: 34 } as const;
const WEAPON_NAMES: Record<Weapon, Text> = {
  whip: 'Whip',
  feather: 'Feather',
  keyboard: 'Keyboard',
  fish: 'Fish',
};
const previews = new Map<Weapon, HTMLCanvasElement>();
const coil = new Whip({ offset: 0 }, () => {}, () => {});

function drawPreviews(): void {
  const time = performance.now() / 1000;
  for (const [weapon, canvas] of previews) {
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, PREVIEW.width, PREVIEW.height);
    if (weapon === 'whip') {
      ctx.translate(-36, -70);
      coil.draw(ctx, 'whip', time);
    } else {
      const hovered = canvas.parentElement?.matches(':hover, :focus-visible');
      const turns = hovered ? Math.floor(time * 6) : 0;
      ctx.scale(2, 2);
      drawWeapon(ctx, weapon, PREVIEW.width / 4, PREVIEW.height / 4, turns);
    }
  }
}

function weaponCards(): HTMLElement {
  const cards = WEAPONS.map((weapon) => {
    const canvas = previews.get(weapon) ?? el('canvas', PREVIEW);
    previews.set(weapon, canvas);
    const button = el(
      'button',
      {
        type: 'button',
        id: `weapon-${weapon}`,
        role: 'radio',
        ariaChecked: String(now.values.weapon === weapon),
        onclick: () => {
          api.change({ weapon });
          api.act('whip');
        },
      },
      canvas,
      say(WEAPON_NAMES[weapon]),
    );
    return button;
  });
  return el(
    'section',
    {},
    el('h2', {}, say('Weapon')),
    el('p', {}, say('Pick one to try it on the bot.')),
    el('div', { className: 'weapons', role: 'radiogroup', ariaLabel: say('Weapon') }, ...cards),
  );
}

// -- The page -------------------------------------------------------------------

const SIZES: readonly (readonly [Size, Text])[] = [
  ['small', 'Small'],
  ['medium', 'Medium'],
  ['large', 'Large'],
];
const VOLUME_NAMES: Record<Volume, Text> = { low: 'Low', medium: 'Medium', high: 'High' };

const HOOK_LABELS: Record<HookStatus, Text> = {
  missing: 'not installed',
  off: 'Connect',
  on: 'Disconnect',
  outdated: 'Update',
  broken: 'settings file has an error',
};

/** What is known about the connection to an agent, and what to do about it. */
function connectionNote(agent: Agent): HTMLElement {
  const { heard, disabled, test } = now.hooks[agent];
  const note = (text: Text, ...values: string[]): HTMLElement => el('small', {}, say(text, ...values));
  const warning = (text: Text): HTMLElement => el('small', { className: 'warning' }, say(text));
  if (disabled) return warning('Its settings switch all hooks off: disableAllHooks.');
  if (test === 'running') return note('Testing...');
  if (test === 'lost') return warning('The test did not arrive. Something on this computer stops the hooks.');
  if (test === 'arrived') return note('The test has arrived. Watch the new bot.');
  if (heard !== null) {
    const time = new Date(heard).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return note('Last news at {0}', time);
  }
  return agent === 'codex'
    ? note('No news yet. Codex skips new hooks until you approve them: run /hooks in Codex.')
    : note('No news yet. Sessions that were already open may need a restart.');
}

function agentRow(agent: Agent): HTMLElement {
  const { name, status, test } = now.hooks[agent];
  const label = el('div', { className: 'label' }, name);
  if (status === 'missing' || status === 'broken') {
    return el('div', { className: 'row' }, label, el('small', {}, say(HOOK_LABELS[status])));
  }
  if (status === 'on') label.append(connectionNote(agent));
  const button = el(
    'button',
    { type: 'button', id: `connect-${agent}`, onclick: () => api.connect(agent) },
    say(HOOK_LABELS[status]),
  );
  const busy = test === 'running';
  const testing = { type: 'button', id: `test-${agent}`, disabled: busy, onclick: () => api.test(agent) } as const;
  const tests = status === 'on' ? [el('button', testing, say('Test'))] : [];
  return el('div', { className: 'row' }, label, ...tests, button);
}

/** Without the port, nothing below can work. */
function portRow(): HTMLElement | null {
  const { portTaken } = now;
  if (portTaken === null) return null;
  const text = say(
    'Another program uses port {0}, so no hook can arrive. Quit it, or change the port in the settings file.',
    portTaken,
  );
  return el('div', { className: 'row' }, el('div', { className: 'label warning' }, text));
}

function quietRow(): HTMLElement {
  const { quietHours } = now.values;
  const hours = quietHours ?? { from: '22:00', to: '07:00' };
  const time = (key: 'from' | 'to'): HTMLElement => {
    const input = el('input', { type: 'time', id: `quiet-${key}`, value: hours[key], ariaLabel: say(key) });
    input.addEventListener('change', () => {
      if (input.value) api.change({ quietHours: { ...hours, [key]: input.value } });
    });
    return input;
  };
  const box = checkbox(quietHours !== null, (on) => api.change({ quietHours: on ? hours : null }));
  const result = row('quiet', 'Quiet hours', box);
  if (quietHours) box.before(time('from'), say('to'), time('to'));
  return result;
}

function countdownRow(): HTMLElement {
  const { deadline } = now;
  const label = el('label', { htmlFor: 'countdown' }, say('Deadline'));
  if (deadline !== null) {
    const time = new Date(deadline).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const stop = { type: 'button', id: 'countdown', onclick: () => api.countDown(null) } as const;
    label.append(el('small', {}, say('Ends at {0}', time)));
    return el('div', { className: 'row' }, label, el('button', stop, say('Stop the Clock')));
  }
  const input = el('input', { type: 'number', min: '1', max: '240', value: '25', id: 'countdown' });
  const start = (): void => api.countDown(Number(input.value));
  return el(
    'div',
    { className: 'row' },
    label,
    input,
    say('minutes'),
    el('button', { type: 'button', id: 'start-countdown', onclick: start }, say('Start')),
  );
}

function silenceRow(): HTMLElement {
  const input = el('input', { type: 'number', min: '0', max: '120', value: String(now.values.silenceAfter) });
  input.addEventListener('change', () => api.change({ silenceAfter: Number(input.value) }));
  const result = row('silence', 'Remind me after a silence of', input);
  result.append(say('minutes (0 for never)'));
  return result;
}

function opacityRow(): HTMLElement {
  const range = el('input', { type: 'range', min: '20', max: '100', step: '5' });
  range.value = String(now.values.opacity);
  const shown = el('output', {}, `${now.values.opacity}%`);
  range.addEventListener('input', () => (shown.value = `${range.value}%`));
  range.addEventListener('change', () => api.change({ opacity: Number(range.value) }));
  const result = row('opacity', 'Opacity', range);
  result.append(shown);
  return result;
}

function render(): void {
  const { values } = now;
  document.documentElement.lang = now.language;
  document.title = say('Claude Whipper Settings');
  const focused = document.activeElement?.id;
  form.replaceChildren(
    section(
      'General',
      row(
        'language',
        'Language',
        select<Language | 'system'>(
          [
            ['system', say('Same as the System')],
            ['en', 'English'],
            ['vi', 'Tiếng Việt'],
          ],
          values.language ?? 'system',
          (language) => api.change({ language: language === 'system' ? null : language }),
        ),
      ),
      now.openAtLogin === null
        ? null
        : row('login', 'Open at Login', checkbox(now.openAtLogin, () => api.act('toggleOpenAtLogin'))),
      shortcutRow(),
      countdownRow(),
    ),
    section(
      'Agents',
      portRow(),
      ...AGENTS.map(agentRow),
      toggle(
        'usage',
        'Show context and limits',
        now.statusLineTaken
          ? 'Your own status line is in the way. The README shows how to combine them.'
          : 'For Claude Code in a terminal. Uses its status line.',
      ),
    ),
    characterSection(now, say, api),
    weaponCards(),
    section(
      'Look',
      row(
        'size',
        'Size',
        select(SIZES.map(([size, text]) => [size, say(text)] as const), values.size, (size) =>
          api.change({ size }),
        ),
      ),
      opacityRow(),
      row(
        'desks',
        'Desks',
        select(
          Array.from({ length: MAX_DESKS }, (_, i) => [i + 1, String(i + 1)] as const),
          values.desks,
          (desks) => api.change({ desks }),
        ),
      ),
      toggle('alwaysOnTop', 'Always on Top'),
      toggle('reduceMotion', 'Reduce Flashes and Shaking'),
      mac() ? toggle('hideOverFullScreen', 'Hide over Full-Screen Apps') : null,
      toggle('hideFromCapture', 'Hide from Screen Recording'),
    ),
    section(
      'Sound',
      row('sound', 'Sound on', checkbox(!values.muted, (on) => api.change({ muted: !on }))),
      row(
        'volume',
        'Volume',
        select(VOLUMES.map((volume) => [volume, say(VOLUME_NAMES[volume])] as const), values.volume, (volume) =>
          api.change({ volume }),
        ),
      ),
      toggle('voice', 'Beep Voices'),
      toggle('typing', 'Typing Sound'),
      quietRow(),
    ),
    section('Reminders', toggle('remindQuestions', 'Remind me of open questions'), silenceRow()),
    section(
      'Journal',
      toggle('journal', 'Keep a journal of time per project', 'It stays on this computer.'),
    ),
    el(
      'footer',
      {},
      say('Version {0}', now.version),
      el('button', { type: 'button', id: 'file', onclick: () => api.act('openFile') }, say('Open Settings File')),
    ),
  );
  if (focused) document.getElementById(focused)?.focus();
  drawPreviews();
  drawCharacter();
}

api.onShow(show);
api.onUpdate((payload) => {
  // Redrawing would close an open list, so only do it for something new.
  if (JSON.stringify(payload) === JSON.stringify(now)) return;
  now = payload;
  if (!recording) render();
});
void api.load().then((payload) => {
  now = payload;
  render();
  show(window.location.hash.slice(1));
  window.setInterval(() => {
    drawPreviews();
    drawCharacter();
  }, 120);
});
