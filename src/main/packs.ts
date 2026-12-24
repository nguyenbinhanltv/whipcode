import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHEET_SIZES, WORKERS, type PackFile, type PackProblem } from '../shared/types';

/** What a character PNG may be called. `bot` stands in for every agent without a PNG. */
const CHARACTERS = ['dev', 'bot', ...WORKERS];
const SHEETS = new Map(
  CHARACTERS.map((name) => [`${name}-sheet.png`, SHEET_SIZES[name === 'dev' ? 'dev' : 'bot']]),
);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_BYTES = 4 * 1024 * 1024;

/** Whether these bytes start like a PNG of the given size. */
function isPng(data: Buffer, [width, height]: readonly [number, number]): boolean {
  if (data.length < 24 || data.length > MAX_BYTES || !data.subarray(0, 8).equals(PNG)) return false;
  return data.readUInt32BE(16) === width && data.readUInt32BE(20) === height;
}

/** A folder name that is safe on every system, or '' when nothing is left. */
export const packName = (name: string): string =>
  name
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .slice(0, 40)
    .trim();

/** Characters the user added, each pack in a folder of its own. */
export class Packs {
  constructor(private readonly folder: string) {}

  list(): string[] {
    if (!existsSync(this.folder)) return [];
    return readdirSync(this.folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && packName(entry.name) === entry.name)
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  }

  path(pack: string): string {
    return join(this.folder, pack);
  }

  /** The PNG of one character, or null when the pack has none. */
  read(pack: string, character: string): Buffer | null {
    if (pack === '' || packName(pack) !== pack) return null;
    const names = character === 'dev' ? ['dev'] : [character, 'bot'];
    const file = names
      .map((name) => join(this.path(pack), `${name}-sheet.png`))
      .find((path) => existsSync(path));
    return file === undefined ? null : readFileSync(file);
  }

  /** Copies the PNGs into a pack. Checks all of them first, so that a pack is never half added. */
  add(wanted: string, files: readonly PackFile[]): { pack: string } | { problem: PackProblem } {
    const pack = packName(wanted);
    const sheets = files.flatMap(({ name, data }) => {
      const file = name.toLowerCase();
      const size = SHEETS.get(file);
      return size ? [{ file, size, data: Buffer.from(data) }] : [];
    });
    if (pack === '' || sheets.length === 0) return { problem: 'nothing' };
    if (!sheets.every(({ data, size }) => isPng(data, size))) return { problem: 'size' };
    try {
      mkdirSync(this.path(pack), { recursive: true });
      for (const { file, data } of sheets) writeFileSync(join(this.path(pack), file), data);
    } catch (error) {
      console.warn('[packs]', error);
      return { problem: 'failed' };
    }
    return { pack };
  }
}
