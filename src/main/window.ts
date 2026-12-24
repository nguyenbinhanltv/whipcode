import { join } from 'node:path';
import { BrowserWindow, screen, type Display, type Point, type Rectangle } from 'electron';
import { SCENE_HEIGHT, SCENE_SCALES } from '../shared/types';
import type { Store } from './store';

const MARGIN = 12;

/**
 * The transparent overlay window, plus everything about where it sits on screen. It is a strip
 * as wide as the display, so the two characters can stand at opposite edges.
 */
export class OverlayWindow {
  readonly win: BrowserWindow;
  /** How far below the window's top the cursor holds the drag handle. */
  private grab: number | null = null;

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
    this.applyLook();
    this.applySpaces();
    this.setInteractive(false);

    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.on('will-navigate', (event) => event.preventDefault());
    this.win.once('ready-to-show', () => this.show());

    const reflow = (): void => this.win.setBounds(this.homeBounds());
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

  /** On every desktop, and over full-screen apps unless the user would rather not. */
  applySpaces(): void {
    if (process.platform !== 'darwin') return;
    this.win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: !this.store.get('hideOverFullScreen'),
      skipTransformProcessType: true,
    });
  }

  /** Opacity and whether screen recordings can see the overlay. */
  applyLook(): void {
    this.win.setOpacity(this.store.get('opacity') / 100);
    this.win.setContentProtection(this.store.get('hideFromCapture'));
  }

  /** Grows or shrinks upwards, so the characters stay on the line they stand on. */
  applySize(): void {
    const { x, y, height } = this.win.getBounds();
    const top = y + height - this.height;
    this.win.setBounds(stripOn(screen.getDisplayMatching(this.win.getBounds()), top, this.height));
    if (this.store.get('position')) this.store.set('position', { x, y: this.win.getBounds().y });
  }

  private get height(): number {
    return SCENE_HEIGHT * SCENE_SCALES[this.store.get('size')];
  }

  resetPosition(): void {
    this.store.set('position', null);
    this.win.setBounds(this.homeBounds());
  }

  dragStart(): void {
    this.grab = screen.getCursorScreenPoint().y - this.win.getBounds().y;
  }

  /** Follows the cursor up and down, and onto another display. */
  dragMove(): void {
    if (this.grab === null) return;
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    // Always pass the size: setPosition alone drifts on Windows with fractional scaling.
    this.win.setBounds(stripOn(display, cursor.y - this.grab, this.height));
  }

  dragEnd(): void {
    if (this.grab === null) return;
    this.dragMove();
    this.grab = null;
    const { x, y } = this.win.getBounds();
    this.store.set('position', { x, y });
  }

  /** The saved height if its display is still there, else the bottom of the main display. */
  private homeBounds(): Rectangle {
    const saved = this.store.get('position');
    const display = saved && screen.getAllDisplays().find(({ bounds }) => contains(bounds, saved));
    if (saved && display) return stripOn(display, saved.y, this.height);
    const primary = screen.getPrimaryDisplay();
    const { y, height } = primary.workArea;
    return stripOn(primary, y + height - this.height - MARGIN, this.height);
  }
}

function contains(area: Rectangle, { x, y }: Point): boolean {
  return x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
}

/** Edge to edge between any side docks, and never above or below the display. */
function stripOn({ bounds, workArea }: Display, y: number, height: number): Rectangle {
  const lowest = bounds.y + bounds.height - height;
  return {
    x: workArea.x,
    y: Math.round(Math.max(bounds.y, Math.min(y, lowest))),
    width: workArea.width,
    height,
  };
}
