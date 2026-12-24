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
  MAX_DESKS,
  VOLUMES,
  WEAPONS,
  type Agent,
  type HookStatus,
  type QuietHours,
  type Size,
  type Volume,
  type Weapon,
} from '../shared/types';
import type { Say } from './dialogs';
import { TARGETS } from './hook-installer';
import type { JournalReport } from './journal';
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

function drawIcon(palette: Record<string, Bgra>, zoom: number): Buffer {
  const size = ICON.length * zoom;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const key = ICON[Math.floor(y / zoom)]?.[Math.floor(x / zoom)] ?? '.';
      pixels.set(palette[key] ?? CLEAR, (y * size + x) * 4);
    }
  }
  return pixels;
}

function trayImage(): NativeImage {
  const mac = process.platform === 'darwin';
  // macOS recolours template images to match the menu bar, so only alpha matters there.
  const palette: Record<string, Bgra> = mac
    ? { '#': [0, 0, 0, 255] }
    : { '#': [0x57, 0x77, 0xd9, 255], o: [255, 255, 255, 255] };
  const size = ICON.length;
  const image = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2, 3]) {
    image.addRepresentation({
      scaleFactor,
      width: size * scaleFactor,
      height: size * scaleFactor,
      buffer: nativeImage
        .createFromBitmap(drawIcon(palette, scaleFactor), {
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
  /** One line about the hook server, e.g. its address or why it is not running. */
  hookStatus: string;
  hotkeyActive: boolean;
  hooks: Record<Agent, HookStatus>;
  stats: { lines: string[]; unlocked: Text[]; locked: { title: Text; how: Text }[] };
  journal: JournalReport;
  /** Null when the system cannot open this copy at login. */
  openAtLogin: boolean | null;
  /** When the countdown ends, in milliseconds, or null while there is none. */
  deadline: number | null;
}

export interface TrayActions {
  toggleVisible(): void;
  whip(): void;
  change(settings: Partial<StoreData>): void;
  resetPosition(): void;
  connect(agent: Agent): void;
  toggleOpenAtLogin(): void;
  clearJournal(): void;
  /** Starts a countdown, or stops it with null. */
  countDown(minutes: number | null): void;
  saveReplay(): void;
  /** `section` is the id of a heading to start at. */
  openSettings(section?: string): void;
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

export class AppTray {
  private readonly tray: Tray;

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

    this.tray.setContextMenu(
      Menu.buildFromTemplate([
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
          label: say(state.quiet ? 'Sound (quiet hours now)' : 'Sound'),
          submenu: [
            ...choose(VOLUMES, volume, (v) => say(VOLUME_LABELS[v]), (v) => ({ volume: v })),
            { type: 'separator' },
            toggle('Beep Voices', voice, { voice: !voice }),
            toggle('Typing Sound', typing, { typing: !typing }),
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
            { label: say('Reset Position'), click: () => actions.resetPosition() },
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
        {
          label: say('Stats'),
          submenu: [
            ...stats.lines.map((label) => ({ label, enabled: false })),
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
        { label: say('Check for Updates...'), click: () => actions.checkForUpdates() },
        { type: 'separator' },
        { label: state.hookStatus, enabled: false },
        { label: say('Quit'), click: () => actions.quit() },
      ]),
    );
  }

  destroy(): void {
    this.tray.destroy();
  }
}
