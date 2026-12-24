import type { Language, Text } from './strings';

/** The contract shared by the main process, the preload bridge and the renderer. */

export const WHIPPER_STATES = ['idle', 'working', 'done', 'error', 'whip'] as const;
export type WhipperState = (typeof WHIPPER_STATES)[number];

/** The coding agents the bot can act out. Also the `<tool>` in `POST /hook/<tool>`. */
export const AGENTS = ['claude', 'codex', 'grok', 'antigravity'] as const;
export type Agent = (typeof AGENTS)[number];

/** Whoever can sit at a desk: a coding agent, or any other program that reports in. */
export const WORKERS = [...AGENTS, 'other'] as const;
export type Worker = (typeof WORKERS)[number];

/** Longest name of another program. More does not fit on the name plate. */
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
  /** What the bot should hold while it works. */
  activity?: Activity;
  /** You just sent a prompt, so the clock starts again. */
  newTurn?: boolean;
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

/** Out of usage, no access to the account, or trouble on the other end. */
export type Problem = 'limit' | 'account' | 'server';

/** Work that looks like something other than typing. */
export const ACTIVITIES = ['read', 'web'] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Longest label the speech bubble can show without leaving the scene. */
export const MAX_LABEL_LENGTH = 20;

export const VOLUMES = ['low', 'medium', 'high'] as const;
export type Volume = (typeof VOLUMES)[number];

export const WEAPONS = ['whip', 'feather', 'keyboard', 'fish'] as const;
export type Weapon = (typeof WEAPONS)[number];

/** Everything the renderer needs to know about the user's choices. */
export interface OverlaySettings {
  /** Silences everything below as well. */
  muted: boolean;
  /** It is a quiet hour, which silences the overlay just like `muted`. */
  quiet: boolean;
  volume: Volume;
  /** The beeps the characters talk in. */
  voice: boolean;
  /** A tick for every key the bot hits. */
  typing: boolean;
  weapon: Weapon;
  /** No flashes and no shaking, also when the system does not ask for it. */
  reduceMotion: boolean;
  /** Minutes without news before a busy session counts as silent, or 0 for never. */
  silenceAfter: number;
  /** How many sessions may have a desk at the same time. */
  desks: number;
  language: Language;
}

export const MAX_DESKS = 3;

export interface QuietHours {
  /** `HH:MM`, local time. `to` may be earlier than `from`, which means the next morning. */
  from: string;
  to: string;
}

/** Everything the user can choose. */
export interface Preferences extends Omit<OverlaySettings, 'quiet' | 'language'> {
  /** Null follows the system. */
  language: Language | null;
  /** An Electron accelerator, or empty for none. */
  hotkey: string;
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
  /** Note down how long agents worked and waited, per project. */
  journal: boolean;
}

/**
 * `missing`: the agent is not on this computer. `outdated`: our hooks are there, but from another
 * version or for another port. `broken`: the file is not valid JSON, so we keep our hands off it.
 */
export type HookStatus = 'missing' | 'off' | 'on' | 'outdated' | 'broken';

/** What the settings window shows. */
export interface SettingsPayload {
  values: Preferences;
  language: Language;
  platform: string;
  version: string;
  hotkeyActive: boolean;
  /** Null when the system cannot open this copy at login. */
  openAtLogin: boolean | null;
  hooks: Record<Agent, { name: string; status: HookStatus }>;
}

export const SETTINGS_ACTIONS = ['toggleOpenAtLogin', 'openFile', 'whip'] as const;
export type SettingsAction = (typeof SETTINGS_ACTIONS)[number];

/** What the preload of the settings window exposes as `window.settings`. */
export interface SettingsApi {
  load(): Promise<SettingsPayload>;
  onUpdate(listener: (payload: SettingsPayload) => void): void;
  change(changes: Partial<Preferences>): void;
  act(action: SettingsAction): void;
  connect(agent: Agent): void;
}

/**
 * Logical scene size in art pixels, and how many CSS pixels each one covers at each
 * size. The scene is as wide as the screen; this is the least it needs to fit both characters.
 */
export const MIN_SCENE_WIDTH = 160;
export const SCENE_HEIGHT = 100;
export const SCENE_SCALES = { small: 1.5, medium: 2, large: 3 } as const;
export type Size = keyof typeof SCENE_SCALES;

/** Optional external sprite sheets as data URLs; null means "use the built-in art". */
export type SpriteSources = Record<'dev' | Worker, string | null>;

export interface InitPayload {
  settings: OverlaySettings;
  sprites: SpriteSources;
  /** What each session is busy with or waiting for, oldest first, to resume after a reload. */
  lastEvents: OverlayEvent[];
}

/** What the preload exposes as `window.whipper`. */
export interface WhipperApi {
  init(): Promise<InitPayload>;
  onEvent(listener: (event: OverlayEvent) => void): void;
  onSettings(listener: (settings: OverlaySettings) => void): void;
  /** A question has been waiting, or a busy session has been silent, for a while. */
  onReminder(listener: (event: OverlayEvent) => void): void;
  onAchievement(listener: (title: Text) => void): void;
  /** For the statistics: a hit with its combo count, or a coffee that ended a strike or not. */
  recordHit(combo: number): void;
  recordCoffee(endedStrike: boolean): void;
  /** Brings the app a session runs in to the front. */
  openSession(agent: Worker, session: string): void;
  markSession(agent: Worker, session: string, mark: Mark | null): void;
  setInteractive(interactive: boolean): void;
  dragStart(): void;
  dragMove(): void;
  dragEnd(): void;
  toggleMute(): void;
  hide(): void;
}

export const IPC = {
  init: 'whipper:init',
  event: 'whipper:event',
  settings: 'whipper:settings',
  reminder: 'whipper:reminder',
  achievement: 'whipper:achievement',
  recordHit: 'whipper:record-hit',
  recordCoffee: 'whipper:record-coffee',
  openSession: 'whipper:open-session',
  markSession: 'whipper:mark-session',
  setInteractive: 'whipper:set-interactive',
  dragStart: 'whipper:drag-start',
  dragMove: 'whipper:drag-move',
  dragEnd: 'whipper:drag-end',
  toggleMute: 'whipper:toggle-mute',
  hide: 'whipper:hide',
  settingsLoad: 'settings:load',
  settingsPayload: 'settings:payload',
  settingsChange: 'settings:change',
  settingsAct: 'settings:act',
  settingsConnect: 'settings:connect',
} as const;
