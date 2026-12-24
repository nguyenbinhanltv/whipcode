import { isDeepStrictEqual } from 'node:util';
import {
  Menu,
  Tray,
  nativeImage,
  type MenuItemConstructorOptions,
  type NativeImage,
} from 'electron';
import type { Text } from '../shared/strings';
import {
  AGENTS,
  BACKDROPS,
  MAX_DESKS,
  VOLUMES,
  WEAPONS,
  type Agent,
  type Backdrop,
  type DisplayChoice,
  type HookStatus,
  type OverlayEvent,
  type QuietHours,
  type Size,
  type Volume,
  type Weapon,
} from '../shared/types';
import type { Say } from './dialogs';
import { TARGETS } from './hook-installer';
import type { JournalReport } from './journal';
import type { Quest } from './quests';
import { DEFAULT_HOTKEY, OPACITIES, SILENCES, SIZES, type StoreData } from './store';

/** `#` body, `o` face, `.` empty. Drawn in code so the app ships without image files. */
const ICON = [
  '................',
  '.......##.......',
  '......####......',
  '.......##.......',
  '..############..',
  '.##############.',
  '.##oooooooooo##.',
  '.##oo#oooo#oo##.',
  '###oo#oooo#oo###',
  '###oo#oooo#oo###',
  '.##oooooooooo##.',
  '.##############.',
  '..############..',
  '...###....###...',
  '...###....###...',
  '................',
];

type Bgra = readonly [number, number, number, number];
const CLEAR: Bgra = [0, 0, 0, 0];

/** Digits for the badge, three pixels wide. */
const DIGITS = ['###.', '.#..', '##..', '##..', '#.#.', '###.', '###.', '###.', '###.', '###.'].map(
  (top, digit) => [
    top,
    ...[
      ['#.#.', '#.#.', '#.#.', '###.'],
      ['##..', '.#..', '.#..', '###.'],
      ['..#.', '.#..', '#...', '###.'],
      ['..#.', '.#..', '..#.', '##..'],
      ['#.#.', '###.', '..#.', '..#.'],
      ['#...', '##..', '..#.', '##..'],
      ['#...', '###.', '#.#.', '###.'],
      ['..#.', '.#..', '.#..', '.#..'],
      ['#.#.', '###.', '#.#.', '###.'],
      ['#.#.', '###.', '..#.', '###.'],
    ][digit]!,
  ],
);

/** The icon with a red badge in the corner: `b` is the badge, `n` the number on it. */
function withBadge(icon: readonly string[], count: number): string[] {
  const digit = DIGITS[Math.min(count, 9)] ?? [];
  return icon.map((row, y) =>
    [...row]
      .map((pixel, x) => {
        if (x < 9 || y < 7) return pixel;
        return digit[y - 9]?.[x - 11] === '#' ? 'n' : 'b';
      })
      .join(''),
  );
}

function drawIcon(icon: readonly string[], palette: Record<string, Bgra>, zoom: number): Buffer {
  const size = icon.length * zoom;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const key = icon[Math.floor(y / zoom)]?.[Math.floor(x / zoom)] ?? '.';
      pixels.set(palette[key] ?? CLEAR, (y * size + x) * 4);
    }
  }
  return pixels;
}

function trayImage(waiting = 0): NativeImage {
  const mac = process.platform === 'darwin';
  // macOS recolours template images to match the menu bar, so only alpha matters there.
  const palette: Record<string, Bgra> = mac
    ? { '#': [0, 0, 0, 255] }
    : {
        '#': [0x57, 0x77, 0xd9, 255],
        o: [255, 255, 255, 255],
        b: [0x3c, 0x2b, 0xe0, 255],
        n: [255, 255, 255, 255],
      };
  const icon = waiting > 0 ? withBadge(ICON, waiting) : ICON;
  const size = ICON.length;
  const image = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2, 3]) {
    image.addRepresentation({
      scaleFactor,
      width: size * scaleFactor,
      height: size * scaleFactor,
      buffer: nativeImage
        .createFromBitmap(drawIcon(icon, palette, scaleFactor), {
          width: size * scaleFactor,
          height: size * scaleFactor,
        })
        .toPNG(),
    });
  }
  if (mac) image.setTemplateImage(true);
  return image;
}

export interface TrayState {
  say: Say;
  visible: boolean;
  settings: StoreData;
  /** It is a quiet hour right now. */
  quiet: boolean;
  /** Until when it is quiet because you asked for it, in milliseconds. */
  snoozedUntil: number | null;
  /** Sessions that need you, the most patient one first. */
  waiting: { event: OverlayEvent; text: string; since: string }[];
  /** Projects to start a new session in, or null when Claude cannot be asked for one. */
  newSessions: string[] | null;
  /** One line about the hook server, e.g. its address or why it is not running. */
  hookStatus: string;
  hotkeyActive: boolean;
  hooks: Record<Agent, HookStatus>;
  stats: { lines: string[]; levels: string[]; unlocked: Text[]; locked: { title: Text; how: Text }[] };
  /** Null when you do not want any. */
  quests: { today: Quest[]; streak: number } | null;
  journal: JournalReport;
  /** Null when the system cannot open this copy at login. */
  openAtLogin: boolean | null;
  displays: DisplayChoice[];
  /** The newer version the weekly check has found. */
  newVersion: string | null;
  /** When the countdown ends, in milliseconds, or null while there is none. */
  deadline: number | null;
}

export interface TrayActions {
  toggleVisible(): void;
  whip(): void;
  goTo(event: OverlayEvent): void;
  newSession(project: string): void;
  /** Starts an hour of silence, or ends it. */
  snooze(on: boolean): void;
  change(settings: Partial<StoreData>): void;
  resetPosition(): void;
  connect(agent: Agent): void;
  toggleOpenAtLogin(): void;
  clearJournal(): void;
  forgetLevels(): void;
  /** Starts a countdown, or stops it with null. */
  countDown(minutes: number | null): void;
  saveReplay(): void;
  /** `section` is the id of a heading to start at. */
  openSettings(section?: string): void;
  openJournal(): void;
  openGuide(): void;
  moveTo(display: number): void;
  checkForUpdates(): void;
  quit(): void;
}

/** Shortcuts to pick from. Any other one can go into the settings file. */
const HOTKEYS = [DEFAULT_HOTKEY, 'CommandOrControl+Shift+X', 'CommandOrControl+Alt+W', 'F8'];

const QUIET_HOURS: readonly QuietHours[] = [
  { from: '22:00', to: '07:00' },
  { from: '18:00', to: '09:00' },
  { from: '09:00', to: '17:00' },
];

/** More than this would push the rest of the menu away. */
const WAITING_LISTED = 5;

/** Minutes until a deadline. The settings window takes any other number. */
const COUNTDOWNS = [10, 25, 45, 60];

const HOOK_LABELS: Record<HookStatus, Text> = {
  missing: 'not installed',
  off: 'connect...',
  on: 'connected',
  outdated: 'update...',
  broken: 'settings file has an error',
};

const WEAPON_LABELS: Record<Weapon, Text> = {
  whip: 'Whip',
  feather: 'Feather',
  keyboard: 'Keyboard',
  fish: 'Fish',
  slipper: 'Honeycomb Slipper',
  duster: 'Feather Duster',
  fan: 'Palm Leaf Fan',
};
const BACKDROP_LABELS: Record<Backdrop, Text> = {
  none: 'No Background',
  cafe: 'Coffee Shop',
  servers: 'Server Room',
  beach: 'Beach',
};
const SIZE_LABELS: Record<Size, Text> = { small: 'Small', medium: 'Medium', large: 'Large' };
const VOLUME_LABELS: Record<Volume, Text> = {
  low: 'Low Volume',
  medium: 'Medium Volume',
  high: 'High Volume',
};

/** `CommandOrControl+Shift+W` the way the system writes it. */
const readable = (accelerator: string): string =>
  accelerator.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl');

const shortTime = (time: number): string =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** What there is to do today, and how far you are. */
function questMenu({ today, streak }: NonNullable<TrayState['quests']>, say: Say): MenuItemConstructorOptions {
  const open = today.filter(({ progress, goal }) => progress < goal).length;
  return {
    label: open === 0 ? say('Quests of Today (All Done)') : say('Quests of Today ({0} Open)', open),
    submenu: [
      ...today.map(({ text, goal, progress }) => ({
        label: progress < goal ? `${say(text, goal)} (${progress}/${goal})` : say(text, goal),
        type: 'checkbox' as const,
        checked: progress >= goal,
        enabled: false,
      })),
      ...(streak === 0
        ? []
        : [
            { type: 'separator' as const },
            { label: streak === 1 ? say('1 good day') : say('{0} good days in a row', streak), enabled: false },
          ]),
    ],
  };
}

function newSessionMenu(projects: string[], say: Say, actions: TrayActions): MenuItemConstructorOptions {
  const none = { label: say('Projects appear here after their first session.'), enabled: false };
  return {
    label: say('New Claude Session in'),
    submenu:
      projects.length === 0
        ? [none]
        : projects.map((project) => ({ label: project, click: () => actions.newSession(project) })),
  };
}

export class AppTray {
  private readonly tray: Tray;
  private count = 0;

  constructor(private readonly actions: TrayActions) {
    this.tray = new Tray(trayImage());
    this.tray.setToolTip('Claude Whipper');
    // macOS opens the menu on any click; on Windows a left click toggles the overlay.
    if (process.platform !== 'darwin') this.tray.on('click', () => actions.toggleVisible());
  }

  update(state: TrayState): void {
    const { actions } = this;
    const { settings, stats, say } = state;
    const { muted, volume, voice, typing, weapon, size, opacity, hotkey, quietHours } = settings;

    /** A group of radio items, one of which is on. */
    const choose = <T>(
      options: readonly T[],
      current: T,
      label: (option: T) => string,
      pick: (option: T) => Partial<StoreData>,
    ): MenuItemConstructorOptions[] =>
      options.map((option) => ({
        label: label(option),
        type: 'radio',
        checked: isDeepStrictEqual(option, current),
        click: () => actions.change(pick(option)),
      }));
    const toggle = (
      label: Text,
      checked: boolean,
      change: Partial<StoreData>,
    ): MenuItemConstructorOptions => ({
      label: say(label),
      type: 'checkbox',
      checked,
      click: () => actions.change(change),
    });
    /** Offers the presets, plus whatever the user wrote into the settings file. */
    const withCurrent = <T>(options: readonly T[], current: T): readonly T[] =>
      options.some((option) => isDeepStrictEqual(option, current)) ? options : [...options, current];

    this.showCount(state.waiting.length, say);
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(state.waiting.length === 0
          ? []
          : [
              { label: say('Waiting for You'), enabled: false },
              ...state.waiting.slice(0, WAITING_LISTED).map(({ event, text, since }) => ({
                label: say('{0} (since {1})', text, since),
                click: () => actions.goTo(event),
              })),
              { type: 'separator' as const },
            ]),
        {
          label: say(state.visible ? 'Hide Overlay' : 'Show Overlay'),
          click: () => actions.toggleVisible(),
        },
        {
          label: say('Trigger Whip'),
          // Display only: the global shortcut does the work.
          ...(state.hotkeyActive ? { accelerator: hotkey, registerAccelerator: false } : {}),
          click: () => actions.whip(),
        },
        ...(state.newSessions === null ? [] : [newSessionMenu(state.newSessions, say, actions)]),
        {
          label: say('Weapon'),
          submenu: choose(WEAPONS, weapon, (w) => say(WEAPON_LABELS[w]), (next) => ({ weapon: next })),
        },
        {
          label: say('Deadline'),
          submenu: [
            ...(state.deadline === null
              ? []
              : [
                  { label: say('Ends at {0}', shortTime(state.deadline)), enabled: false },
                  { label: say('Stop the Clock'), click: () => actions.countDown(null) },
                  { type: 'separator' as const },
                ]),
            ...COUNTDOWNS.map((minutes) => ({
              label: say('In {0} Minutes', minutes),
              click: () => actions.countDown(minutes),
            })),
          ],
        },
        { label: say('Save the Last Seconds as GIF...'), click: () => actions.saveReplay() },
        { type: 'separator' },
        {
          label: say(muted ? 'Unmute Sound' : 'Mute Sound'),
          click: () => actions.change({ muted: !muted }),
        },
        {
          label:
            state.snoozedUntil === null
              ? say('Quiet for an Hour')
              : say('Quiet till {0} (End Now)', shortTime(state.snoozedUntil)),
          click: () => actions.snooze(state.snoozedUntil === null),
        },
        {
          label: say(state.quiet ? 'Sound (quiet hours now)' : 'Sound'),
          submenu: [
            ...choose(VOLUMES, volume, (v) => say(VOLUME_LABELS[v]), (v) => ({ volume: v })),
            { type: 'separator' },
            toggle('Beep Voices', voice, { voice: !voice }),
            toggle('Typing Sound', typing, { typing: !typing }),
            toggle('Music While Agents Work', settings.music, { music: !settings.music }),
            { type: 'separator' },
            ...choose<QuietHours | null>(
              withCurrent([null, ...QUIET_HOURS], quietHours),
              quietHours,
              (hours) =>
                hours ? say('Quiet from {0} to {1}', hours.from, hours.to) : say('No Quiet Hours'),
              (hours) => ({ quietHours: hours }),
            ),
          ],
        },
        {
          label: say('Look'),
          submenu: [
            ...choose(SIZES, size, (s) => say(SIZE_LABELS[s]), (next) => ({ size: next })),
            { type: 'separator' },
            ...choose(
              withCurrent(OPACITIES, opacity),
              opacity,
              (percent) => say('{0}% Opaque', percent),
              (percent) => ({ opacity: percent }),
            ),
            { type: 'separator' },
            ...choose(
              Array.from({ length: MAX_DESKS }, (_, i) => MAX_DESKS - i),
              settings.desks,
              (desks) =>
                desks === 1 ? say('One Desk for Everyone') : say('Up to {0} Desks', desks),
              (desks) => ({ desks }),
            ),
            { type: 'separator' },
            {
              label: say('Background'),
              submenu: choose(
                BACKDROPS,
                settings.backdrop,
                (backdrop) => say(BACKDROP_LABELS[backdrop]),
                (backdrop) => ({ backdrop }),
              ),
            },
            toggle('Office Cat', settings.officeCat, { officeCat: !settings.officeCat }),
            { type: 'separator' },
            toggle('Bigger Text', settings.bigText, { bigText: !settings.bigText }),
            toggle('Show States as Shapes', settings.stateSigns, { stateSigns: !settings.stateSigns }),
            { type: 'separator' },
            toggle('Bots on the Left', settings.swapped, { swapped: !settings.swapped }),
            toggle('Stand Close Together', settings.close, { close: !settings.close }),
            ...(state.displays.length < 2
              ? []
              : [
                  {
                    label: say('Display'),
                    submenu: state.displays.map(({ id, name, current }) => ({
                      label: name,
                      type: 'radio' as const,
                      checked: current,
                      click: () => actions.moveTo(id),
                    })),
                  },
                ]),
            { label: say('Reset Position'), click: () => actions.resetPosition() },
            { type: 'separator' },
            toggle('Always on Top', settings.alwaysOnTop, { alwaysOnTop: !settings.alwaysOnTop }),
            toggle('Reduce Flashes and Shaking', settings.reduceMotion, {
              reduceMotion: !settings.reduceMotion,
            }),
            ...(process.platform === 'darwin'
              ? [
                  toggle('Hide over Full-Screen Apps', settings.hideOverFullScreen, {
                    hideOverFullScreen: !settings.hideOverFullScreen,
                  }),
                ]
              : []),
            toggle('Hide from Screen Recording', settings.hideFromCapture, {
              hideFromCapture: !settings.hideFromCapture,
            }),
          ],
        },
        {
          label: say('Reminders'),
          submenu: [
            toggle('Open Questions', settings.remindQuestions, {
              remindQuestions: !settings.remindQuestions,
            }),
            { type: 'separator' },
            ...choose(
              withCurrent<number>(SILENCES, settings.silenceAfter),
              settings.silenceAfter,
              (minutes) =>
                minutes === 0
                  ? say('Ignore Long Silence')
                  : say('After {0} Silent Minutes', minutes),
              (minutes) => ({ silenceAfter: minutes }),
            ),
          ],
        },
        {
          label: say('Shortcut'),
          submenu: choose(
            withCurrent([...HOTKEYS, ''], hotkey),
            hotkey,
            (keys) =>
              keys === ''
                ? say('Off')
                : keys === hotkey && !state.hotkeyActive
                  ? say('{0} (not available)', readable(keys))
                  : readable(keys),
            (keys) => ({ hotkey: keys }),
          ),
        },
        { type: 'separator' },
        {
          label: say('Connect Agents'),
          submenu: [
            ...AGENTS.map((agent) => ({
              label: `${TARGETS[agent].name}: ${say(HOOK_LABELS[state.hooks[agent]])}`,
              type: 'checkbox' as const,
              checked: state.hooks[agent] === 'on',
              enabled: state.hooks[agent] !== 'missing' && state.hooks[agent] !== 'broken',
              click: () => actions.connect(agent),
            })),
            { type: 'separator' as const },
            { label: say('Check the Connection...'), click: () => actions.openSettings('agents') },
          ],
        },
        ...(state.quests === null ? [] : [questMenu(state.quests, say)]),
        {
          label: say('Stats'),
          submenu: [
            ...stats.lines.map((label) => ({ label, enabled: false })),
            ...(stats.levels.length === 0
              ? []
              : [
                  { type: 'separator' as const },
                  ...stats.levels.map((label) => ({ label, enabled: false })),
                  { label: say('Forget the Levels...'), click: () => actions.forgetLevels() },
                ]),
            { type: 'separator' as const },
            ...stats.unlocked.map((title) => ({
              label: say(title),
              type: 'checkbox' as const,
              checked: true,
              enabled: false,
            })),
            ...stats.locked.map(({ title, how }) => ({ label: `${say(title)}: ${say(how)}`, enabled: false })),
          ],
        },
        {
          label: say('Journal'),
          submenu: [
            { label: say('Open Journal...'), click: () => actions.openJournal() },
            { type: 'separator' as const },
            ...state.journal.flatMap(({ title, lines }) => [
              { label: title, enabled: false },
              ...lines.map((label) => ({ label: `    ${label}`, enabled: false })),
              { type: 'separator' as const },
            ]),
            toggle('Keep a Journal', settings.journal, { journal: !settings.journal }),
            {
              label: say('Clear Journal'),
              enabled: state.journal.length > 0,
              click: () => actions.clearJournal(),
            },
          ],
        },
        { type: 'separator' },
        ...(state.openAtLogin === null
          ? []
          : [
              {
                label: say('Open at Login'),
                type: 'checkbox' as const,
                checked: state.openAtLogin,
                click: () => actions.toggleOpenAtLogin(),
              },
            ]),
        { label: say('Settings...'), click: () => actions.openSettings() },
        { label: say('Show the Guide...'), click: () => actions.openGuide() },
        {
          label: state.newVersion ? say('Version {0} is available.', state.newVersion) : say('Check for Updates...'),
          click: () => actions.checkForUpdates(),
        },
        { type: 'separator' },
        { label: state.hookStatus, enabled: false },
        { label: say('Quit'), click: () => actions.quit() },
      ]),
    );
  }

  /** How many sessions need you: next to the icon on macOS, on the icon elsewhere. */
  private showCount(count: number, say: Say): void {
    if (count === this.count) return;
    this.count = count;
    if (process.platform === 'darwin') this.tray.setTitle(count > 0 ? ` ${count}` : '');
    else this.tray.setImage(trayImage(count));
    const news = count === 1 ? say('1 session needs you') : say('{0} sessions need you', count);
    this.tray.setToolTip(count > 0 ? `Claude Whipper: ${news}` : 'Claude Whipper');
  }

  destroy(): void {
    this.tray.destroy();
  }
}
