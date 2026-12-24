import type { ProjectRules } from './projects';
import type { Language, Text } from './strings';

/** The contract shared by the main process, the preload bridge and the renderer. */

export const WHIPPER_STATES = ['idle', 'working', 'done', 'error', 'whip'] as const;
export type WhipperState = (typeof WHIPPER_STATES)[number];

/** The coding agents the bot can act out. Also the `<tool>` in `POST /hook/<tool>`. */
export const AGENTS = [
  'claude',
  'codex',
  'grok',
  'antigravity',
  'cursor',
  'copilot',
  'opencode',
] as const;
export type Agent = (typeof AGENTS)[number];

/** Whoever can sit at a desk: a coding agent, or any other program that reports in. */
export const WORKERS = [...AGENTS, 'other'] as const;
export type Worker = (typeof WORKERS)[number];

/** Longest name of another program, or of another computer. More does not fit on the name plate. */
export const MAX_NAME_LENGTH = 12;

export interface OverlayEvent {
  agent: Worker;
  /** What another program calls itself, in plain ASCII. */
  name?: string;
  /** Tells apart several sessions (and subagents) of one agent. Empty when unknown. */
  session: string;
  state: WhipperState;
  label?: string;
  /** Name of the folder the session works in, in plain ASCII. */
  project?: string;
  /** The whole path of that folder. It never leaves the main process. */
  folder?: string;
  /** Name of the worktree, when it works in a second copy of the project. */
  branch?: string;
  /** Name of the computer, when it is not this one, in plain ASCII. */
  machine?: string;
  /** What you called the session yourself, in plain ASCII. */
  title?: string;
  /** How far the bot has come in this project, from 1 up. */
  level?: number;
  /** What to show instead of `project`: the title, or a number to tell two sessions apart. */
  nick?: string;
  /** How much it may do without asking, unless that is the usual. */
  mode?: Mode;
  /** The turn is over, but this many commands go on in the background. */
  background?: number;
  /** What the bot should hold while it works. */
  activity?: Activity;
  /** You just sent a prompt, so the clock starts again. */
  newTurn?: boolean;
  /** How many seconds the turn took that is over now. */
  took?: number;
  /** A tool that has just finished, and how many seconds it ran. */
  used?: { tool: string; time: number };
  /** The turn is over, although it did not end well. */
  turnOver?: boolean;
  /** Why the turn failed, when the reason has a picture of its own. */
  problem?: Problem;
  /** The app this session runs in is known and can be brought to the front. */
  canOpen?: boolean;
  /** How far it is with its own list of tasks. */
  tasks?: TaskCount;
  /** What you want to hear from this session. */
  mark?: Mark;
  /** The session has been closed. */
  gone?: boolean;
}

export interface TaskCount {
  done: number;
  total: number;
}

/** Always at a desk, or never heard. */
export const MARKS = ['pinned', 'muted'] as const;
export type Mark = (typeof MARKS)[number];

/** Only plans, edits without asking, asks a second model instead of you, or asks nobody. */
export type Mode = 'plan' | 'edits' | 'auto' | 'bypass';

/** Out of usage, no access to the account, trouble on the other end, or a command was refused. */
export type Problem = 'limit' | 'account' | 'server' | 'blocked';

/** Work that looks like something other than typing. */
export const ACTIVITIES = ['read', 'web'] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Longest label the speech bubble can show without leaving the scene. */
export const MAX_LABEL_LENGTH = 20;

export const VOLUMES = ['low', 'medium', 'high'] as const;
export type Volume = (typeof VOLUMES)[number];

/** What there is to hear about, and what it can sound like. */
export const NEWS = ['question', 'done', 'error'] as const;
export type News = (typeof NEWS)[number];
/** Command lines of yours to run for the news, or empty for none. */
export type NewsCommands = Record<News, string>;
export const MAX_COMMAND = 500;
export const SOUNDS = ['doorbell', 'chime', 'low', 'harp', 'knock', 'bird', 'none'] as const;
export type Sound = (typeof SOUNDS)[number];

export const WEAPONS = [
  'whip',
  'feather',
  'keyboard',
  'fish',
  'slipper',
  'duster',
  'fan',
] as const;
export type Weapon = (typeof WEAPONS)[number];

/** What you want the characters to say, in place of their own words. */
export const LINES = ['shout', 'answer', 'done'] as const;
export type Lines = Record<(typeof LINES)[number], string[]>;
export const MAX_LINES = 20;

/** A whip that has landed. */
export interface Hit {
  combo: number;
  /** How many in a row were on the beat of the music, with this one. */
  groove: number;
  /** You pulled the whip back all the way. */
  full: boolean;
}

/** What stands behind the characters. */
export const BACKDROPS = ['none', 'cafe', 'servers', 'beach'] as const;
export type Backdrop = (typeof BACKDROPS)[number];

/** Who holds the whip. */
export const CHARACTERS = ['dev', 'cat'] as const;
export const HAIRS = ['messy', 'short', 'long', 'bun'] as const;
/** Of the hair, or of the cat's fur. */
export const HAIR_COLORS = ['brown', 'black', 'blond', 'red', 'grey'] as const;
export const CLOTHES = ['blue', 'green', 'purple', 'black', 'pink'] as const;

export interface DevStyle {
  character: (typeof CHARACTERS)[number];
  hair: (typeof HAIRS)[number];
  hairColor: (typeof HAIR_COLORS)[number];
  clothes: (typeof CLOTHES)[number];
}

/** Width and height that a PNG with a character must have. */
export const SHEET_SIZES = { dev: [256, 240], bot: [224, 312] } as const;

/** A usage limit of the account. `used` is a percentage, `resetsAt` in milliseconds. */
export interface Limit {
  window: 'five_hour' | 'seven_day';
  used: number;
  resetsAt: number | null;
}

/** The prompt cache of a session. While it is warm, going on is cheap and fast. */
export interface Cache {
  warm: boolean;
  /** When it goes cold unless something happens, in milliseconds. */
  expiresAt: number | null;
  /** How long it stays warm after each answer, in seconds. */
  lasts: number;
}

export const REVIEWS = ['approved', 'pending', 'changes_requested', 'draft'] as const;
export interface PullRequest {
  number: number;
  /** What the reviewers say, if that is known. */
  review: (typeof REVIEWS)[number] | null;
}

/** What Claude Code tells its status line, as far as we care. */
export interface Usage {
  session: string;
  /** How full the context is, in percent. */
  context: number | null;
  limits: Limit[];
  cache: Cache | null;
  /** Of the branch the session works on. */
  pr: PullRequest | null;
}

/** A PNG on its way from the settings window to a folder of its own. */
export interface PackFile {
  name: string;
  data: Uint8Array;
}

/** Everything the renderer needs to know about the user's choices. */
export interface OverlaySettings extends DevStyle {
  /** Silences everything below as well. */
  muted: boolean;
  /** It is a quiet hour, which silences the overlay just like `muted`. */
  quiet: boolean;
  volume: Volume;
  sounds: Record<News, Sound>;
  /** The beeps the characters talk in. */
  voice: boolean;
  /** A tick for every key the bot hits. */
  typing: boolean;
  /** Music for as long as somebody works. */
  music: boolean;
  weapon: Weapon;
  backdrop: Backdrop;
  /** A cat lives next to the desks. */
  officeCat: boolean;
  /** A bot whips back when its question stays open for too long. */
  revenge: boolean;
  /** `MM-DD`, or empty. */
  birthday: string;
  /** Now and then the printer jams, or something like that. */
  surprises: boolean;
  lines: Lines;
  /** No flashes and no shaking, also when the system does not ask for it. */
  reduceMotion: boolean;
  /** Minutes without news before a busy session counts as silent, or 0 for never. */
  silenceAfter: number;
  /** How many sessions may have a desk at the same time. */
  desks: number;
  /** The bots sit on the left, and you stand on the right. */
  swapped: boolean;
  /** You stand next to the desks instead of at the other end of the screen. */
  close: boolean;
  /** What the bots say, signs and the list of sessions are twice as big. */
  bigText: boolean;
  /** Every state has a shape, not only a colour. */
  stateSigns: boolean;
  /** By the name of the project. */
  projects: ProjectRules;
  language: Language;
  /** Changes when the PNGs with characters do. */
  spriteRevision: number;
}

export const MAX_DESKS = 3;

export interface QuietHours {
  /** `HH:MM`, local time. `to` may be earlier than `from`, which means the next morning. */
  from: string;
  to: string;
}

/** Everything the user can choose. */
export interface Preferences extends Omit<OverlaySettings, 'quiet' | 'language' | 'spriteRevision'> {
  /** Null follows the system. */
  language: Language | null;
  /** An Electron accelerator, or empty for none. */
  hotkey: string;
  /** The same, for the shortcut that goes to the session that has waited longest. */
  jumpHotkey: string;
  quietHours: QuietHours | null;
  size: Size;
  /** Percent. */
  opacity: number;
  hideFromCapture: boolean;
  /** Stay out of the way of full-screen apps. Only macOS can do this. */
  hideOverFullScreen: boolean;
  alwaysOnTop: boolean;
  /** Bring open questions up again after a while. */
  remindQuestions: boolean;
  /** Send a notification when a turn took at least this many minutes, or 0 for never. */
  notifyAfter: number;
  /** Say what happened while you were away. */
  welcomeBack: boolean;
  /** Three small quests a day. */
  quests: boolean;
  /** Note down how long agents worked and waited, per project. */
  journal: boolean;
  commands: NewsCommands;
  /** Folder with your own characters, or empty for the built-in ones. */
  pack: string;
  /** Let Claude Code's status line report context and limits. */
  usage: boolean;
  /** Ask GitHub for a new version once a week. */
  checkUpdates: boolean;
}

/** A screen the overlay can move to. */
export interface DisplayChoice {
  id: number;
  name: string;
  current: boolean;
}

/**
 * `missing`: the agent is not on this computer. `outdated`: our hooks are there, but from another
 * version or for another port. `broken`: the file is not valid JSON, so we keep our hands off it.
 */
export type HookStatus = 'missing' | 'off' | 'on' | 'outdated' | 'broken';

/** How the connection to an agent is doing. */
export interface Connection {
  name: string;
  status: HookStatus;
  /** When it last reported in since the app started, in milliseconds. */
  heard: number | null;
  /** All hooks are switched off in the agent's own settings. */
  disabled: boolean;
  test: TestResult | null;
}

/** Of running our own hooks the way the agent does. */
export type TestResult = 'running' | 'arrived' | 'lost';

/** What the settings window shows. */
export interface SettingsPayload {
  values: Preferences;
  language: Language;
  platform: string;
  version: string;
  /** Whether the system has accepted the shortcuts. */
  hotkeysActive: Record<Hotkey, boolean>;
  /** Until when it is quiet because you asked for it, in milliseconds. */
  quietUntil: number | null;
  /** Every project that is known, by name. */
  knownProjects: string[];
  /** Null when the system cannot open this copy at login. */
  openAtLogin: boolean | null;
  hooks: Record<Agent, Connection>;
  /** The port, when another program has taken it, so that no hook can reach us. */
  portTaken: number | null;
  packs: string[];
  displays: DisplayChoice[];
  /** Claude Code already shows a status line that is not ours. */
  statusLineTaken: boolean;
  /** When the countdown ends, in milliseconds, or null while there is none. */
  deadline: number | null;
}

/** The settings that hold a shortcut. */
export type Hotkey = 'hotkey' | 'jumpHotkey';

export const SETTINGS_ACTIONS = ['toggleOpenAtLogin', 'openFile', 'whip', 'toggleSnooze'] as const;
export type SettingsAction = (typeof SETTINGS_ACTIONS)[number];

/** What the preload of the settings window exposes as `window.settings`. */
export interface SettingsApi {
  load(): Promise<SettingsPayload>;
  onUpdate(listener: (payload: SettingsPayload) => void): void;
  /** The menu wants to show the part of the page with this id. */
  onShow(listener: (section: string) => void): void;
  change(changes: Partial<Preferences>): void;
  act(action: SettingsAction): void;
  connect(agent: Agent): void;
  /** Runs the hooks of an agent the way it would, to see whether they arrive. */
  test(agent: Agent): void;
  /** Plays a sound once. */
  hearSound(sound: Sound): void;
  /** Runs your command for some news once. Returns its exit code, or null when it did not end by itself. */
  tryCommand(news: News): Promise<number | null>;
  /** Starts a countdown, or stops it with null. */
  countDown(minutes: number | null): void;
  /** Moves the overlay to the display with this id. */
  moveTo(display: number): void;
  /** Returns what is wrong with the files, or null when the pack was added. */
  addPack(name: string, files: PackFile[]): Promise<PackProblem | null>;
  removePack(name: string): void;
}

export type PackProblem = 'nothing' | 'size' | 'failed';

/**
 * Logical scene size in art pixels, and how many CSS pixels each one covers at each
 * size. The scene is as wide as the screen; this is the least it needs to fit both characters.
 */
export const MIN_SCENE_WIDTH = 160;
export const SCENE_HEIGHT = 100;
export const SCENE_SCALES = { small: 1.5, medium: 2, large: 3 } as const;
export type Size = keyof typeof SCENE_SCALES;
/** The scene is this much higher with big text, which needs more room above the heads. */
export const BIG_TEXT_ROOM = 24;

/** Optional external sprite sheets as data URLs; null means "use the built-in art". */
export type SpriteSources = Record<'dev' | Worker, string | null>;

export interface InitPayload {
  settings: OverlaySettings;
  sprites: SpriteSources;
  /** What each session is busy with or waiting for, oldest first, to resume after a reload. */
  lastEvents: OverlayEvent[];
  /** When the countdown ends, in milliseconds, or null while there is none. */
  deadline: number | null;
  usages: Usage[];
}

/** A sign next to the dev. The head is in capitals of the small font. */
export interface Banner {
  head: string;
  text: string;
  /** Good news about the project with this name, or about you. */
  cheer?: { project?: string };
}

/** What the preload exposes as `window.whipper`. */
export interface WhipperApi {
  init(): Promise<InitPayload>;
  onEvent(listener: (event: OverlayEvent) => void): void;
  onSettings(listener: (settings: OverlaySettings) => void): void;
  /** A question has been waiting, or a busy session has been silent, for a while. */
  onReminder(listener: (event: OverlayEvent) => void): void;
  onAchievement(listener: (title: Text) => void): void;
  onBanner(listener: (banner: Banner) => void): void;
  /** What you want from a session has changed in the settings. */
  onMark(listener: (agent: Worker, session: string, mark: Mark | null) => void): void;
  /** The settings window wants to play a sound. */
  onSound(listener: (sound: Sound) => void): void;
  onDeadline(listener: (endsAt: number | null) => void): void;
  /** The countdown is over. */
  onAlarm(listener: () => void): void;
  /** The overlay is hidden or shown again. */
  onShown(listener: (shown: boolean) => void): void;
  onUsage(listener: (usage: Usage) => void): void;
  /** Where the mouse is on the page, from a system that does not tell pages that let clicks through. */
  onMouse(listener: (x: number, y: number) => void): void;
  /** The PNGs with characters, again after `spriteRevision` has changed. */
  sprites(): Promise<SpriteSources>;
  /** Asks for the last seconds as a GIF. Answer with `saveReplay`. */
  onCaptureReplay(listener: () => void): void;
  saveReplay(gif: Uint8Array | null): void;
  /** For the statistics and quests. */
  recordHit(hit: Hit): void;
  /** Whether the coffee has ended a strike. */
  recordCoffee(endedStrike: boolean): void;
  recordStroke(): void;
  /** Brings the app a session runs in to the front. */
  openSession(agent: Worker, session: string): void;
  markSession(agent: Worker, session: string, mark: Mark | null): void;
  setInteractive(interactive: boolean): void;
  dragStart(): void;
  dragMove(): void;
  dragEnd(): void;
  toggleMute(): void;
  openSettings(): void;
  hide(): void;
}

// -- Journal --------------------------------------------------------------------

/** Times are in seconds. */
export interface DayTimes {
  worked: number;
  waited: number;
  /** Finished turns. */
  done: number;
}
export interface ToolTime {
  tool: string;
  uses: number;
  time: number;
}
export interface JournalDay {
  /** Midnight, in milliseconds. */
  start: number;
  projects: (DayTimes & { project: string })[];
  tools: ToolTime[];
}
/** A stretch of a day, in milliseconds. */
export interface Span {
  project: string;
  doing: 'worked' | 'waited';
  from: number;
  to: number;
}
export interface AnswerTimes {
  count: number;
  median: number | null;
}
export interface JournalView {
  /** The oldest first. The last one is today. */
  days: JournalDay[];
  today: Span[];
  /** The last seven days, and the seven before them. */
  answers: [AnswerTimes, AnswerTimes];
  /** What was done on the last working day, as text. */
  note: string | null;
}
export interface JournalPayload extends JournalView {
  language: Language;
  enabled: boolean;
  projects: ProjectRules;
  /** The agents that have finished a turn for you. */
  agents: Agent[];
  style: DevStyle;
}

/** What the preload exposes as `window.journal`. Pictures are PNG files. */
export interface JournalApi {
  load(): Promise<JournalPayload>;
  onUpdate(listener: (payload: JournalPayload) => void): void;
  copyNote(): void;
  exportCsv(): void;
  saveCard(png: Uint8Array): void;
  copyCard(png: Uint8Array): void;
}

export const IPC = {
  init: 'whipper:init',
  event: 'whipper:event',
  settings: 'whipper:settings',
  reminder: 'whipper:reminder',
  achievement: 'whipper:achievement',
  banner: 'whipper:banner',
  mark: 'whipper:mark',
  sound: 'whipper:sound',
  recordHit: 'whipper:record-hit',
  recordCoffee: 'whipper:record-coffee',
  recordStroke: 'whipper:record-stroke',
  openSession: 'whipper:open-session',
  markSession: 'whipper:mark-session',
  setInteractive: 'whipper:set-interactive',
  dragStart: 'whipper:drag-start',
  dragMove: 'whipper:drag-move',
  dragEnd: 'whipper:drag-end',
  toggleMute: 'whipper:toggle-mute',
  openSettings: 'whipper:open-settings',
  hide: 'whipper:hide',
  settingsLoad: 'settings:load',
  settingsPayload: 'settings:payload',
  settingsChange: 'settings:change',
  settingsAct: 'settings:act',
  settingsConnect: 'settings:connect',
  settingsTest: 'settings:test',
  settingsShow: 'settings:show',
  settingsHearSound: 'settings:hear-sound',
  settingsTryCommand: 'settings:try-command',
  settingsCountDown: 'settings:count-down',
  settingsMoveTo: 'settings:move-to',
  settingsAddPack: 'settings:add-pack',
  settingsRemovePack: 'settings:remove-pack',
  journalLoad: 'journal:load',
  journalPayload: 'journal:payload',
  journalShow: 'journal:show',
  journalCopyNote: 'journal:copy-note',
  journalExport: 'journal:export',
  journalSaveCard: 'journal:save-card',
  journalCopyCard: 'journal:copy-card',
  sprites: 'whipper:sprites',
  deadline: 'whipper:deadline',
  alarm: 'whipper:alarm',
  shown: 'whipper:shown',
  mouse: 'whipper:mouse',
  usage: 'whipper:usage',
  captureReplay: 'whipper:capture-replay',
  saveReplay: 'whipper:save-replay',
} as const;
