import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Notification,
  app,
  ipcMain,
  shell,
  type IpcMainEvent,
} from 'electron';
import {
  AGENTS,
  IPC,
  MARKS,
  SETTINGS_ACTIONS,
  WORKERS,
  type Agent,
  type InitPayload,
  type Mark,
  type PackFile,
  type SettingsPayload,
  type Worker,
  type OverlayEvent,
  type OverlaySettings,
  type SpriteSources,
  type Usage,
} from '../shared/types';
import { say as translate, sayLabel, type Language } from '../shared/strings';
import { Countdown } from './countdown';
import { Connections } from './connections';
import { checkForUpdates, connectAgent, removePack, saveReplay, type Say } from './dialogs';
import { HookInstaller, TARGETS } from './hook-installer';
import { startHookServer, type HookServer } from './hook-server';
import { TEST_SESSION } from './hook-test';
import { HostApps } from './host-apps';
import { Journal } from './journal';
import { registerWhipHotkey, unregisterHotkeys } from './hotkey';
import { Packs } from './packs';
import { isQuiet } from './quiet-hours';
import { RecentMap } from './recent';
import { Reminders, isQuestion, type ReminderKind } from './reminders';
import { ACHIEVEMENTS, Stats } from './stats';
import { Store, resolvePort, type StoreData } from './store';
import { SessionNames } from './session-names';
import { SettingsWindow } from './settings-window';
import { AppTray } from './tray';
import { OverlayWindow } from './window';

// Safe mode is the only mode: nothing in this app sends keystrokes, signals or
// Ctrl+C to another process. A whip is an animation and a sound, nothing more.

/** Holding the hotkey auto-repeats on Windows; this keeps it to a crackable pace. */
const MIN_WHIP_INTERVAL_MS = 80;
/** How often to look whether a quiet hour has begun or ended. */
const CLOCK_MS = 20_000;
/** How long the bot of a connection test stays after it has cheered. */
const TEST_LINGERS_MS = 6000;

const toUrl = (png: Buffer): string => `data:image/png;base64,${png.toString('base64')}`;

/** A sheet in <userData>/assets overrides one shipped in the app's assets folder. */
function loadSheet(name: string): string | null {
  for (const dir of [app.getPath('userData'), app.getAppPath()]) {
    const file = join(dir, 'assets', name);
    if (existsSync(file)) return toUrl(readFileSync(file));
  }
  return null;
}

function loadSheets(packs: Packs, pack: string): SpriteSources {
  const names = ['dev', ...WORKERS] as const;
  return Object.fromEntries(
    names.map((name) => {
      const png = packs.read(pack, name);
      return [name, png ? toUrl(png) : loadSheet(`${name}-sheet.png`)];
    }),
  ) as SpriteSources;
}

/** A question, or a problem that keeps the session from going on. */
const needsYou = (event: OverlayEvent): boolean =>
  isQuestion(event) || (event.problem !== undefined && event.problem !== 'blocked');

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
  const installer = new HookInstaller(port, undefined, undefined, undefined, () => store.get('usage'));
  const packs = new Packs(join(app.getPath('userData'), 'packs'));
  let spriteRevision = 0;
  const usages = new RecentMap<Usage>();
  let hookServer: HookServer | null = null;
  let lastWhip = 0;
  let quiet = isQuiet(store.get('quietHours'));

  const send = (channel: string, payload: unknown): void => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  };

  const language = (): Language =>
    store.get('language') ?? (app.getLocale().startsWith('vi') ? 'vi' : 'en');
  const say: Say = (text, ...values) => translate(language(), text, ...values);
  let hookStatus = (): string => say('Hooks: starting...');

  const hosts = new HostApps();
  const marks = new RecentMap<Mark>();
  const names = new SessionNames();
  const connections = new Connections(installer, () => settingsWindow.refresh());
  let portTaken: number | null = null;
  const journal = new Journal(join(app.getPath('userData'), 'journal.json'), () =>
    store.get('journal'),
  );

  /** Tells you what a session needs while the overlay is hidden and cannot. */
  const notify = (event: OverlayEvent, kind: ReminderKind = 'question'): void => {
    if (!Notification.isSupported()) return;
    const { agent, name, label } = event;
    const project = event.nick ?? event.project;
    const who = agent === 'other' ? (name ?? agent) : TARGETS[agent].name;
    const news =
      kind === 'silence'
        ? say('No news for {0} minutes. Something may be stuck.', store.get('silenceAfter'))
        : sayLabel(language(), label ?? 'Need input!');
    const notification = new Notification({
      title: say(kind === 'silence' ? '{0} has gone quiet' : '{0} needs you', who),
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

  const countdown = new Countdown(
    () => {
      send(IPC.deadline, countdown.endsAt);
      refreshTray();
    },
    () => {
      if (overlay.visible) return send(IPC.alarm, null);
      if (!Notification.isSupported()) return;
      new Notification({
        title: say('Time is up!'),
        body: say('{0} minutes are over.', countdown.minutes),
        silent: store.get('muted') || quiet,
      }).show();
    },
  );
  const countDown = (minutes: unknown): void => {
    if (typeof minutes === 'number' && minutes > 0) countdown.start(minutes);
    else countdown.stop();
  };

  const broadcast = (event: OverlayEvent): void => {
    // A whip is momentary, so it never replaces the state a reload should restore.
    if (event.state !== 'whip') {
      const key = `${event.agent}/${event.session}`;
      const lasting = event.state === 'working' || isQuestion(event) || event.background;
      if (lasting || needsYou(event)) lastEvents.set(key, event);
      // After a failed tool, the session goes on with whatever it was doing.
      else if (event.state !== 'error' || event.turnOver) lastEvents.delete(key);
    }
    send(IPC.event, event);
    if (event.session === TEST_SESSION) return;
    reminders.hear(event);
    journal.hear(event);
    if (needsYou(event) && event.mark !== 'muted' && !overlay.visible) notify(event);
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
    language: language(),
    character: store.get('character'),
    hair: store.get('hair'),
    hairColor: store.get('hairColor'),
    clothes: store.get('clothes'),
    spriteRevision,
  });
  const change = (changes: Partial<StoreData>): void => {
    store.update(changes);
    if ('quietHours' in changes) quiet = isQuiet(store.get('quietHours'));
    if ('hotkey' in changes) hotkeyActive = registerWhipHotkey(store.get('hotkey'), whip);
    if ('alwaysOnTop' in changes) overlay.applyAlwaysOnTop();
    if ('hideOverFullScreen' in changes) overlay.applySpaces();
    if ('opacity' in changes || 'hideFromCapture' in changes) overlay.applyLook();
    if ('size' in changes) overlay.applySize();
    if ('pack' in changes) spriteRevision += 1;
    send(IPC.settings, settings());
    refreshTray();
    // The status line is part of the hooks, so they have to be written again.
    if ('usage' in changes && installer.status('claude') === 'outdated') connect('claude');
  };

  // An unpackaged copy would register the bare Electron binary.
  const openAtLogin = (): boolean | null =>
    app.isPackaged ? app.getLoginItemSettings().openAtLogin : null;

  const toggleOpenAtLogin = (): void => {
    app.setLoginItemSettings({ openAtLogin: !openAtLogin() });
    refreshTray();
  };
  const connect = (agent: Agent): void => void connectAgent(installer, agent, say).then(refreshTray);
  const settingsWindow = new SettingsWindow(
    (): SettingsPayload => ({
      values: store.all,
      language: language(),
      platform: process.platform,
      version: app.getVersion(),
      hotkeyActive,
      openAtLogin: openAtLogin(),
      hooks: connections.all,
      portTaken,
      packs: packs.list(),
      statusLineTaken: installer.statusLineTaken,
      deadline: countdown.endsAt,
    }),
  );

  const tray = new AppTray({
    toggleVisible: () => (overlay.visible ? overlay.hide() : overlay.show()),
    whip,
    change,
    resetPosition: () => {
      overlay.resetPosition();
      overlay.show();
    },
    connect,
    toggleOpenAtLogin,
    clearJournal: () => {
      journal.clear();
      refreshTray();
    },
    countDown,
    saveReplay: () => send(IPC.captureReplay, null),
    openSettings: (section) => settingsWindow.open(section),
    checkForUpdates: () => void checkForUpdates(say),
    quit: () => app.quit(),
  });
  let hotkeyActive = registerWhipHotkey(store.get('hotkey'), whip);

  function refreshTray(): void {
    settingsWindow.refresh();
    tray.update({
      say,
      visible: overlay.visible,
      settings: store.all,
      quiet,
      hookStatus: hookStatus(),
      hotkeyActive,
      hooks: Object.fromEntries(
        AGENTS.map((agent) => [agent, installer.status(agent)]),
      ) as Record<Agent, ReturnType<HookInstaller['status']>>,
      stats: {
        lines: stats.summary(language()),
        unlocked: ACHIEVEMENTS.filter((a) => a.reached(stats.totals)).map((a) => a.title),
        locked: ACHIEVEMENTS.filter((a) => !a.reached(stats.totals)),
      },
      journal: journal.report(language()),
      openAtLogin: openAtLogin(),
      deadline: countdown.endsAt,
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
    const written = JSON.stringify(journal.report('en'));
    if (now !== shownQuiet || written !== shownJournal) refreshTray();
    shownQuiet = now;
    shownJournal = written;
  }, CLOCK_MS);

  ipcMain.handle(
    IPC.init,
    (): InitPayload => ({
      settings: settings(),
      sprites: loadSheets(packs, store.get('pack')),
      lastEvents: [...lastEvents.values()],
      deadline: countdown.endsAt,
      usages: [...usages.values()],
    }),
  );
  ipcMain.handle(IPC.sprites, () => loadSheets(packs, store.get('pack')));
  ipcMain.on(IPC.saveReplay, (_event: IpcMainEvent, gif: unknown) => {
    void saveReplay(gif instanceof Uint8Array ? gif : null, say);
  });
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
    if (WORKERS.includes(agent as Worker) && typeof session === 'string') {
      hosts.show({ agent: agent as Worker, session });
    }
  });
  ipcMain.on(
    IPC.markSession,
    (_event: IpcMainEvent, agent: unknown, session: unknown, wanted: unknown) => {
      if (!WORKERS.includes(agent as Worker) || typeof session !== 'string') return;
      const key = `${agent as Worker}/${session}`;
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

  // The settings window may change more than the overlay, so check who is asking.
  const fromSettings = (event: IpcMainEvent): boolean => settingsWindow.owns(event.sender.id);
  ipcMain.handle(IPC.settingsLoad, (event) =>
    settingsWindow.owns(event.sender.id) ? settingsWindow.payload() : null,
  );
  ipcMain.on(IPC.settingsChange, (event, changes: unknown) => {
    if (fromSettings(event)) change(store.accept(changes));
  });
  ipcMain.on(IPC.settingsConnect, (event, agent: unknown) => {
    if (fromSettings(event) && AGENTS.includes(agent as Agent)) connect(agent as Agent);
  });
  ipcMain.on(IPC.settingsTest, (event, agent: unknown) => {
    if (!fromSettings(event) || !AGENTS.includes(agent as Agent)) return;
    if (!overlay.visible) overlay.show();
    void connections.test(agent as Agent).then(() => {
      // The bot has had its moment by then.
      const over = { agent: agent as Agent, session: TEST_SESSION, state: 'idle', gone: true } as const;
      setTimeout(() => broadcast(over), TEST_LINGERS_MS);
    });
  });
  ipcMain.on(IPC.settingsCountDown, (event, minutes: unknown) => {
    if (fromSettings(event)) countDown(minutes);
  });
  ipcMain.handle(IPC.settingsAddPack, (event, name: unknown, files: unknown) => {
    if (!settingsWindow.owns(event.sender.id) || typeof name !== 'string') return null;
    const result = packs.add(name, Array.isArray(files) ? (files as PackFile[]) : []);
    if ('problem' in result) return result.problem;
    change({ pack: result.pack });
    return null;
  });
  ipcMain.on(IPC.settingsRemovePack, (event, name: unknown) => {
    if (!fromSettings(event) || typeof name !== 'string' || !packs.list().includes(name)) return;
    void removePack(packs.path(name), name, say).then((removed) => {
      if (removed) change({ pack: '' });
    });
  });
  ipcMain.on(IPC.settingsAct, (event, wanted: unknown) => {
    const action = SETTINGS_ACTIONS.find((one) => one === wanted);
    if (!fromSettings(event) || !action) return;
    if (action === 'whip') whip();
    else if (action === 'openFile') void shell.openPath(store.path);
    else toggleOpenAtLogin();
  });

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
    countdown.stop();
    if (trayTimer) clearTimeout(trayTimer);
    reminders.clear();
    stats.flush();
    journal.flush();
    tray.destroy();
    void hookServer?.close();
  });

  try {
    hookServer = await startHookServer(port, (event, hostApp) => {
      if (connections.hear(event)) return broadcast(event);
      if (process.platform === 'darwin') hosts.remember(event, hostApp);
      const nick = names.nick(event);
      // A mark on a session holds for its subagents as well.
      const key = `${event.agent}/${event.session.split('/')[0]}`;
      const mark = marks.get(key);
      if (event.gone) marks.delete(key);
      else if (mark) marks.set(key, mark);
      broadcast({
        ...event,
        ...(nick ? { nick } : {}),
        ...(hosts.has(event) ? { canOpen: true } : {}),
        ...(mark ? { mark } : {}),
      });
    }, (usage) => {
      usages.set(usage.session, usage);
      send(IPC.usage, usage);
    });
    const address = hookServer.url.replace('http://', '');
    hookStatus = () => say('Hooks: {0}', address);
    console.log(`[hooks] listening on ${hookServer.url}`);
  } catch (error) {
    // The overlay is still useful without hooks, so say so in the tray and carry on.
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') portTaken = port;
    hookStatus = () =>
      code === 'EADDRINUSE' ? say('Hooks off: port {0} in use', port) : say('Hooks off: see log');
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
