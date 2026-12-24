/** The contract shared by the main process, the preload bridge and the renderer. */

export const WHIPPER_STATES = ['idle', 'working', 'done', 'error', 'whip'] as const;
export type WhipperState = (typeof WHIPPER_STATES)[number];

export interface OverlayEvent {
  state: WhipperState;
  label?: string;
}

/** Longest label the speech bubble can show without leaving the scene. */
export const MAX_LABEL_LENGTH = 20;

/** Logical scene size in art pixels, and how many CSS pixels each one covers. */
export const SCENE_WIDTH = 160;
export const SCENE_HEIGHT = 100;
export const SCENE_SCALE = 2;

/** Optional external sprite sheets as data URLs; null means "use the built-in art". */
export interface SpriteSources {
  dev: string | null;
  claude: string | null;
}

export interface InitPayload {
  muted: boolean;
  sprites: SpriteSources;
  /** The most recent hook state, so a reloaded renderer resumes where it was. */
  lastEvent: OverlayEvent | null;
}

/** What the preload exposes as `window.whipper`. */
export interface WhipperApi {
  init(): Promise<InitPayload>;
  onEvent(listener: (event: OverlayEvent) => void): void;
  onMuted(listener: (muted: boolean) => void): void;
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
  muted: 'whipper:muted',
  setInteractive: 'whipper:set-interactive',
  dragStart: 'whipper:drag-start',
  dragMove: 'whipper:drag-move',
  dragEnd: 'whipper:drag-end',
  toggleMute: 'whipper:toggle-mute',
  hide: 'whipper:hide',
} as const;
