import { createHash } from 'node:crypto';
import { RecentMap } from './recent';

/** The same report comes twice within this time, if it does. */
const TOGETHER_MS = 10_000;

/**
 * Claude Code runs the hooks in your settings and those of our plugin side by side. Whoever has
 * both would see every turn finish twice, so the second copy of a report is dropped.
 */
export class Echoes {
  private readonly heard = new RecentMap<{ way: string; at: number }>();

  constructor(private readonly now = (): number => Date.now()) {}

  /** Whether the same report has just come another way. */
  repeats(way: string, report: string): boolean {
    const key = createHash('sha1').update(report).digest('base64');
    const first = this.heard.get(key);
    const at = this.now();
    if (first && first.way !== way && at - first.at < TOGETHER_MS) {
      this.heard.delete(key);
      return true;
    }
    this.heard.set(key, { way, at });
    return false;
  }
}
