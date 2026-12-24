import { isDeepStrictEqual } from 'node:util';
import {
  Menu,
  Tray,
  nativeImage,
  type MenuItemConstructorOptions,
  type NativeImage,
} from 'electron';
import { AGENTS, MAX_DESKS, VOLUMES, WEAPONS, type Agent } from '../shared/types';
import { TARGETS, type HookStatus } from './hook-installer';
import type { JournalReport } from './journal';
import type { QuietHours } from './quiet-hours';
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
  visible: boolean;
  settings: StoreData;
  /** It is a quiet hour right now. */
  quiet: boolean;
  /** One line about the hook server, e.g. its address or why it is not running. */
  hookStatus: string;
  hotkeyActive: boolean;
  hooks: Record<Agent, HookStatus>;
  stats: { lines: string[]; unlocked: string[]; locked: { title: string; how: string }[] };
  journal: JournalReport;
  /** Null when the system cannot open this copy at login. */
  openAtLogin: boolean | null;
}

export interface TrayActions {
  toggleVisible(): void;
  whip(): void;
  change(settings: Partial<StoreData>): void;
  resetPosition(): void;
  connect(agent: Agent): void;
  toggleOpenAtLogin(): void;
  clearJournal(): void;
  editSettings(): void;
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

const HOOK_LABELS: Record<HookStatus, string> = {
  missing: 'not installed',
  off: 'connect...',
  on: 'connected',
  outdated: 'update...',
  broken: 'settings file has an error',
};

const capitalise = (word: string): string => `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

/** `CommandOrControl+Shift+W` the way the system writes it. */
const readable = (accelerator: string): string =>
  accelerator.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl');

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
    const { settings, stats } = state;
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
      label: string,
      checked: boolean,
      change: Partial<StoreData>,
    ): MenuItemConstructorOptions => ({
      label,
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
          label: state.visible ? 'Hide Overlay' : 'Show Overlay',
          click: () => actions.toggleVisible(),
        },
        {
          label: 'Trigger Whip',
          // Display only: the global shortcut does the work.
          ...(state.hotkeyActive ? { accelerator: hotkey, registerAccelerator: false } : {}),
          click: () => actions.whip(),
        },
        {
          label: 'Weapon',
          submenu: choose(WEAPONS, weapon, capitalise, (next) => ({ weapon: next })),
        },
        { type: 'separator' },
        {
          label: muted ? 'Unmute Sound' : 'Mute Sound',
          click: () => actions.change({ muted: !muted }),
        },
        {
          label: state.quiet ? 'Sound (quiet hours now)' : 'Sound',
          submenu: [
            ...choose(VOLUMES, volume, (v) => `${capitalise(v)} Volume`, (v) => ({ volume: v })),
            { type: 'separator' },
            toggle('Beep Voices', voice, { voice: !voice }),
            toggle('Typing Sound', typing, { typing: !typing }),
            { type: 'separator' },
            ...choose<QuietHours | null>(
              withCurrent([null, ...QUIET_HOURS], quietHours),
              quietHours,
              (hours) => (hours ? `Quiet from ${hours.from} to ${hours.to}` : 'No Quiet Hours'),
              (hours) => ({ quietHours: hours }),
            ),
          ],
        },
        {
          label: 'Look',
          submenu: [
            ...choose(SIZES, size, capitalise, (next) => ({ size: next })),
            { type: 'separator' },
            ...choose(
              withCurrent(OPACITIES, opacity),
              opacity,
              (percent) => `${percent}% Opaque`,
              (percent) => ({ opacity: percent }),
            ),
            { type: 'separator' },
            ...choose(
              Array.from({ length: MAX_DESKS }, (_, i) => MAX_DESKS - i),
              settings.desks,
              (desks) => (desks === 1 ? 'One Desk for Everyone' : `Up to ${desks} Desks`),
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
            { label: 'Reset Position', click: () => actions.resetPosition() },
          ],
        },
        {
          label: 'Reminders',
          submenu: [
            toggle('Open Questions', settings.remindQuestions, {
              remindQuestions: !settings.remindQuestions,
            }),
            { type: 'separator' },
            ...choose(
              withCurrent<number>(SILENCES, settings.silenceAfter),
              settings.silenceAfter,
              (minutes) => (minutes === 0 ? 'Ignore Long Silence' : `After ${minutes} Silent Minutes`),
              (minutes) => ({ silenceAfter: minutes }),
            ),
          ],
        },
        {
          label: 'Shortcut',
          submenu: choose(
            withCurrent([...HOTKEYS, ''], hotkey),
            hotkey,
            (keys) =>
              keys === ''
                ? 'Off'
                : keys === hotkey && !state.hotkeyActive
                  ? `${readable(keys)} (not available)`
                  : readable(keys),
            (keys) => ({ hotkey: keys }),
          ),
        },
        { type: 'separator' },
        {
          label: 'Connect Agents',
          submenu: AGENTS.map((agent) => ({
            label: `${TARGETS[agent].name}: ${HOOK_LABELS[state.hooks[agent]]}`,
            type: 'checkbox' as const,
            checked: state.hooks[agent] === 'on',
            enabled: state.hooks[agent] !== 'missing' && state.hooks[agent] !== 'broken',
            click: () => actions.connect(agent),
          })),
        },
        {
          label: 'Stats',
          submenu: [
            ...stats.lines.map((label) => ({ label, enabled: false })),
            { type: 'separator' as const },
            ...stats.unlocked.map((label) => ({
              label,
              type: 'checkbox' as const,
              checked: true,
              enabled: false,
            })),
            ...stats.locked.map(({ title, how }) => ({ label: `${title}: ${how}`, enabled: false })),
          ],
        },
        {
          label: 'Journal',
          submenu: [
            ...state.journal.flatMap(({ title, lines }) => [
              { label: title, enabled: false },
              ...lines.map((label) => ({ label: `    ${label}`, enabled: false })),
              { type: 'separator' as const },
            ]),
            toggle('Keep a Journal', settings.journal, { journal: !settings.journal }),
            {
              label: 'Clear Journal',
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
                label: 'Open at Login',
                type: 'checkbox' as const,
                checked: state.openAtLogin,
                click: () => actions.toggleOpenAtLogin(),
              },
            ]),
        { label: 'Edit Settings File...', click: () => actions.editSettings() },
        { label: 'Check for Updates...', click: () => actions.checkForUpdates() },
        { type: 'separator' },
        { label: state.hookStatus, enabled: false },
        { label: 'Quit', click: () => actions.quit() },
      ]),
    );
  }

  destroy(): void {
    this.tray.destroy();
  }
}
