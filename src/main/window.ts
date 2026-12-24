import { join } from 'node:path';
import { BrowserWindow, screen, type Rectangle } from 'electron';
import { SCENE_HEIGHT, SCENE_SCALE, SCENE_WIDTH } from '../shared/types';
import type { Store } from './store';

const WIDTH = SCENE_WIDTH * SCENE_SCALE;
const HEIGHT = SCENE_HEIGHT * SCENE_SCALE;
const MARGIN = 12;

/** The transparent overlay window, plus everything about where it sits on screen. */
export class OverlayWindow {
  readonly win: BrowserWindow;
  /** Cursor offset inside the window while the drag handle is held. */
  private grab: { x: number; y: number } | null = null;

  constructor(
    private readonly store: Store,
    /** Called after every show or hide. Electron's own events do not always fire for panels. */
    private readonly onVisibilityChange: () => void,
  ) {
    const mac = process.platform === 'darwin';
    this.win = new BrowserWindow({
      ...this.homeBounds(),
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // Clicking the overlay must never take focus away from the terminal.
      focusable: false,
      acceptFirstMouse: true,
      ...(mac ? { type: 'panel' } : {}),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        // The overlay is never focused, so there is no user gesture to unlock audio.
        autoplayPolicy: 'no-user-gesture-required',
      },
    });

    this.applyAlwaysOnTop();
    if (mac) {
      this.win.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true,
        skipTransformProcessType: true,
      });
    }
    this.setInteractive(false);

    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.on('will-navigate', (event) => event.preventDefault());
    this.win.once('ready-to-show', () => this.show());

    const reflow = (): void => this.moveTo(this.homeBounds());
    screen.on('display-removed', reflow);
    screen.on('display-added', reflow);
    screen.on('display-metrics-changed', reflow);
    this.win.on('closed', () => {
      screen.off('display-removed', reflow);
      screen.off('display-added', reflow);
      screen.off('display-metrics-changed', reflow);
    });

    void this.win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  get visible(): boolean {
    return !this.win.isDestroyed() && this.win.isVisible();
  }

  show(): void {
    this.win.showInactive();
    // Windows can drop the topmost flag while a window is hidden.
    this.applyAlwaysOnTop();
    this.onVisibilityChange();
  }

  hide(): void {
    this.setInteractive(false);
    this.win.hide();
    this.onVisibilityChange();
  }

  /** false lets clicks fall through; mouse moves are still forwarded for hit testing. */
  setInteractive(interactive: boolean): void {
    if (interactive) this.win.setIgnoreMouseEvents(false);
    else this.win.setIgnoreMouseEvents(true, { forward: true });
  }

  applyAlwaysOnTop(): void {
    // "screen-saver" keeps the overlay above full-screen apps and the Windows taskbar.
    this.win.setAlwaysOnTop(this.store.get('alwaysOnTop'), 'screen-saver');
  }

  resetPosition(): void {
    this.store.set('position', null);
    this.moveTo(this.homeBounds());
  }

  dragStart(): void {
    const cursor = screen.getCursorScreenPoint();
    const { x, y } = this.win.getBounds();
    this.grab = { x: cursor.x - x, y: cursor.y - y };
  }

  dragMove(): void {
    if (!this.grab) return;
    const cursor = screen.getCursorScreenPoint();
    this.moveTo({ x: cursor.x - this.grab.x, y: cursor.y - this.grab.y });
  }

  dragEnd(): void {
    if (!this.grab) return;
    this.dragMove();
    this.grab = null;
    const { x, y } = clampToDisplay(this.win.getBounds());
    this.moveTo({ x, y });
    this.store.set('position', { x, y });
  }

  private moveTo({ x, y }: { x: number; y: number }): void {
    // Always pass the size: setPosition alone drifts on Windows with fractional scaling.
    this.win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIDTH, height: HEIGHT });
  }

  /** The saved position if its display is still there, else the bottom-right corner. */
  private homeBounds(): Rectangle {
    const saved = this.store.get('position');
    if (saved) {
      const bounds = { ...saved, width: WIDTH, height: HEIGHT };
      const onScreen = screen.getAllDisplays().some((d) => overlaps(d.bounds, bounds));
      if (onScreen) return clampToDisplay(bounds);
    }
    const area = screen.getPrimaryDisplay().workArea;
    return {
      x: area.x + area.width - WIDTH - MARGIN,
      y: area.y + area.height - HEIGHT - MARGIN,
      width: WIDTH,
      height: HEIGHT,
    };
  }
}

function overlaps(a: Rectangle, b: Rectangle): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function clampToDisplay(bounds: Rectangle): Rectangle {
  const area = screen.getDisplayMatching(bounds).bounds;
  const clamp = (value: number, min: number, max: number): number =>
    Math.max(min, Math.min(value, max));
  return {
    ...bounds,
    x: clamp(bounds.x, area.x, area.x + area.width - bounds.width),
    y: clamp(bounds.y, area.y, area.y + area.height - bounds.height),
  };
}
