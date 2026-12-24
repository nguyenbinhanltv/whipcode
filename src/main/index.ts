import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Notification,
  app,
  ClipboardItem,
  clipboard,
  ipcMain,
  powerMonitor,
  shell,
  type IpcMainEvent,
} from 'electron';
import {
  AGENTS,
  IPC,
  MARKS,
  NEWS,
  SETTINGS_ACTIONS,
  SOUNDS,
  WORKERS,
  type Agent,
  type Banner,
  type Hit,
  type Hotkey,
  type JournalPayload,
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
import { ruleFor, type ProjectMark } from '../shared/projects';
import { languageOf, roughTime, say as translate, sayLabel, timeOfDay, type Language } from '../shared/strings';
import { Attention, needsYou } from './attention';
import { CommandRunner } from './commands';
import { Connections } from './connections';
import { Countdown } from './countdown';
import {
  checkForUpdates,
  connectAgent,
  forgetLevels,
  removePack,
  saveCsv,
  saveReplay,
  saveWeekCard,
  type Say,
} from './dialogs';
import { Folders } from './folders';
import { HookInstaller, TARGETS } from './hook-installer';
import { startHookServer, type HookServer } from './hook-server';
import { TEST_SESSION } from './hook-test';
import { HostApps } from './host-apps';
import { Journal } from './journal';
import { registerHotkey, unregisterHotkeys } from './hotkey';
import { Packs } from './packs';
import { PageWindow } from './page-window';
import { Presence } from './presence';
import { Quests } from './quests';
import { isQuiet } from './quiet-hours';
import { RecentMap } from './recent';
import { Reminders, isQuestion, type ReminderKind } from './reminders';
import { ACHIEVEMENTS, Stats } from './stats';
import { Store, resolvePort, type StoreData } from './store';
import { SessionNames } from './session-names';
import { AppTray } from './tray';
import { UpdateWatch } from './update-watch';
import { DOWNLOAD_PAGE, findUpdate } from './updates';
import { OverlayWindow } from './window';

// Safe mode is the only mode: nothing in this app sends keystrokes, signals or
// Ctrl+C to another process. A whip is an animation and a sound, nothing more.

/** Holding the hotkey auto-repeats on Windows; this keeps it to a crackable pace. */
const MIN_WHIP_INTERVAL_MS = 80;
/** How often to look whether a quiet hour has begun or ended. */
const CLOCK_MS = 20_000;
/** How long the bot of a connection test stays after it has cheered. */
const TEST_LINGERS_MS = 6000;
/** How often to look whether you are at the computer. */
const PRESENCE_MS = 5000;
const SNOOZE_MS = 60 * 60_000;
/** Seconds. An answer within this time counts for the quest. */
const QUICK_ANSWER = 60;

const MAX_PNG_BYTES = 8_000_000;
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47];
const isPng = (data: unknown): data is Uint8Array =>
  data instanceof Uint8Array &&
  data.length < MAX_PNG_BYTES &&
  PNG_HEAD.every((byte, i) => data[i] === byte);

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

async function main(): Promise<void> {
  await app.whenReady();
  if (process.platform === 'darwin') {
    app.setActivationPolicy('accessory');
    app.dock?.hide();
  }

  const store = new Store(join(app.getPath('userData'), 'config.json'));
  const overlay = new OverlayWindow(store, () => {
    send(IPC.shown, overlay.visible);
    refreshTray();
  });
  const { win } = overlay;
  const lastEvents = new RecentMap<OverlayEvent>();
  const port = resolvePort(store);
  const installer = new HookInstaller(port, undefined, undefined, undefined, () => store.get('usage'));
  const packs = new Packs(join(app.getPath('userData'), 'packs'));
  let spriteRevision = 0;
  const usages = new RecentMap<Usage>();
  let hookServer: HookServer | null = null;
  let lastWhip = 0;
  /** Until when you want an hour of silence. */
  let snoozedUntil: number | null = null;
  const silentNow = (): boolean => snoozedUntil !== null || isQuiet(store.get('quietHours'));
  let quiet = silentNow();

  const send = (channel: string, payload: unknown): void => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  };

  const language = (): Language =>
    store.get('language') ?? languageOf(app.getLocale());
  const say: Say = (text, ...values) => translate(language(), text, ...values);
  let hookStatus = (): string => say('Hooks: starting...');

  const hosts = new HostApps();
  const folders = new Folders(
    (url) => void shell.openExternal(url).catch((error: unknown) => console.warn('[open]', error)),
    (scheme) => app.getApplicationNameForProtocol(scheme) !== '',
  );
  /** What you want from single sessions. Null is a decision too, against the rule of the project. */
  const marks = new RecentMap<Mark | null>();
  /** The latest news of every open session and subagent. */
  const sessions = new RecentMap<OverlayEvent>();
  const names = new SessionNames();
  const connections = new Connections(installer, () => {
    settingsWindow.refresh();
    guide.refresh();
  });
  let portTaken: number | null = null;
  const journal = new Journal(join(app.getPath('userData'), 'journal.json'), () =>
    store.get('journal'),
  );

  /** What you want from the session of an event, or from its project. */
  const markOf = ({ agent, session, project }: OverlayEvent): ProjectMark | null => {
    const own = marks.get(`${agent}/${session.split('/')[0]}`);
    return own === undefined ? (ruleFor(store.get('projects'), project).mark ?? null) : own;
  };
  const attention = new Attention((event) => {
    const mark = markOf(event);
    return mark === 'muted' || mark === 'hidden';
  });

  const whoIs = ({ agent, name }: OverlayEvent): string =>
    agent === 'other' ? (name ?? agent) : TARGETS[agent].name;
  const inform = (title: string, body: string, onClick = (): void => overlay.show()): void => {
    // An hour of silence is meant for these as well.
    if (!Notification.isSupported() || snoozedUntil !== null) return;
    const notification = new Notification({ title, body, silent: store.get('muted') || quiet });
    notification.on('click', onClick);
    notification.on('failed', (_event, error) => console.warn('[notify]', error));
    notification.show();
  };
  /** Brings the app of a session to the front, or at least the overlay. */
  const goTo = (event: OverlayEvent): void => {
    if (hosts.show(event)) return;
    overlay.show();
    send(IPC.reminder, event);
  };
  const informAbout = (event: OverlayEvent, title: string, news: string): void => {
    const project = event.nick ?? event.project;
    inform(title, project ? `${project}: ${news}` : news, () => {
      if (!hosts.show(event)) overlay.show();
    });
  };
  /** Tells you what a session needs while the overlay is hidden and cannot. */
  const notify = (event: OverlayEvent, kind: ReminderKind = 'question'): void => {
    const silence = say('No news for {0} minutes. Something may be stuck.', store.get('silenceAfter'));
    if (kind === 'silence') informAbout(event, say('{0} has gone quiet', whoIs(event)), silence);
    else {
      const news = sayLabel(language(), event.label ?? 'Need input!');
      informAbout(event, say('{0} needs you', whoIs(event)), news);
    }
  };
  /** Shows a sign in the overlay, or a notification while it is hidden. */
  const announce = (head: string, title: string, text: string): void => {
    if (overlay.visible) send(IPC.banner, { head, text } satisfies Banner);
    else inform(title, text);
  };
  const jump = (): void => {
    const [first] = attention.waiting;
    if (first) return goTo(first.event);
    announce('ALL CLEAR!', say('All clear!'), say('Nobody is waiting for you.'));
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

  /** Good news that can wait: nobody needs a notification about it. */
  const cheer = (head: string, text: string, project?: string): void => {
    if (!overlay.visible) return;
    send(IPC.banner, { head, text, cheer: project === undefined ? {} : { project } } satisfies Banner);
  };
  const quests = new Quests(
    join(app.getPath('userData'), 'quests.json'),
    (kind) => (kind !== 'beats' || store.get('music')) && (kind !== 'strokes' || store.get('officeCat')),
    (quest, streak) => {
      cheer('QUEST DONE!', say(quest.text, quest.goal));
      if (streak === null) return;
      const days = streak === 1 ? say('See you tomorrow!') : say('{0} days in a row!', streak);
      cheer('ALL QUESTS DONE!', days);
      stats.questDay();
    },
  );
  /** Counts something for the quests of today, unless you do not want any. */
  const quest = (note: (quests: Quests) => void): void => {
    if (!store.get('quests')) return;
    note(quests);
    refreshTraySoon();
  };
  /** Counts a finished turn, and celebrates when the bot has reached a new level. */
  const finish = ({ agent, project }: OverlayEvent): void => {
    const before = project === undefined ? 0 : stats.level(project);
    stats.finish(agent, project);
    quest((today) => {
      today.add('turns');
      if (project !== undefined) today.meet('projects', project);
    });
    if (project === undefined || stats.level(project) === before) return;
    cheer('LEVEL UP!', say('{0} is now level {1}', project, stats.level(project)), project);
  };

  const countdown = new Countdown(
    () => {
      send(IPC.deadline, countdown.endsAt);
      refreshTray();
    },
    () => {
      if (overlay.visible) send(IPC.alarm, null);
      else inform(say('Time is up!'), say('{0} minutes are over.', countdown.minutes));
    },
  );
  const countDown = (minutes: unknown): void => {
    if (typeof minutes === 'number' && minutes > 0) countdown.start(minutes);
    else countdown.stop();
  };

  let shownWaiting = '';
  /** Keeps the number in the menu bar up to date. */
  const showWaiting = (): void => {
    const waiting = JSON.stringify(attention.waiting.map(({ event, since }) => [event, since]));
    if (waiting !== shownWaiting) refreshTray();
    shownWaiting = waiting;
  };

  const broadcast = ({ folder: _, ...news }: OverlayEvent): void => {
    const testing = news.session === TEST_SESSION;
    const asked = attention.openFor(news);
    const took = testing ? null : attention.hear(news);
    if (news.state === 'working' && asked !== null && asked <= QUICK_ANSWER) {
      quest((today) => today.add('answers'));
    }
    if (news.state === 'done' && !testing) finish(news);
    const event = {
      ...news,
      ...(took === null ? {} : { took }),
      ...(news.project === undefined || testing ? {} : { level: stats.level(news.project) }),
    };
    // A whip is momentary, so it never replaces the state a reload should restore.
    if (event.state !== 'whip') {
      const key = `${event.agent}/${event.session}`;
      const lasting = event.state === 'working' || isQuestion(event) || event.background;
      // After the cheer, only what still runs in the background is left.
      if (lasting && event.state === 'done') lastEvents.set(key, { ...event, state: 'idle' });
      else if (lasting || needsYou(event)) lastEvents.set(key, event);
      // After a failed tool, the session goes on with whatever it was doing.
      else if (event.state !== 'error' || event.turnOver) lastEvents.delete(key);
    }
    send(IPC.event, event);
    if (testing) return;
    reminders.hear(event);
    journal.hear(event);
    if (needsYou(event) && event.mark !== 'muted' && !overlay.visible) notify(event);
    const long = store.get('notifyAfter') * 60;
    if (event.mark !== 'muted' && !quiet) runCommand(event, asked === null, took);
    if (took !== null && long > 0 && took >= long && event.mark !== 'muted') {
      const news = say('Done in {0}!', roughTime(language(), took));
      informAbout(event, say('{0} is done', whoIs(event)), news);
    }
    if (event.state === 'done') refreshTray();
    showWaiting();
  };

  const commands = new CommandRunner(() => store.get('commands'));
  /** Runs your own command when an event is news. `asks` says that its question has not been open before. */
  const runCommand = (event: OverlayEvent, asks: boolean, took: number | null): void => {
    const failed = event.state === 'error' && (event.turnOver === true || event.agent === 'other');
    const finished = event.state === 'done' && !event.background && !event.session.includes('/');
    const news = needsYou(event) && !failed ? (asks ? 'question' : null) : failed ? 'error' : finished ? 'done' : null;
    if (news) void commands.run(news, { who: whoIs(event), event, took });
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
    sounds: store.get('sounds'),
    voice: store.get('voice'),
    typing: store.get('typing'),
    music: store.get('music'),
    weapon: store.get('weapon'),
    backdrop: store.get('backdrop'),
    officeCat: store.get('officeCat'),
    revenge: store.get('revenge'),
    birthday: store.get('birthday'),
    surprises: store.get('surprises'),
    lines: store.get('lines'),
    reduceMotion: store.get('reduceMotion'),
    silenceAfter: store.get('silenceAfter'),
    desks: store.get('desks'),
    swapped: store.get('swapped'),
    close: store.get('close'),
    bigText: store.get('bigText'),
    stateSigns: store.get('stateSigns'),
    projects: store.get('projects'),
    language: language(),
    character: store.get('character'),
    hair: store.get('hair'),
    hairColor: store.get('hairColor'),
    clothes: store.get('clothes'),
    spriteRevision,
  });
  const change = (changes: Partial<StoreData>): void => {
    store.update(changes);
    if ('quietHours' in changes) quiet = silentNow();
    if ('hotkey' in changes || 'jumpHotkey' in changes) registerHotkeys();
    if ('projects' in changes) applyRules();
    if ('alwaysOnTop' in changes) overlay.applyAlwaysOnTop();
    if ('hideOverFullScreen' in changes) overlay.applySpaces();
    if ('opacity' in changes || 'hideFromCapture' in changes) overlay.applyLook();
    if ('size' in changes || 'bigText' in changes) overlay.applySize();
    if ('pack' in changes) spriteRevision += 1;
    send(IPC.settings, settings());
    refreshTray();
    // The status line is part of the hooks, so they have to be written again.
    if ('usage' in changes && installer.status('claude') === 'outdated') connect('claude');
  };

  const snooze = (on: boolean): void => {
    snoozedUntil = on ? Date.now() + SNOOZE_MS : null;
    quiet = silentNow();
    send(IPC.settings, settings());
    refreshTray();
  };
  /** Sessions on screen follow a new rule at once, also those that rest. */
  const applyRules = (): void => {
    for (const [key, seen] of [...sessions]) {
      const { agent, session } = seen;
      const mark = markOf(seen);
      if (mark === 'hidden') {
        sessions.delete(key);
        if (seen.project) folders.forget(seen.project);
        broadcast({ agent, session, state: 'idle', gone: true });
        continue;
      }
      if (!session.includes('/')) send(IPC.mark, [agent, session, mark]);
      const last = lastEvents.get(key);
      if (!last || (last.mark ?? null) === mark) continue;
      const { mark: _, ...rest } = last;
      const next = mark ? { ...rest, mark } : rest;
      lastEvents.set(key, next);
      reminders.hear(next);
    }
    showWaiting();
  };

  // An unpackaged copy would register the bare Electron binary.
  const openAtLogin = (): boolean | null =>
    app.isPackaged && process.platform !== 'linux' ? app.getLoginItemSettings().openAtLogin : null;

  const toggleOpenAtLogin = (): void => {
    app.setLoginItemSettings({ openAtLogin: !openAtLogin() });
    refreshTray();
  };
  const connect = (agent: Agent): void => void connectAgent(installer, agent, say).then(refreshTray);
  const settingsPayload = (): SettingsPayload => ({
    values: store.all,
    language: language(),
    platform: process.platform,
    version: app.getVersion(),
    hotkeysActive,
    quietUntil: snoozedUntil,
    knownProjects: knownProjects(),
    openAtLogin: openAtLogin(),
    hooks: connections.all,
    portTaken,
    packs: packs.list(),
    displays: overlay.displays,
    statusLineTaken: installer.statusLineTaken,
    deadline: countdown.endsAt,
  });
  const settingsWindow = new PageWindow({
    name: 'settings',
    width: 620,
    height: 720,
    channels: { payload: IPC.settingsPayload, show: IPC.settingsShow },
    payload: settingsPayload,
  });
  /** For new users. It changes the same things as the settings do, in the same way. */
  const guide = new PageWindow({
    name: 'guide',
    preload: 'settings',
    width: 560,
    height: 720,
    channels: { payload: IPC.settingsPayload, show: IPC.settingsShow },
    payload: settingsPayload,
  });
  const journalWindow = new PageWindow({
    name: 'journal',
    width: 780,
    height: 820,
    channels: { payload: IPC.journalPayload, show: IPC.journalShow },
    payload: (): JournalPayload => {
      const { character, hair, hairColor, clothes } = store.all;
      const agents = AGENTS.filter((agent) => stats.totals.finished[agent] > 0);
      return {
        ...journal.view(language()),
        language: language(),
        enabled: store.get('journal'),
        projects: store.get('projects'),
        agents: agents.length > 0 ? agents : ['claude'],
        style: { character, hair, hairColor, clothes },
      };
    },
  });

  /** Projects of the last weeks, of open sessions, and those with a rule. */
  const knownProjects = (): string[] => {
    const open = [...lastEvents.values()].flatMap(({ project }) => project ?? []);
    const all = new Set([...journal.projects, ...open, ...Object.keys(store.get('projects'))]);
    return [...all].sort((a, b) => a.localeCompare(b));
  };

  const updates = new UpdateWatch(store, findUpdate, (version) => {
    const open = (): void => void shell.openExternal(DOWNLOAD_PAGE);
    inform(say('Version {0} is available.', version), say('Click to open the download page.'), open);
    refreshTray();
  });

  const tray = new AppTray({
    goTo,
    newSession: (project) => void folders.start(project),
    snooze,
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
    forgetLevels: () => {
      void forgetLevels(say).then((sure) => {
        if (!sure) return;
        stats.forgetProjects();
        refreshTray();
      });
    },
    countDown,
    saveReplay: () => send(IPC.captureReplay, null),
    openSettings: (section) => settingsWindow.open(section),
    openJournal: () => journalWindow.open(),
    openGuide: () => guide.open(),
    moveTo: (display) => {
      overlay.moveTo(display);
      overlay.show();
    },
    checkForUpdates: () => void checkForUpdates(say),
    quit: () => app.quit(),
  });
  const hotkeysActive: Record<Hotkey, boolean> = { hotkey: false, jumpHotkey: false };
  function registerHotkeys(): void {
    hotkeysActive.hotkey = registerHotkey('hotkey', store.get('hotkey'), whip);
    hotkeysActive.jumpHotkey = registerHotkey('jumpHotkey', store.get('jumpHotkey'), jump);
  }
  registerHotkeys();

  function refreshTray(): void {
    settingsWindow.refresh();
    guide.refresh();
    tray.update({
      say,
      visible: overlay.visible,
      settings: store.all,
      quiet,
      snoozedUntil,
      waiting: attention.waiting.map(({ event, since }) => ({
        event,
        text: `${event.nick ?? event.project ?? whoIs(event)}: ${sayLabel(language(), event.label ?? 'Need input!')}`,
        since: timeOfDay(since),
      })),
      newSessions: folders.available ? folders.projects : null,
      hookStatus: hookStatus(),
      hotkeyActive: hotkeysActive.hotkey,
      hooks: Object.fromEntries(
        AGENTS.map((agent) => [agent, installer.status(agent)]),
      ) as Record<Agent, ReturnType<HookInstaller['status']>>,
      stats: {
        lines: stats.summary(language()),
        levels: stats.levels(
          language(),
          (project) => ruleFor(store.get('projects'), project).mark !== 'hidden',
        ),
        unlocked: ACHIEVEMENTS.filter((a) => a.reached(stats.totals)).map((a) => a.title),
        locked: ACHIEVEMENTS.filter((a) => !a.reached(stats.totals)),
      },
      quests: store.get('quests') ? { today: quests.today, streak: quests.streak } : null,
      journal: journal.report(language()),
      openAtLogin: openAtLogin(),
      displays: overlay.displays,
      newVersion: updates.found,
      deadline: countdown.endsAt,
    });
  }
  refreshTray();

  let shownQuiet = quiet;
  let shownJournal = '';
  const clock = setInterval(() => {
    if (snoozedUntil !== null && Date.now() >= snoozedUntil) snooze(false);
    // An old question stops counting without any news.
    showWaiting();
    void updates.check();
    const now = silentNow();
    if (now !== quiet) {
      quiet = now;
      send(IPC.settings, settings());
    }
    // Time in the journal passes by itself. An open menu is only replaced when it has to be.
    const written = JSON.stringify(journal.report('en'));
    if (now !== shownQuiet || written !== shownJournal) refreshTray();
    shownQuiet = now;
    shownJournal = written;
    journalWindow.refresh();
  }, CLOCK_MS);

  const presence = new Presence(
    () => powerMonitor.getSystemIdleTime(),
    (left) => {
      const text = store.get('welcomeBack') ? attention.missed(left, say, language()) : null;
      if (text) announce('WELCOME BACK!', say('While you were away'), text);
    },
  );
  const watch = setInterval(() => presence.check(), PRESENCE_MS);
  powerMonitor.on('lock-screen', () => presence.leave(true));
  powerMonitor.on('unlock-screen', () => presence.unlock());
  powerMonitor.on('suspend', () => presence.leave(false));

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
  ipcMain.on(IPC.recordHit, (_event: IpcMainEvent, hit: Partial<Hit> | null) => {
    const combo = typeof hit?.combo === 'number' ? hit.combo : 1;
    const groove = typeof hit?.groove === 'number' ? hit.groove : 0;
    stats.hit(combo);
    if (groove > 0) stats.dance(groove);
    quest((today) => {
      today.add('whips');
      today.reach('combo', combo);
      today.meet('weapons', store.get('weapon'));
      if (groove > 0) today.add('beats');
      if (hit?.full === true) today.add('force');
    });
    refreshTraySoon();
  });
  ipcMain.on(IPC.recordStroke, () => {
    stats.stroke();
    quest((today) => today.add('strokes'));
    refreshTraySoon();
  });
  ipcMain.on(IPC.recordCoffee, (_event: IpcMainEvent, endedStrike: unknown) => {
    stats.coffee(endedStrike === true);
    quest((today) => today.add('coffees'));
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
      marks.set(key, mark ?? null);
      // So that a reload, and a reminder that is already due, know about it.
      for (const [other, event] of [...lastEvents]) {
        if (other !== key && !other.startsWith(`${key}/`)) continue;
        const { mark: _, ...rest } = event;
        const next = mark ? { ...rest, mark } : rest;
        lastEvents.set(other, next);
        reminders.hear(next);
      }
      showWaiting();
    },
  );
  ipcMain.on(IPC.openSettings, () => settingsWindow.open());
  ipcMain.on(IPC.hide, () => overlay.hide());

  // Only the journal window may ask for the journal.
  const fromJournal = (event: IpcMainEvent): boolean => journalWindow.owns(event.sender.id);
  ipcMain.handle(IPC.journalLoad, (event) =>
    journalWindow.owns(event.sender.id) ? journalWindow.payload : null,
  );
  const notCopied = (error: unknown): void => console.warn('[journal] could not copy:', error);
  ipcMain.on(IPC.journalCopyNote, (event) => {
    const note = fromJournal(event) ? journal.note(language()) : null;
    if (note) clipboard.writeText(note).catch(notCopied);
  });
  ipcMain.on(IPC.journalExport, (event) => {
    if (fromJournal(event)) void saveCsv(journal.csv(), say);
  });
  ipcMain.on(IPC.journalSaveCard, (event, png: unknown) => {
    if (fromJournal(event) && isPng(png)) void saveWeekCard(png, say);
  });
  ipcMain.on(IPC.journalCopyCard, (event, png: unknown) => {
    if (!fromJournal(event) || !isPng(png)) return;
    const picture = new Blob([new Uint8Array(png)], { type: 'image/png' });
    clipboard.write([new ClipboardItem({ 'image/png': picture })]).catch(notCopied);
  });

  // The settings and the guide may change more than the overlay, so check who is asking.
  const fromSettings = ({ sender }: Pick<IpcMainEvent, 'sender'>): boolean =>
    settingsWindow.owns(sender.id) || guide.owns(sender.id);
  ipcMain.handle(IPC.settingsLoad, (event) => (fromSettings(event) ? settingsPayload() : null));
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
  ipcMain.on(IPC.settingsHearSound, (event, sound: unknown) => {
    if (fromSettings(event) && SOUNDS.some((one) => one === sound)) send(IPC.sound, sound);
  });
  ipcMain.handle(IPC.settingsTryCommand, (event, wanted: unknown) => {
    const news = NEWS.find((one) => one === wanted);
    if (!settingsWindow.owns(event.sender.id) || !news) return null;
    const label = news === 'question' ? 'Allow Bash?' : news === 'error' ? 'Turn failed' : undefined;
    const sample = { project: 'shop', ...(label ? { label } : {}) };
    return commands.run(news, { who: TARGETS.claude.name, event: sample, took: news === 'done' ? 90 : null });
  });
  ipcMain.on(IPC.settingsCountDown, (event, minutes: unknown) => {
    if (fromSettings(event)) countDown(minutes);
  });
  ipcMain.on(IPC.settingsMoveTo, (event, display: unknown) => {
    if (!fromSettings(event) || typeof display !== 'number') return;
    overlay.moveTo(display);
    refreshTray();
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
    else if (action === 'toggleSnooze') snooze(snoozedUntil === null);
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
    // First what must not get lost, whatever happens to the rest.
    stats.flush();
    quests.flush();
    journal.flush();
    unregisterHotkeys();
    clearInterval(clock);
    clearInterval(watch);
    countdown.stop();
    if (trayTimer) clearTimeout(trayTimer);
    reminders.clear();
    tray.destroy();
    void hookServer?.close();
  });

  try {
    hookServer = await startHookServer(port, (event, hostApp) => {
      if (connections.hear(event)) return broadcast(event);
      hosts.remember(event, hostApp);
      const mark = markOf(event);
      if (mark === 'hidden') return;
      folders.remember(event, hostApp);
      const nick = names.nick(event);
      // A mark on a session holds for its subagents as well.
      const key = `${event.agent}/${event.session.split('/')[0]}`;
      const own = marks.get(key);
      if (event.gone) sessions.delete(`${event.agent}/${event.session}`);
      else sessions.set(`${event.agent}/${event.session}`, event);
      if (event.gone) marks.delete(key);
      else if (own !== undefined) marks.set(key, own);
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
  if (store.fresh) guide.open();
}

if (app.requestSingleInstanceLock()) {
  main().catch((error: unknown) => {
    console.error('[main] startup failed:', error);
    app.exit(1);
  });
} else {
  app.quit();
}
