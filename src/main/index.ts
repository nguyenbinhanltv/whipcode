import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Notification,
  app,
  dialog,
  ipcMain,
  shell,
  type IpcMainEvent,
  type MessageBoxOptions,
} from 'electron';
import {
  AGENTS,
  IPC,
  MARKS,
  type Agent,
  type InitPayload,
  type Mark,
  type OverlayEvent,
  type OverlaySettings,
  type SpriteSources,
} from '../shared/types';
import { HookInstaller, TARGETS } from './hook-installer';
import { startHookServer, type HookServer } from './hook-server';
import { HostApps } from './host-apps';
import { Journal } from './journal';
import { registerWhipHotkey, unregisterHotkeys } from './hotkey';
import { isQuiet } from './quiet-hours';
import { RecentMap } from './recent';
import { Reminders, isQuestion, type ReminderKind } from './reminders';
import { ACHIEVEMENTS, Stats } from './stats';
import { Store, resolvePort, type StoreData } from './store';
import { AppTray } from './tray';
import { DOWNLOAD_PAGE, findUpdate } from './updates';
import { OverlayWindow } from './window';

// Safe mode is the only mode: nothing in this app sends keystrokes, signals or
// Ctrl+C to another process. A whip is an animation and a sound, nothing more.

/** Holding the hotkey auto-repeats on Windows; this keeps it to a crackable pace. */
const MIN_WHIP_INTERVAL_MS = 80;
/** How often to look whether a quiet hour has begun or ended. */
const CLOCK_MS = 20_000;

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

/** The overlay never takes focus, so a dialog has to bring the app forward itself. */
async function ask(options: MessageBoxOptions): Promise<number> {
  app.focus({ steal: true });
  const { response } = await dialog.showMessageBox({ title: 'Claude Whipper', ...options });
  return response;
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
  const port = resolvePort(store);
  const installer = new HookInstaller(port);
  let hookStatus = 'Hooks: starting...';
  let hookServer: HookServer | null = null;
  let lastWhip = 0;
  let quiet = isQuiet(store.get('quietHours'));

  const send = (channel: string, payload: unknown): void => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  };

  const hosts = new HostApps();
  const marks = new RecentMap<Mark>();
  const journal = new Journal(join(app.getPath('userData'), 'journal.json'), () =>
    store.get('journal'),
  );

  /** Tells you what a session needs while the overlay is hidden and cannot. */
  const notify = (event: OverlayEvent, kind: ReminderKind = 'question'): void => {
    if (!Notification.isSupported()) return;
    const { agent, project, label } = event;
    const { name } = TARGETS[agent];
    const news =
      kind === 'silence'
        ? `No news for ${store.get('silenceAfter')} minutes. Something may be stuck.`
        : (label ?? 'Need input!');
    const notification = new Notification({
      title: kind === 'silence' ? `${name} has gone quiet` : `${name} needs you`,
      body: project ? `${project}: ${news}` : news,
      silent: store.get('muted') || quiet,
    });
    notification.on('click', () => {
      if (!hosts.show(event)) overlay.show();
    });
    notification.on('failed', (_event, error) => console.warn('[notify]', error));
    notification.show();
  };
  const reminders = new Reminders(
    (event, kind) => {
      if (overlay.visible) send(IPC.reminder, event);
      else notify(event, kind);
    },
    () => store.all,
  );

  const stats = new Stats(join(app.getPath('userData'), 'stats.json'), (title) =>
    send(IPC.achievement, title),
  );

  const broadcast = (event: OverlayEvent): void => {
    // A whip is momentary, so it never replaces the state a reload should restore.
    if (event.state !== 'whip') {
      const key = `${event.agent}/${event.session}`;
      const lasting = event.state === 'working' || isQuestion(event) || event.problem;
      if (lasting) lastEvents.set(key, event);
      else lastEvents.delete(key);
    }
    send(IPC.event, event);
    reminders.hear(event);
    journal.hear(event);
    const wanted = (isQuestion(event) || event.problem) && event.mark !== 'muted';
    if (wanted && !overlay.visible) notify(event);
    if (event.state === 'done') {
      stats.finish(event.agent);
      refreshTray();
    }
  };

  /** A whip the user asked for, so it also brings a hidden overlay back. */
  const whip = (): void => {
    const now = Date.now();
    if (now - lastWhip < MIN_WHIP_INTERVAL_MS) return;
    lastWhip = now;
    if (!overlay.visible) overlay.show();
    broadcast({ agent: 'claude', session: '', state: 'whip' });
  };

  const settings = (): OverlaySettings => ({
    muted: store.get('muted'),
    quiet,
    volume: store.get('volume'),
    voice: store.get('voice'),
    typing: store.get('typing'),
    weapon: store.get('weapon'),
    reduceMotion: store.get('reduceMotion'),
    silenceAfter: store.get('silenceAfter'),
    desks: store.get('desks'),
  });
  const change = (changes: Partial<StoreData>): void => {
    store.update(changes);
    if ('quietHours' in changes) quiet = isQuiet(store.get('quietHours'));
    if ('hotkey' in changes) hotkeyActive = registerWhipHotkey(store.get('hotkey'), whip);
    if ('alwaysOnTop' in changes) overlay.applyAlwaysOnTop();
    if ('hideOverFullScreen' in changes) overlay.applySpaces();
    if ('opacity' in changes || 'hideFromCapture' in changes) overlay.applyLook();
    if ('size' in changes) overlay.applySize();
    send(IPC.settings, settings());
    refreshTray();
  };

  /** Connects an agent, or disconnects one that is connected, after asking. */
  const connect = async (agent: Agent): Promise<void> => {
    const { name } = TARGETS[agent];
    const path = installer.path(agent);
    const connected = installer.status(agent) === 'on';
    const answer = await ask({
      type: 'question',
      message: connected ? `Disconnect ${name}?` : `Connect ${name}?`,
      detail:
        (connected
          ? `This removes the hooks of Claude Whipper from ${path}.`
          : `This adds hooks to ${path}, so ${name} can tell the overlay what it is doing. ` +
            'They pass their data to this app on your computer only.') +
        ' Everything else in the file stays, and a backup is saved next to it.',
      buttons: [connected ? 'Disconnect' : 'Connect', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer !== 0) return;
    try {
      const backup = connected ? installer.uninstall(agent) : installer.install(agent);
      const next =
        agent === 'codex' && !connected
          ? 'Codex asks you to approve new hooks: run /hooks in Codex.'
          : `Open ${name} sessions may need a restart.`;
      await ask({
        type: 'info',
        message: connected ? `${name} is disconnected.` : `${name} is connected.`,
        detail: backup ? `${next}\n\nBackup: ${backup}` : next,
      });
    } catch (error) {
      await ask({ type: 'error', message: `Could not change ${path}`, detail: String(error) });
    }
    refreshTray();
  };

  const checkForUpdates = async (): Promise<void> => {
    try {
      const version = await findUpdate();
      if (version === null) {
        await ask({ type: 'info', message: `Version ${app.getVersion()} is the latest.` });
        return;
      }
      const answer = await ask({
        type: 'info',
        message: `Version ${version} is available.`,
        buttons: ['Open Download Page', 'Later'],
        defaultId: 0,
        cancelId: 1,
      });
      if (answer === 0) await shell.openExternal(DOWNLOAD_PAGE);
    } catch (error) {
      await ask({ type: 'error', message: 'Could not check for updates.', detail: String(error) });
    }
  };

  // An unpackaged copy would register the bare Electron binary.
  const openAtLogin = (): boolean | null =>
    app.isPackaged ? app.getLoginItemSettings().openAtLogin : null;

  const tray = new AppTray({
    toggleVisible: () => (overlay.visible ? overlay.hide() : overlay.show()),
    whip,
    change,
    resetPosition: () => {
      overlay.resetPosition();
      overlay.show();
    },
    connect: (agent) => void connect(agent),
    toggleOpenAtLogin: () => {
      app.setLoginItemSettings({ openAtLogin: !openAtLogin() });
      refreshTray();
    },
    clearJournal: () => {
      journal.clear();
      refreshTray();
    },
    editSettings: () => void shell.openPath(store.path),
    checkForUpdates: () => void checkForUpdates(),
    quit: () => app.quit(),
  });
  let hotkeyActive = registerWhipHotkey(store.get('hotkey'), whip);

  function refreshTray(): void {
    tray.update({
      visible: overlay.visible,
      settings: store.all,
      quiet,
      hookStatus,
      hotkeyActive,
      hooks: Object.fromEntries(
        AGENTS.map((agent) => [agent, installer.status(agent)]),
      ) as Record<Agent, ReturnType<HookInstaller['status']>>,
      stats: {
        lines: stats.summary(),
        unlocked: ACHIEVEMENTS.filter((a) => a.reached(stats.totals)).map((a) => a.title),
        locked: ACHIEVEMENTS.filter((a) => !a.reached(stats.totals)),
      },
      journal: journal.report(),
      openAtLogin: openAtLogin(),
    });
  }
  refreshTray();

  let shownQuiet = quiet;
  let shownJournal = '';
  const clock = setInterval(() => {
    const now = isQuiet(store.get('quietHours'));
    if (now !== quiet) {
      quiet = now;
      send(IPC.settings, settings());
    }
    // Time in the journal passes by itself. An open menu is only replaced when it has to be.
    const written = JSON.stringify(journal.report());
    if (now !== shownQuiet || written !== shownJournal) refreshTray();
    shownQuiet = now;
    shownJournal = written;
  }, CLOCK_MS);

  ipcMain.handle(
    IPC.init,
    (): InitPayload => ({
      settings: settings(),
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
  ipcMain.on(IPC.toggleMute, () => change({ muted: !store.get('muted') }));
  ipcMain.on(IPC.recordHit, (_event: IpcMainEvent, combo: unknown) => {
    stats.hit(typeof combo === 'number' ? combo : 1);
    refreshTraySoon();
  });
  ipcMain.on(IPC.recordCoffee, (_event: IpcMainEvent, endedStrike: unknown) => {
    stats.coffee(endedStrike === true);
    refreshTraySoon();
  });
  ipcMain.on(IPC.openSession, (_event: IpcMainEvent, agent: unknown, session: unknown) => {
    if (AGENTS.includes(agent as Agent) && typeof session === 'string') {
      hosts.show({ agent: agent as Agent, session });
    }
  });
  ipcMain.on(
    IPC.markSession,
    (_event: IpcMainEvent, agent: unknown, session: unknown, wanted: unknown) => {
      if (!AGENTS.includes(agent as Agent) || typeof session !== 'string') return;
      const key = `${agent as Agent}/${session}`;
      const mark = MARKS.find((one) => one === wanted);
      if (mark) marks.set(key, mark);
      else marks.delete(key);
      // So that a reload, and a reminder that is already due, know about it.
      for (const [other, event] of [...lastEvents]) {
        if (other !== key && !other.startsWith(`${key}/`)) continue;
        const { mark: _, ...rest } = event;
        const next = mark ? { ...rest, mark } : rest;
        lastEvents.set(other, next);
        reminders.hear(next);
      }
    },
  );
  ipcMain.on(IPC.hide, () => overlay.hide());

  // Rebuilding the menu for every hit of a combo would be wasteful.
  let trayTimer: NodeJS.Timeout | null = null;
  function refreshTraySoon(): void {
    trayTimer ??= setTimeout(() => {
      trayTimer = null;
      refreshTray();
    }, 1500);
  }

  app.on('second-instance', () => overlay.show());
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    unregisterHotkeys();
    clearInterval(clock);
    if (trayTimer) clearTimeout(trayTimer);
    reminders.clear();
    stats.flush();
    journal.flush();
    tray.destroy();
    void hookServer?.close();
  });

  try {
    hookServer = await startHookServer(port, (event, hostApp) => {
      if (process.platform === 'darwin') hosts.remember(event, hostApp);
      // A mark on a session holds for its subagents as well.
      const key = `${event.agent}/${event.session.split('/')[0]}`;
      const mark = marks.get(key);
      if (event.gone) marks.delete(key);
      else if (mark) marks.set(key, mark);
      broadcast({
        ...event,
        ...(hosts.has(event) ? { canOpen: true } : {}),
        ...(mark ? { mark } : {}),
      });
    });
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
