import { readFileSync } from 'node:fs';
import { AGENTS, WORKERS, type Worker } from '../shared/types';
import { say, type Language, type Text } from '../shared/strings';
import { writeJson } from './json-file';

interface Totals {
  whips: number;
  bestCombo: number;
  coffees: number;
  strikesEnded: number;
  finished: Record<Worker, number>;
}

const total = ({ finished }: Totals): number => WORKERS.reduce((sum, agent) => sum + finished[agent], 0);

export const ACHIEVEMENTS: readonly { title: Text; how: Text; reached(t: Totals): boolean }[] = [
  { title: 'First Crack', how: 'Whip once', reached: (t) => t.whips >= 1 },
  { title: 'Overclocker', how: '5 in a row', reached: (t) => t.bestCombo >= 5 },
  { title: 'Unstoppable', how: '25 in a row', reached: (t) => t.bestCombo >= 25 },
  { title: 'Deadline Day', how: '100 whips', reached: (t) => t.whips >= 100 },
  { title: 'Whip Master', how: '1000 whips', reached: (t) => t.whips >= 1000 },
  { title: 'Shipped It', how: '10 finished turns', reached: (t) => total(t) >= 10 },
  { title: 'Factory Line', how: '100 finished turns', reached: (t) => total(t) >= 100 },
  {
    title: 'Team Player',
    how: 'A finished turn from two agents',
    reached: (t) => AGENTS.filter((agent) => t.finished[agent] > 0).length >= 2,
  },
  { title: 'Good Boss', how: 'End a strike with coffee', reached: (t) => t.strikesEnded >= 1 },
];

const SAVE_AFTER_MS = 2000;

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;

function parse(raw: unknown): Totals {
  const data = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const finished = (data['finished'] ?? {}) as Record<string, unknown>;
  return {
    whips: count(data['whips']),
    bestCombo: count(data['bestCombo']),
    coffees: count(data['coffees']),
    strikesEnded: count(data['strikesEnded']),
    finished: Object.fromEntries(
      WORKERS.map((agent) => [agent, count(finished[agent])]),
    ) as Totals['finished'],
  };
}

/** Counts for fun. They stay in one file on this computer. */
export class Stats {
  readonly totals: Totals;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly path: string,
    private readonly onUnlock: (title: Text) => void,
  ) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      // No file yet, or a broken one: start from zero.
    }
    this.totals = parse(raw);
  }

  hit(combo: number): void {
    this.change((t) => {
      t.whips += 1;
      t.bestCombo = Math.max(t.bestCombo, count(combo));
    });
  }

  coffee(endedStrike: boolean): void {
    this.change((t) => {
      t.coffees += 1;
      if (endedStrike) t.strikesEnded += 1;
    });
  }

  finish(agent: Worker): void {
    this.change((t) => {
      t.finished[agent] += 1;
    });
  }

  /** Lines for the tray menu. */
  summary(language: Language): string[] {
    const { whips, bestCombo, coffees, finished } = this.totals;
    return [
      say(language, 'Whips: {0}', whips),
      say(language, 'Best combo: {0}', bestCombo),
      say(language, 'Coffees: {0}', coffees),
      ...WORKERS.filter((agent) => finished[agent] > 0).map((agent) =>
        say(language, 'Finished by {0}: {1}', agent, finished[agent]),
      ),
    ];
  }

  flush(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      writeJson(this.path, this.totals);
    } catch (error) {
      console.warn('[stats] could not save:', error);
    }
  }

  private change(apply: (totals: Totals) => void): void {
    const before = ACHIEVEMENTS.map((a) => a.reached(this.totals));
    apply(this.totals);
    ACHIEVEMENTS.forEach((a, i) => {
      if (!before[i] && a.reached(this.totals)) this.onUnlock(a.title);
    });
    this.saveTimer ??= setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }
}
