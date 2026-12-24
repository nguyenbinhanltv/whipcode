import { readFileSync } from 'node:fs';
import { AGENTS, WORKERS, type Worker } from '../shared/types';
import { MAX_LEVEL, levelFor } from '../shared/levels';
import { say, type Language, type Text } from '../shared/strings';
import { writeJson } from './json-file';

interface Totals {
  whips: number;
  bestCombo: number;
  coffees: number;
  strikesEnded: number;
  strokes: number;
  /** The most whips to the beat in a row. */
  bestGroove: number;
  /** Days on which every quest was done. */
  questDays: number;
  finished: Record<Worker, number>;
  /** Finished turns by project. */
  projects: Map<string, number>;
}

const bestLevel = ({ projects }: Totals): number => levelFor(Math.max(0, ...projects.values()));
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
  { title: 'Cat Person', how: 'Stroke the cat 25 times', reached: (t) => t.strokes >= 25 },
  { title: 'In the Groove', how: '8 whips in a row to the beat', reached: (t) => t.bestGroove >= 8 },
  { title: 'Good Day', how: 'All quests of a day', reached: (t) => t.questDays >= 1 },
  { title: 'Good Month', how: 'All quests on 20 days', reached: (t) => t.questDays >= 20 },
  { title: 'Senior Bot', how: 'Level 5 in a project', reached: (t) => bestLevel(t) >= 5 },
  { title: 'Legend', how: 'The highest level in a project', reached: (t) => bestLevel(t) >= MAX_LEVEL },
];

const SAVE_AFTER_MS = 2000;
/** Beyond this, the projects with the fewest turns are forgotten. */
const MAX_PROJECTS = 200;
/** How many projects the menu lists. */
const PROJECTS_LISTED = 5;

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
    strokes: count(data['strokes']),
    bestGroove: count(data['bestGroove']),
    questDays: count(data['questDays']),
    finished: Object.fromEntries(
      WORKERS.map((agent) => [agent, count(finished[agent])]),
    ) as Totals['finished'],
    projects: new Map(
      Object.entries(data['projects'] ?? {})
        .map(([project, turns]) => [project, count(turns)] as const)
        .filter(([, turns]) => turns > 0)
        .slice(0, MAX_PROJECTS),
    ),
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

  /** `groove` is how many whips in a row were on the beat. */
  dance(groove: number): void {
    this.change((t) => {
      t.bestGroove = Math.max(t.bestGroove, count(groove));
    });
  }

  stroke(): void {
    this.change((t) => {
      t.strokes += 1;
    });
  }

  questDay(): void {
    this.change((t) => {
      t.questDays += 1;
    });
  }

  finish(agent: Worker, project?: string): void {
    this.change((t) => {
      t.finished[agent] += 1;
      if (project === undefined) return;
      const turns = (t.projects.get(project) ?? 0) + 1;
      if (turns === 1 && t.projects.size >= MAX_PROJECTS) {
        const [least] = [...t.projects].sort(([, a], [, b]) => a - b);
        if (least) t.projects.delete(least[0]);
      }
      t.projects.set(project, turns);
    });
  }

  level(project: string): number {
    return levelFor(this.totals.projects.get(project) ?? 0);
  }

  /** The projects with the most turns, for the menu. */
  levels(language: Language, shown: (project: string) => boolean): string[] {
    return [...this.totals.projects]
      .filter(([project]) => shown(project))
      .sort(([, a], [, b]) => b - a)
      .slice(0, PROJECTS_LISTED)
      .map(([project, turns]) => say(language, '{0}: level {1}, {2} turns', project, levelFor(turns), turns));
  }

  /** Everyone starts at level 1 again, and the names of the projects are gone. */
  forgetProjects(): void {
    this.change((t) => t.projects.clear());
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
      writeJson(this.path, { ...this.totals, projects: Object.fromEntries(this.totals.projects) });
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
