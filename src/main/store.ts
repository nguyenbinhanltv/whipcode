import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_PORT = 4789;

export interface StoreData {
  port: number;
  muted: boolean;
  alwaysOnTop: boolean;
  /** Top-left corner of the overlay, or null while it is anchored to the default corner. */
  position: { x: number; y: number } | null;
}

const DEFAULTS: StoreData = {
  port: DEFAULT_PORT,
  muted: false,
  alwaysOnTop: true,
  position: null,
};

export function isValidPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;
}

/** Keeps every well-formed field and falls back to the default for the rest. */
function parse(raw: unknown): StoreData {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULTS };
  const data = raw as Record<string, unknown>;
  const position = data['position'] as { x?: unknown; y?: unknown } | null | undefined;
  return {
    port: isValidPort(data['port']) ? data['port'] : DEFAULTS.port,
    muted: typeof data['muted'] === 'boolean' ? data['muted'] : DEFAULTS.muted,
    alwaysOnTop:
      typeof data['alwaysOnTop'] === 'boolean' ? data['alwaysOnTop'] : DEFAULTS.alwaysOnTop,
    position:
      position && Number.isFinite(position.x) && Number.isFinite(position.y)
        ? { x: Math.round(position.x as number), y: Math.round(position.y as number) }
        : null,
  };
}

/** Small JSON settings file. Writes are atomic so a crash cannot leave half a file. */
export class Store {
  private data: StoreData;

  constructor(readonly path: string) {
    try {
      this.data = parse(JSON.parse(readFileSync(path, 'utf8')));
    } catch (error) {
      this.data = { ...DEFAULTS };
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // First run: write the defaults out so there is a file to edit.
        this.write();
      } else {
        console.warn(`[store] ignoring unreadable config at ${path}:`, error);
      }
    }
  }

  get<K extends keyof StoreData>(key: K): StoreData[K] {
    return this.data[key];
  }

  set<K extends keyof StoreData>(key: K, value: StoreData[K]): void {
    this.data = { ...this.data, [key]: value };
    this.write();
  }

  private write(): void {
    const tmp = `${this.path}.tmp`;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(tmp, `${JSON.stringify(this.data, null, 2)}\n`);
      renameSync(tmp, this.path);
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
