import { Menu, Tray, nativeImage, type NativeImage } from 'electron';
import { VOLUMES, type SoundSettings } from '../shared/types';
import { WHIP_ACCELERATOR } from './hotkey';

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
  sound: SoundSettings;
  alwaysOnTop: boolean;
  /** One line about the hook server, e.g. its address or why it is not running. */
  hookStatus: string;
  hotkeyActive: boolean;
}

export interface TrayActions {
  toggleVisible(): void;
  whip(): void;
  setSound(change: Partial<SoundSettings>): void;
  resetPosition(): void;
  toggleAlwaysOnTop(): void;
  quit(): void;
}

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
    const { muted, volume, voice, typing } = state.sound;
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: state.visible ? 'Hide Overlay' : 'Show Overlay',
          click: () => actions.toggleVisible(),
        },
        {
          label: 'Trigger Whip',
          // Display only: the global shortcut does the work.
          ...(state.hotkeyActive
            ? { accelerator: WHIP_ACCELERATOR, registerAccelerator: false }
            : {}),
          click: () => actions.whip(),
        },
        { type: 'separator' },
        {
          label: muted ? 'Unmute Sound' : 'Mute Sound',
          click: () => actions.setSound({ muted: !muted }),
        },
        {
          label: 'Volume',
          enabled: !muted,
          submenu: VOLUMES.map((level) => ({
            label: `${level.charAt(0).toUpperCase()}${level.slice(1)}`,
            type: 'radio' as const,
            checked: level === volume,
            click: () => actions.setSound({ volume: level }),
          })),
        },
        {
          label: 'Beep Voices',
          type: 'checkbox',
          enabled: !muted,
          checked: voice,
          click: () => actions.setSound({ voice: !voice }),
        },
        {
          label: 'Typing Sound',
          type: 'checkbox',
          enabled: !muted,
          checked: typing,
          click: () => actions.setSound({ typing: !typing }),
        },
        { type: 'separator' },
        {
          label: 'Always on Top',
          type: 'checkbox',
          checked: state.alwaysOnTop,
          click: () => actions.toggleAlwaysOnTop(),
        },
        { label: 'Reset Position', click: () => actions.resetPosition() },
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
