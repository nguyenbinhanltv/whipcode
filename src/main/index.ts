import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, ipcMain, type IpcMainEvent } from 'electron';
import {
  AGENTS,
  IPC,
  type InitPayload,
  type OverlayEvent,
  type SoundSettings,
  type SpriteSources,
} from '../shared/types';
import { startHookServer, type HookServer } from './hook-server';
import { registerWhipHotkey, unregisterHotkeys } from './hotkey';
import { RecentMap } from './recent';
import { Store, resolvePort } from './store';
import { AppTray } from './tray';
import { OverlayWindow } from './window';

// Safe mode is the only mode: nothing in this app sends keystrokes, signals or
// Ctrl+C to another process. A whip is an animation and a sound, nothing more.

/** Holding the hotkey auto-repeats on Windows; this keeps it to a crackable pace. */
const MIN_WHIP_INTERVAL_MS = 80;

/** A sheet in <userData>/assets overrides one shipped in the app's assets folder. */
function loadSheet(name: string): string | null {
  for (const dir of [app.getPath('userData'), app.getAppPath()]) {
    const file = join(dir, 'assets', name);
    if (existsSync(file)) return `data:image/png;base64,${readFileSync(file).toString('base64')}`;
  }
  return null;
}

function loadSheets(): SpriteSources {
  const names = ['dev', ...AGENTS] as const;
  return Object.fromEntries(
    names.map((name) => [name, loadSheet(`${name}-sheet.png`)]),
  ) as SpriteSources;
}

async function main(): Promise<void> {
  await app.whenReady();
  if (process.platform === 'darwin') {
    app.setActivationPolicy('accessory');
    app.dock?.hide();
  }

  const store = new Store(join(app.getPath('userData'), 'config.json'));
  const overlay = new OverlayWindow(store, () => refreshTray());
  const { win } = overlay;
  const lastEvents = new RecentMap<OverlayEvent>();
  let hookStatus = 'Hooks: starting...';
  let hookServer: HookServer | null = null;
  let lastWhip = 0;

  const broadcast = (event: OverlayEvent): void => {
    // A whip is momentary, so it never replaces the state a reload should restore.
    if (event.state !== 'whip') {
      const key = `${event.agent}/${event.session}`;
      const lasting = event.state === 'working' || (event.state === 'idle' && event.label);
      if (lasting) lastEvents.set(key, event);
      else lastEvents.delete(key);
    }
    if (!win.isDestroyed()) win.webContents.send(IPC.event, event);
  };

  /** A whip the user asked for, so it also brings a hidden overlay back. */
  const whip = (): void => {
    const now = Date.now();
    if (now - lastWhip < MIN_WHIP_INTERVAL_MS) return;
    lastWhip = now;
    if (!overlay.visible) overlay.show();
    broadcast({ agent: 'claude', session: '', state: 'whip' });
  };

  const sound = (): SoundSettings => ({
    muted: store.get('muted'),
    volume: store.get('volume'),
    voice: store.get('voice'),
    typing: store.get('typing'),
  });
  const setSound = (change: Partial<SoundSettings>): void => {
    store.update(change);
    win.webContents.send(IPC.sound, sound());
    refreshTray();
  };

  const tray = new AppTray({
    toggleVisible: () => (overlay.visible ? overlay.hide() : overlay.show()),
    whip,
    setSound,
    resetPosition: () => {
      overlay.resetPosition();
      overlay.show();
    },
    toggleAlwaysOnTop: () => {
      store.set('alwaysOnTop', !store.get('alwaysOnTop'));
      overlay.applyAlwaysOnTop();
      refreshTray();
    },
    quit: () => app.quit(),
  });
  const hotkeyActive = registerWhipHotkey(whip);

  function refreshTray(): void {
    tray.update({
      visible: overlay.visible,
      sound: sound(),
      alwaysOnTop: store.get('alwaysOnTop'),
      hookStatus,
      hotkeyActive,
    });
  }
  refreshTray();

  ipcMain.handle(
    IPC.init,
    (): InitPayload => ({
      sound: sound(),
      sprites: loadSheets(),
      lastEvents: [...lastEvents.values()],
    }),
  );
  ipcMain.on(IPC.setInteractive, (_event: IpcMainEvent, interactive: unknown) =>
    overlay.setInteractive(interactive === true),
  );
  ipcMain.on(IPC.dragStart, () => overlay.dragStart());
  ipcMain.on(IPC.dragMove, () => overlay.dragMove());
  ipcMain.on(IPC.dragEnd, () => overlay.dragEnd());
  ipcMain.on(IPC.toggleMute, () => setSound({ muted: !store.get('muted') }));
  ipcMain.on(IPC.hide, () => overlay.hide());

  app.on('second-instance', () => overlay.show());
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    unregisterHotkeys();
    tray.destroy();
    void hookServer?.close();
  });

  const port = resolvePort(store);
  try {
    hookServer = await startHookServer(port, broadcast);
    hookStatus = `Hooks: ${hookServer.url.replace('http://', '')}`;
    console.log(`[hooks] listening on ${hookServer.url}`);
  } catch (error) {
    // The overlay is still useful without hooks, so say so in the tray and carry on.
    const code = (error as NodeJS.ErrnoException).code;
    hookStatus = code === 'EADDRINUSE' ? `Hooks off: port ${port} in use` : 'Hooks off: see log';
    console.error(`[hooks] could not listen on port ${port}:`, error);
  }
  refreshTray();
}

if (app.requestSingleInstanceLock()) {
  main().catch((error: unknown) => {
    console.error('[main] startup failed:', error);
    app.exit(1);
  });
} else {
  app.quit();
}
