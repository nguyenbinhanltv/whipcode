import { isSafeAccelerator } from '../shared/accelerator';
import {
  PROJECT_COLORS,
  ruleFor,
  type ProjectColor,
  type ProjectMark,
  type ProjectRule,
} from '../shared/projects';
import { say as translate, type Language, type Text } from '../shared/strings';
import {
  AGENTS,
  BACKDROPS,
  LINES,
  MAX_DESKS,
  MAX_COMMAND,
  MAX_LABEL_LENGTH,
  NEWS,
  SOUNDS,
  VOLUMES,
  WEAPONS,
  type Agent,
  type Backdrop,
  type HookStatus,
  type Hotkey,
  type News,
  type Preferences,
  type SettingsApi,
  type SettingsPayload,
  type Size,
  type Sound,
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
let recording: Hotkey | null = null;
/** Replacing the button that has the focus blurs it, which is not you leaving it. */
let rendering = false;

const say = (text: Text, ...values: (string | number)[]): string =>
  translate(now.language, text, ...values);

const section = (title: Text, ...rows: (HTMLElement | null)[]): HTMLElement =>
  el('section', { id: `section-${title.toLowerCase()}` }, el('h2', {}, say(title)), card(...rows));

const timeText = (time: number): string =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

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

function shortcutRow(name: Hotkey, title: Text, id: string, note?: Text): HTMLElement {
  const hotkey = now.values[name];
  const label = el('div', { className: 'label' }, say(title));
  if (recording === name) {
    const keys = mac() ? 'Cmd, Ctrl, Option' : 'Ctrl, Alt, Win';
    label.append(el('small', {}, say('Use at least one of {0} with another key, or a function key.', keys)));
  } else if (hotkey && !now.hotkeysActive[name]) {
    const text = say('Another app uses this shortcut, or it is not allowed.');
    label.append(el('small', { className: 'warning' }, text));
  } else if (note) {
    label.append(el('small', {}, say(note)));
  }
  const toggle = (): void => {
    recording = recording === name ? null : name;
    render();
  };
  const record = el(
    'button',
    { type: 'button', id: `record${id}`, onclick: toggle },
    say(recording === name ? 'Press the keys' : 'Record...'),
  );
  record.addEventListener('keydown', (event) => {
    if (recording !== name) return;
    event.preventDefault();
    if (event.code === 'Escape') return toggle();
    const accelerator = acceleratorOf(event);
    // Keep waiting while it would take over a key that people type with.
    if (accelerator === null || !isSafeAccelerator(accelerator)) return;
    recording = null;
    api.change({ [name]: accelerator });
  });
  record.addEventListener('blur', () => {
    if (!rendering && recording === name) toggle();
  });
  const clear = (): void => {
    recording = null;
    api.change({ [name]: '' });
  };
  const remove = el(
    'button',
    { type: 'button', id: `no-shortcut${id}`, onclick: clear },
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
  slipper: 'Honeycomb Slipper',
  duster: 'Feather Duster',
  fan: 'Palm Leaf Fan',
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
const BACKDROP_NAMES: Record<Backdrop, Text> = {
  none: 'No Background',
  cafe: 'Coffee Shop',
  servers: 'Server Room',
  beach: 'Beach',
};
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
    const time = timeText(heard);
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
  // The plugin for Claude Code reports without any hooks in its settings.
  if (status === 'on' || now.hooks[agent].heard !== null) label.append(connectionNote(agent));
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
    const time = timeText(deadline);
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

const NEWS_TITLES: Record<News, Text> = {
  question: 'Someone needs you',
  done: 'A turn is done',
  error: 'Something failed',
};
const SOUND_NAMES: Record<Sound, Text> = {
  doorbell: 'Doorbell',
  chime: 'Chime',
  low: 'Low Notes',
  harp: 'Harp',
  knock: 'Knock',
  bird: 'Bird',
  none: 'No Sound',
};

/** Plays the sound that was picked, so that nobody has to wait for the next failure to hear it. */
function newsRow(news: News): HTMLElement {
  const { sounds } = now.values;
  const options = SOUNDS.map((sound) => [sound, say(SOUND_NAMES[sound])] as const);
  const list = select(options, sounds[news], (sound) => {
    api.change({ sounds: { ...sounds, [news]: sound } });
    api.hearSound(sound);
  });
  return row(`sound-${news}`, NEWS_TITLES[news], list);
}

function snoozeRow(): HTMLElement {
  const { quietUntil } = now;
  const button = el(
    'button',
    { type: 'button', onclick: () => api.act('toggleSnooze') },
    say(quietUntil === null ? 'Start' : 'End Now'),
  );
  const result = row('snooze', 'Quiet for an Hour', button);
  const note =
    quietUntil === null
      ? say('No sounds and no notifications.')
      : say('It is quiet till {0}.', timeText(quietUntil));
  result.firstElementChild?.append(el('small', {}, note));
  return result;
}

// -- Projects -------------------------------------------------------------------

const COLOR_NAMES: Record<ProjectColor, Text> = {
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
};
const MARK_NAMES: Record<ProjectMark, Text> = {
  pinned: 'Always at a desk',
  muted: 'Muted',
  hidden: 'Hidden',
};
const entriesOf = <K extends string, V>(record: Record<K, V>): [K, V][] =>
  Object.entries(record) as [K, V][];

function projectRow(project: string): HTMLElement {
  const { projects } = now.values;
  const { mark, color } = ruleFor(projects, project);
  const change = (rule: { [K in keyof ProjectRule]: ProjectRule[K] | undefined }): void =>
    api.change({ projects: { ...projects, [project]: rule as ProjectRule } });
  const colors = select<ProjectColor | 'none'>(
    [['none', say('No colour')], ...entriesOf(COLOR_NAMES).map(([key, text]) => [key, say(text)] as const)],
    color ?? 'none',
    (next) => change({ mark, color: next === 'none' ? undefined : next }),
  );
  const marks = select<ProjectMark | 'none'>(
    [['none', say('As usual')], ...entriesOf(MARK_NAMES).map(([key, text]) => [key, say(text)] as const)],
    mark ?? 'none',
    (next) => change({ color, mark: next === 'none' ? undefined : next }),
  );
  colors.id = `color-${project}`;
  colors.ariaLabel = say('Colour of {0}', project);
  marks.id = `mark-${project}`;
  marks.ariaLabel = say('Rule for {0}', project);
  const dot = el('i', { className: 'dot' });
  dot.style.background = color ? PROJECT_COLORS[color] : 'transparent';
  return el('div', { className: 'row' }, dot, el('div', { className: 'label' }, project), colors, marks);
}

function projectRows(): HTMLElement[] {
  if (now.knownProjects.length > 0) return now.knownProjects.map(projectRow);
  const note = say('Projects appear here after their first session.');
  return [el('div', { className: 'row' }, el('div', { className: 'label' }, el('small', {}, note)))];
}

function notifyRow(): HTMLElement {
  const input = el('input', { type: 'number', min: '0', max: '240', value: String(now.values.notifyAfter) });
  input.addEventListener('change', () => api.change({ notifyAfter: Number(input.value) }));
  const result = row('notify', 'Notify me when a turn took', input);
  result.append(say('minutes (0 for never)'));
  return result;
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

/** A day and a month. The year is nobody's business. */
function birthdayRow(): HTMLElement {
  const { birthday } = now.values;
  const [month = '', day = ''] = birthday.split('-');
  const two = (value: number): string => String(value).padStart(2, '0');
  const monthName = (index: number): string =>
    new Date(2024, index, 1).toLocaleString(now.language, { month: 'long' });
  const change = (nextMonth: string, nextDay: string): void => {
    if (!nextMonth || !nextDay) return api.change({ birthday: '' });
    const last = new Date(2024, Number(nextMonth), 0).getDate();
    api.change({ birthday: `${nextMonth}-${two(Math.min(Number(nextDay), last))}` });
  };
  const days = select(
    Array.from({ length: 31 }, (_, i) => [two(i + 1), String(i + 1)] as const),
    day,
    (next) => change(month || '01', next),
  );
  days.id = 'birthday-day';
  days.ariaLabel = say('Birthday: day');
  days.hidden = !birthday;
  const months = select(
    [
      ['', say('No birthday')] as const,
      ...Array.from({ length: 12 }, (_, i) => [two(i + 1), monthName(i)] as const),
    ],
    month,
    (next) => change(next, day || '01'),
  );
  months.ariaLabel = say('Birthday: month');
  const note = 'Party hats and a cake on that day. It stays on this computer.';
  const result = row('birthday', 'Birthday', months, note);
  months.before(days);
  return result;
}

const LINE_TITLES: Record<(typeof LINES)[number], Text> = {
  shout: 'What you shout',
  answer: 'What a bot answers',
  done: 'What a bot says when it is done',
};
const SAVE_LINES_AFTER = 600;
/** Runs until your lines are saved, even when the page is redrawn meanwhile. */
let linesTimer = 0;

/** One line each. They are saved while you write, and tidied up once you leave the field. */
function linesRow(kind: (typeof LINES)[number]): HTMLElement {
  const area = el('textarea', { rows: 3, spellcheck: false, value: now.values.lines[kind].join('\n') });
  const save = (): void => {
    window.clearTimeout(linesTimer);
    linesTimer = 0;
    api.change({ lines: { ...now.values.lines, [kind]: area.value.split('\n') } });
  };
  area.addEventListener('input', () => {
    window.clearTimeout(linesTimer);
    linesTimer = window.setTimeout(save, SAVE_LINES_AFTER);
  });
  area.addEventListener('blur', () => {
    if (rendering) return;
    if (linesTimer) save();
    else area.value = now.values.lines[kind].join('\n');
  });
  return row(`lines-${kind}`, LINE_TITLES[kind], area);
}

// -- Commands -------------------------------------------------------------------

const COMMAND_TITLES: Record<News, Text> = {
  question: 'When someone needs you',
  done: 'When a turn is done',
  error: 'When something failed',
};
/** Commands you have changed but not saved. Half a command must never run, so nothing saves them for you. */
const unsaved = new Map<News, string>();
/** How the last try of a command ended. */
const tries = new Map<News, number | null | 'running'>();

function tryNote(news: News): HTMLElement | null {
  const result = tries.get(news);
  if (result === undefined) return null;
  if (result === 'running') return el('small', {}, say('Testing...'));
  if (result === 0) return el('small', {}, say('It worked.'));
  const text = result === null ? say('It did not end by itself.') : say('It failed with exit code {0}.', result);
  return el('small', { className: 'warning' }, text);
}

/** A command, and a button that saves it when it has changed, and tries it when it has not. */
function commandRow(news: News): HTMLElement {
  const saved = now.values.commands[news];
  const field = el('input', {
    type: 'text',
    value: unsaved.get(news) ?? saved,
    maxLength: MAX_COMMAND,
    spellcheck: false,
  });
  const button = el('button', { type: 'button', id: `run-${news}` });
  const update = (): void => {
    const changed = field.value.trim() !== saved;
    if (changed) unsaved.set(news, field.value);
    else unsaved.delete(news);
    button.textContent = say(changed ? 'Save' : 'Try');
    button.disabled = !changed && (saved === '' || tries.get(news) === 'running');
  };
  const save = (): void => {
    unsaved.delete(news);
    tries.delete(news);
    api.change({ commands: { ...now.values.commands, [news]: field.value.trim() } });
  };
  const attempt = async (): Promise<void> => {
    tries.set(news, 'running');
    render();
    tries.set(news, await api.tryCommand(news));
    render();
  };
  field.addEventListener('input', update);
  field.addEventListener('keydown', ({ key }) => {
    if (key === 'Enter' && unsaved.has(news)) save();
  });
  button.addEventListener('click', () => void (unsaved.has(news) ? save() : attempt()));
  update();
  const result = row(`command-${news}`, COMMAND_TITLES[news], field);
  const note = tryNote(news);
  if (note) result.querySelector('label')?.append(note);
  result.append(button);
  return result;
}

// -- The page -------------------------------------------------------------------

type Written = HTMLTextAreaElement | HTMLInputElement;
const isWritten = (field: Element | null): field is Written =>
  field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === 'text');

/** What you are writing right now, which a redrawn page has to keep. */
function draft(): (() => void) | null {
  const area = document.activeElement;
  if (!isWritten(area)) return null;
  const { id, value, selectionStart, selectionEnd } = area;
  return () => {
    const fresh = document.getElementById(id);
    if (!isWritten(fresh)) return;
    fresh.value = value;
    fresh.setSelectionRange(selectionStart, selectionEnd);
  };
}

function render(): void {
  const { values } = now;
  document.documentElement.lang = now.language;
  document.title = say('Claude Whipper Settings');
  const focused = document.activeElement?.id;
  const restore = draft();
  rendering = true;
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
      shortcutRow('hotkey', 'Shortcut', ''),
      shortcutRow(
        'jumpHotkey',
        'Shortcut to who waits longest',
        '-jump',
        'Opens the app of that session, or shows the overlay.',
      ),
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
      row(
        'backdrop',
        'Background',
        select(BACKDROPS.map((one) => [one, say(BACKDROP_NAMES[one])] as const), values.backdrop, (backdrop) =>
          api.change({ backdrop }),
        ),
      ),
      toggle('officeCat', 'Office Cat', 'Click the cat to stroke it.'),
      birthdayRow(),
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
      ...NEWS.map(newsRow),
      toggle('voice', 'Beep Voices'),
      toggle('typing', 'Typing Sound'),
      toggle('music', 'Music While Agents Work'),
      quietRow(),
      snoozeRow(),
    ),
    section(
      'Reminders',
      toggle('remindQuestions', 'Remind me of open questions'),
      toggle('revenge', 'A bot whips back after 10 minutes without an answer'),
      silenceRow(),
      notifyRow(),
      toggle('welcomeBack', 'Tell me what I missed when I come back'),
    ),
    section(
      'Play',
      toggle('quests', 'Three small quests a day', 'They are in the menu.'),
      toggle('surprises', 'Surprises', 'Paper jams, power cuts and standup meetings. A click ends them.'),
      ...LINES.map(linesRow),
    ),
    el('p', {}, say('One line each, up to {0} characters. Leave it empty for the usual.', MAX_LABEL_LENGTH)),
    section('Commands', ...NEWS.map(commandRow)),
    el(
      'p',
      {},
      say(
        now.platform === 'win32'
          ? 'Command lines that run on this computer, except when it is quiet. They can read %WHIPPER_WHO%, %WHIPPER_PROJECT% and %WHIPPER_TEXT%.'
          : 'Command lines that run on this computer, except when it is quiet. They can read $WHIPPER_WHO, $WHIPPER_PROJECT and $WHIPPER_TEXT.',
      ),
    ),
    section('Projects', ...projectRows()),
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
  rendering = false;
  if (focused) document.getElementById(focused)?.focus();
  restore?.();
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
