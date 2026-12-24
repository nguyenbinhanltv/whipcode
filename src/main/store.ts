import { readFileSync } from 'node:fs';
import {
  BACKDROPS,
  CHARACTERS,
  CLOTHES,
  HAIRS,
  HAIR_COLORS,
  LINES,
  MAX_DESKS,
  MAX_LABEL_LENGTH,
  MAX_COMMAND,
  MAX_LINES,
  NEWS,
  SCENE_SCALES,
  SOUNDS,
  VOLUMES,
  WEAPONS,
  type Hotkey,
  type Preferences,
  type Size,
} from '../shared/types';
import { drawable } from '../shared/letters';
import { parseRules } from '../shared/projects';
import { LANGUAGES } from '../shared/strings';
import { writeJson } from './json-file';
import { packName } from './packs';
import { parseQuietHours } from './quiet-hours';

export const DEFAULT_PORT = 4789;
export const DEFAULT_HOTKEY = 'CommandOrControl+Shift+W';
export const OPACITIES = [100, 75, 50] as const;
/** Minutes. */
export const SILENCES = [0, 5, 10, 20] as const;
export const SIZES = Object.keys(SCENE_SCALES) as Size[];

type Flag = {
  [K in keyof StoreData]: StoreData[K] extends boolean ? K : never;
}[keyof StoreData];

export interface StoreData extends Preferences {
  port: number;
  /** Top-left corner of the overlay, or null while it sits at the bottom of the main display. */
  position: { x: number; y: number } | null;
  /** When GitHub was last asked for a new version, in milliseconds. */
  updateChecked: number;
}

const DEFAULTS: StoreData = {
  port: DEFAULT_PORT,
  language: null,
  muted: false,
  volume: 'medium',
  sounds: { question: 'doorbell', done: 'chime', error: 'low' },
  voice: true,
  typing: false,
  music: false,
  weapon: 'whip',
  backdrop: 'none',
  officeCat: true,
  revenge: true,
  birthday: '',
  surprises: true,
  lines: { shout: [], answer: [], done: [] },
  commands: { question: '', done: '', error: '' },
  quests: true,
  hotkey: DEFAULT_HOTKEY,
  jumpHotkey: '',
  quietHours: null,
  size: 'medium',
  opacity: 100,
  hideFromCapture: false,
  hideOverFullScreen: false,
  alwaysOnTop: true,
  reduceMotion: false,
  remindQuestions: true,
  silenceAfter: 5,
  notifyAfter: 5,
  welcomeBack: true,
  desks: MAX_DESKS,
  swapped: false,
  close: false,
  bigText: false,
  stateSigns: false,
  projects: {},
  journal: true,
  character: 'dev',
  hair: 'messy',
  hairColor: 'brown',
  clothes: 'blue',
  pack: '',
  usage: false,
  checkUpdates: false,
  position: null,
  updateChecked: 0,
};

export function isValidPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;
}

const oneOf = <T>(options: readonly T[], value: unknown, fallback: T): T =>
  options.find((option) => option === value) ?? fallback;

const within = (value: unknown, least: number, most: number, fallback: number): number =>
  typeof value === 'number' && value >= least && value <= most ? Math.round(value) : fallback;

function parseSounds(raw: unknown): StoreData['sounds'] {
  const chosen = (raw ?? {}) as Record<string, unknown>;
  const sounds = NEWS.map((news) => [news, oneOf(SOUNDS, chosen[news], DEFAULTS.sounds[news])]);
  return Object.fromEntries(sounds) as StoreData['sounds'];
}

/** Whatever the pixel font can draw, on lines that fit into a speech bubble. */
function parseLines(raw: unknown): StoreData['lines'] {
  const written = (raw ?? {}) as Record<string, unknown>;
  const lines = LINES.map((kind) => {
    const list = Array.isArray(written[kind]) ? (written[kind] as unknown[]) : [];
    const texts = list.filter((line) => typeof line === 'string');
    return [kind, texts.map((line) => drawable(line, MAX_LABEL_LENGTH)).filter(Boolean).slice(0, MAX_LINES)];
  });
  return Object.fromEntries(lines) as StoreData['lines'];
}

/** One line each. */
function parseCommands(raw: unknown): StoreData['commands'] {
  const written = (raw ?? {}) as Record<string, unknown>;
  const commands = NEWS.map((news) => {
    const command = written[news];
    const line = typeof command === 'string' ? command.replace(/[\r\n]+/g, ' ').trim() : '';
    return [news, line.length > MAX_COMMAND ? '' : line];
  });
  return Object.fromEntries(commands) as StoreData['commands'];
}

/** `MM-DD`, or empty for anything that is no day of the year. */
function parseBirthday(raw: unknown): string {
  const [, month, day] = /^(\d\d)-(\d\d)$/.exec(String(raw)) ?? [];
  // A leap year, so that the 29th of February counts.
  const date = new Date(2024, Number(month) - 1, Number(day));
  return date.getMonth() === Number(month) - 1 && date.getDate() === Number(day) ? String(raw) : '';
}

/** Keeps every well-formed field and falls back to the default for the rest. */
function parse(raw: unknown): StoreData {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULTS };
  const data = raw as Record<string, unknown>;
  const position = data['position'] as { x?: unknown; y?: unknown } | null | undefined;
  const flag = (key: Flag): boolean => {
    const value = data[key];
    return typeof value === 'boolean' ? value : DEFAULTS[key];
  };
  const keys = (key: Hotkey): string => {
    const value = data[key];
    return typeof value === 'string' ? value.slice(0, 60) : DEFAULTS[key];
  };
  return {
    port: isValidPort(data['port']) ? data['port'] : DEFAULTS.port,
    language: oneOf<StoreData['language']>(LANGUAGES, data['language'], null),
    muted: flag('muted'),
    volume: oneOf(VOLUMES, data['volume'], DEFAULTS.volume),
    sounds: parseSounds(data['sounds']),
    voice: flag('voice'),
    typing: flag('typing'),
    music: flag('music'),
    weapon: oneOf(WEAPONS, data['weapon'], DEFAULTS.weapon),
    backdrop: oneOf(BACKDROPS, data['backdrop'], DEFAULTS.backdrop),
    officeCat: flag('officeCat'),
    revenge: flag('revenge'),
    birthday: parseBirthday(data['birthday']),
    surprises: flag('surprises'),
    lines: parseLines(data['lines']),
    commands: parseCommands(data['commands']),
    quests: flag('quests'),
    hotkey: keys('hotkey'),
    jumpHotkey: keys('jumpHotkey'),
    quietHours: parseQuietHours(data['quietHours']),
    size: oneOf(SIZES, data['size'], DEFAULTS.size),
    opacity: within(data['opacity'], 20, 100, DEFAULTS.opacity),
    hideFromCapture: flag('hideFromCapture'),
    hideOverFullScreen: flag('hideOverFullScreen'),
    alwaysOnTop: flag('alwaysOnTop'),
    reduceMotion: flag('reduceMotion'),
    remindQuestions: flag('remindQuestions'),
    silenceAfter: within(data['silenceAfter'], 0, 120, DEFAULTS.silenceAfter),
    notifyAfter: within(data['notifyAfter'], 0, 240, DEFAULTS.notifyAfter),
    welcomeBack: flag('welcomeBack'),
    projects: parseRules(data['projects']),
    desks: within(data['desks'], 1, MAX_DESKS, DEFAULTS.desks),
    swapped: flag('swapped'),
    close: flag('close'),
    bigText: flag('bigText'),
    stateSigns: flag('stateSigns'),
    journal: flag('journal'),
    character: oneOf(CHARACTERS, data['character'], DEFAULTS.character),
    hair: oneOf(HAIRS, data['hair'], DEFAULTS.hair),
    hairColor: oneOf(HAIR_COLORS, data['hairColor'], DEFAULTS.hairColor),
    clothes: oneOf(CLOTHES, data['clothes'], DEFAULTS.clothes),
    pack: typeof data['pack'] === 'string' ? packName(data['pack']) : DEFAULTS.pack,
    usage: flag('usage'),
    checkUpdates: flag('checkUpdates'),
    updateChecked: within(data['updateChecked'], 0, Number.MAX_SAFE_INTEGER, 0),
    position:
      position && Number.isFinite(position.x) && Number.isFinite(position.y)
        ? { x: Math.round(position.x as number), y: Math.round(position.y as number) }
        : null,
  };
}

/** Small JSON settings file. */
export class Store {
  private data: StoreData;
  /** There was no file yet, so this is the first start. */
  readonly fresh: boolean = false;

  constructor(readonly path: string) {
    try {
      this.data = parse(JSON.parse(readFileSync(path, 'utf8')));
    } catch (error) {
      this.data = { ...DEFAULTS };
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // Write the defaults out so there is a file to edit.
        this.fresh = true;
        this.write();
      } else {
        console.warn(`[store] ignoring unreadable config at ${path}:`, error);
      }
    }
  }

  get all(): StoreData {
    return this.data;
  }

  get<K extends keyof StoreData>(key: K): StoreData[K] {
    return this.data[key];
  }

  set<K extends keyof StoreData>(key: K, value: StoreData[K]): void {
    this.update({ [key]: value });
  }

  update(change: Partial<StoreData>): void {
    this.data = { ...this.data, ...change };
    this.write();
  }

  /** Keeps what makes sense of changes that come from outside. */
  accept(changes: unknown): Partial<StoreData> {
    if (typeof changes !== 'object' || changes === null) return {};
    const parsed = parse({ ...this.data, ...changes });
    const { port: _port, position: _position, updateChecked: _checked, ...rest } = parsed;
    return Object.fromEntries(Object.entries(rest).filter(([key]) => key in changes));
  }

  private write(): void {
    try {
      writeJson(this.path, this.data);
    } catch (error) {
      console.warn('[store] could not save config:', error);
    }
  }
}

/** CLAUDE_WHIPPER_PORT wins over the config file. */
export function resolvePort(store: Store, env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['CLAUDE_WHIPPER_PORT'];
  if (raw === undefined || raw === '') return store.get('port');
  const port = Number(raw);
  if (isValidPort(port)) return port;
  console.warn(`[store] ignoring invalid CLAUDE_WHIPPER_PORT=${raw}`);
  return store.get('port');
}
