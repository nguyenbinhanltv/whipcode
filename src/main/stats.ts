import { readFileSync } from 'node:fs';
import { AGENTS, type Agent } from '../shared/types';
import { writeJson } from './json-file';

interface Totals {
  whips: number;
  bestCombo: number;
  coffees: number;
  strikesEnded: number;
  finished: Record<Agent, number>;
}

const total = ({ finished }: Totals): number => AGENTS.reduce((sum, agent) => sum + finished[agent], 0);

/** Titles are shown on screen in the pixel font, so plain ASCII only. */
export const ACHIEVEMENTS: readonly { title: string; how: string; reached(t: Totals): boolean }[] = [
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
      AGENTS.map((agent) => [agent, count(finished[agent])]),
    ) as Totals['finished'],
  };
}

/** Counts for fun. They stay in one file on this computer. */
export class Stats {
  readonly totals: Totals;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly path: string,
    private readonly onUnlock: (title: string) => void,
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

  finish(agent: Agent): void {
    this.change((t) => {
      t.finished[agent] += 1;
    });
  }

  /** Lines for the tray menu. */
  summary(): string[] {
    const { whips, bestCombo, coffees, finished } = this.totals;
    return [
      `Whips: ${whips}`,
      `Best combo: ${bestCombo}`,
      `Coffees: ${coffees}`,
      ...AGENTS.filter((agent) => finished[agent] > 0).map(
        (agent) => `Finished by ${agent}: ${finished[agent]}`,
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
