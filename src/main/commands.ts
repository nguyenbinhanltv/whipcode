import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import type { News, NewsCommands, OverlayEvent } from '../shared/types';

/** A command that hangs may not stay around forever, and neither may a crowd of them. */
const LIMIT_MS = 60_000;
const MAX_RUNNING = 5;

/**
 * Names of folders and labels come from other programs. A shell on Windows puts variables into the
 * line before it reads it, so nothing that means something to a shell may be in them.
 */
const harmless = (text: string): string => text.replace(/["'`$&|<>^%\\;(){}*\r\n]/g, ' ').trim();

export interface Details {
  /** Who it is about, such as `Claude Code`. */
  who: string;
  event: Pick<OverlayEvent, 'project' | 'machine' | 'label'>;
  /** How many seconds the turn took. */
  took: number | null;
}

/** What your command can read about the news. */
export function environment(news: News, { who, event, took }: Details): Record<string, string> {
  return {
    WHIPPER_NEWS: news,
    WHIPPER_WHO: harmless(who),
    WHIPPER_PROJECT: harmless(event.project ?? ''),
    WHIPPER_MACHINE: harmless(event.machine ?? ''),
    WHIPPER_TEXT: harmless(event.label ?? ''),
    WHIPPER_SECONDS: took === null ? '' : String(Math.round(took)),
  };
}

/** Runs the commands you wrote for the news, and nothing else. */
export class CommandRunner {
  private running = 0;

  constructor(
    private readonly commands: () => NewsCommands,
    private readonly limit = LIMIT_MS,
  ) {}

  /** Returns the exit code, or null when there was nothing to run or it did not end by itself. */
  run(news: News, details: Details): Promise<number | null> {
    const command = this.commands()[news];
    if (command === '') return Promise.resolve(null);
    if (this.running >= MAX_RUNNING) {
      console.warn(`[commands] skipped one for "${news}": ${MAX_RUNNING} are still running`);
      return Promise.resolve(null);
    }
    this.running += 1;
    return new Promise((resolve) => {
      const child = spawn(command, {
        shell: true,
        cwd: homedir(),
        env: { ...process.env, ...environment(news, details) },
        stdio: 'ignore',
        timeout: this.limit,
        windowsHide: true,
      });
      let over = false;
      const end = (code: number | null): void => {
        if (over) return;
        over = true;
        this.running -= 1;
        if (code !== 0) console.warn(`[commands] the one for "${news}" ended with ${code}`);
        resolve(code);
      };
      child.once('error', () => end(null));
      child.once('close', end);
    });
  }
}
