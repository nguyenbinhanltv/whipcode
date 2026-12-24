/** The contract shared by the main process, the preload bridge and the renderer. */

export const WHIPPER_STATES = ['idle', 'working', 'done', 'error', 'whip'] as const;
export type WhipperState = (typeof WHIPPER_STATES)[number];

/** The coding agents the bot can act out. Also the `<tool>` in `POST /hook/<tool>`. */
export const AGENTS = ['claude', 'codex', 'grok', 'antigravity'] as const;
export type Agent = (typeof AGENTS)[number];

export interface OverlayEvent {
  agent: Agent;
  /** Tells apart several sessions (and subagents) of one agent. Empty when unknown. */
  session: string;
  state: WhipperState;
  label?: string;
}

/** Longest label the speech bubble can show without leaving the scene. */
export const MAX_LABEL_LENGTH = 20;

export const VOLUMES = ['low', 'medium', 'high'] as const;
export type Volume = (typeof VOLUMES)[number];

export interface SoundSettings {
  /** Silences everything below as well. */
  muted: boolean;
  volume: Volume;
  /** The beeps the characters talk in. */
  voice: boolean;
  /** A tick for every key the bot hits. */
  typing: boolean;
}

/**
 * Logical scene size in art pixels, and how many CSS pixels each one covers. The scene is as
 * wide as the screen; this is the least it needs to fit both characters.
 */
export const MIN_SCENE_WIDTH = 160;
export const SCENE_HEIGHT = 100;
export const SCENE_SCALE = 2;

/** Optional external sprite sheets as data URLs; null means "use the built-in art". */
export type SpriteSources = Record<'dev' | Agent, string | null>;

export interface InitPayload {
  sound: SoundSettings;
  sprites: SpriteSources;
  /** What each session is busy with or waiting for, oldest first, to resume after a reload. */
  lastEvents: OverlayEvent[];
}

/** What the preload exposes as `window.whipper`. */
export interface WhipperApi {
  init(): Promise<InitPayload>;
  onEvent(listener: (event: OverlayEvent) => void): void;
  onSound(listener: (sound: SoundSettings) => void): void;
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
  sound: 'whipper:sound',
  setInteractive: 'whipper:set-interactive',
  dragStart: 'whipper:drag-start',
  dragMove: 'whipper:drag-move',
  dragEnd: 'whipper:drag-end',
  toggleMute: 'whipper:toggle-mute',
  hide: 'whipper:hide',
} as const;
