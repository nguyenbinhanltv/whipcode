import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Writes through a temporary file, so a crash cannot leave half a file. */
export function writeJson(path: string, data: unknown, mode?: number, indent: string | number = 2): void {
  const tmp = `${path}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(tmp, `${JSON.stringify(data, null, indent)}\n`, mode === undefined ? {} : { mode });
  renameSync(tmp, path);
}
