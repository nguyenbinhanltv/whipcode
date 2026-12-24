import { readFileSync } from 'node:fs';
import type { Text } from '../shared/strings';
import { writeJson } from './json-file';

/** One quest of each group makes a day: something to play, someone to be nice to, and some work. */
const GROUPS = {
  play: ['whips', 'combo', 'weapons', 'force', 'beats'],
  care: ['coffees', 'strokes'],
  work: ['turns', 'projects', 'answers'],
} as const;
export type QuestKind = (typeof GROUPS)[keyof typeof GROUPS][number];

const QUESTS: Record<QuestKind, { text: Text; goal: number }> = {
  whips: { text: 'Whip {0} times', goal: 20 },
  combo: { text: 'Reach a combo of {0}', goal: 10 },
  weapons: { text: 'Whip with {0} weapons', goal: 3 },
  force: { text: 'Whip {0} times at full force', goal: 3 },
  beats: { text: 'Whip {0} times to the beat', goal: 8 },
  coffees: { text: 'Bring {0} coffees', goal: 2 },
  strokes: { text: 'Stroke the cat {0} times', goal: 3 },
  turns: { text: 'Finish {0} turns', goal: 5 },
  projects: { text: 'Finish a turn in {0} projects', goal: 2 },
  answers: { text: 'Answer {0} times within a minute', goal: 3 },
};
const KINDS = Object.keys(QUESTS) as QuestKind[];

export interface Quest {
  kind: QuestKind;
  text: Text;
  goal: number;
  progress: number;
}

interface Saved {
  day: string;
  quests: { kind: QuestKind; progress: number }[];
  /** Weapons and projects that have counted today. */
  seen: string[];
  /** Days in a row on which every quest was done, and the last one of them. */
  streak: number;
  lastDay: string;
}

const SAVE_AFTER_MS = 2000;
const MAX_SEEN = 40;

const two = (value: number): string => String(value).padStart(2, '0');
/** `2026-12-24`, in local time. */
const dayOf = (date: Date): string =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const dayBefore = (date: Date): string =>
  dayOf(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1));

const wholeNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;

function parse(raw: unknown): Saved {
  const data = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  return {
    day: String(data['day'] ?? ''),
    quests: list(data['quests']).flatMap((one) => {
      const { kind, progress } = (one ?? {}) as Record<string, unknown>;
      const known = KINDS.find((other) => other === kind);
      return known ? [{ kind: known, progress: wholeNumber(progress) }] : [];
    }),
    seen: list(data['seen']).filter((one) => typeof one === 'string').slice(0, MAX_SEEN),
    streak: wholeNumber(data['streak']),
    lastDay: String(data['lastDay'] ?? ''),
  };
}

/** Three small quests, new ones every day. They stay in one file on this computer. */
export class Quests {
  private saved: Saved;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly path: string,
    /** Whether a quest is possible with the current settings. */
    private readonly possible: (kind: QuestKind) => boolean,
    /** `streak` is only given with the last quest of the day. */
    private readonly onDone: (quest: Quest, streak: number | null) => void,
    private readonly now = (): Date => new Date(),
    private readonly random = Math.random,
  ) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      // No file yet, or a broken one: a new day begins.
    }
    this.saved = parse(raw);
  }

  get today(): Quest[] {
    this.turnPage();
    return this.saved.quests.map(({ kind, progress }) => ({ kind, progress, ...QUESTS[kind] }));
  }

  /** Days in a row, as long as it can still go on. */
  get streak(): number {
    const { streak, lastDay } = this.saved;
    const today = this.now();
    return lastDay === dayOf(today) || lastDay === dayBefore(today) ? streak : 0;
  }

  /** Something was done once more. */
  add(kind: QuestKind): void {
    this.advance(kind, (progress) => progress + 1);
  }

  /** Something got this far. */
  reach(kind: QuestKind, value: number): void {
    this.advance(kind, (progress) => Math.max(progress, value));
  }

  /** Something was done with a weapon or in a project. Each of them counts once a day. */
  meet(kind: QuestKind, what: string): void {
    this.turnPage();
    const { seen } = this.saved;
    const key = `${kind}/${what}`;
    if (seen.includes(key) || seen.length >= MAX_SEEN) return;
    if (!this.saved.quests.some((quest) => quest.kind === kind)) return;
    seen.push(key);
    this.add(kind);
  }

  flush(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      writeJson(this.path, this.saved);
    } catch (error) {
      console.warn('[quests] could not save:', error);
    }
  }

  private advance(kind: QuestKind, step: (progress: number) => number): void {
    this.turnPage();
    const quest = this.saved.quests.find((one) => one.kind === kind);
    const { goal, text } = QUESTS[kind];
    if (!quest || quest.progress >= goal) return;
    const progress = Math.min(goal, step(quest.progress));
    if (progress === quest.progress) return;
    quest.progress = progress;
    this.save();
    if (progress < goal) return;
    const all = this.saved.quests.every((one) => one.progress >= QUESTS[one.kind].goal);
    if (all) {
      const streak = this.streak + 1;
      this.saved.streak = streak;
      this.saved.lastDay = this.saved.day;
    }
    this.onDone({ kind, text, goal, progress }, all ? this.saved.streak : null);
  }

  /** Draws new quests when a new day has begun. */
  private turnPage(): void {
    const day = dayOf(this.now());
    if (this.saved.day === day && this.saved.quests.length > 0) return;
    const before = this.saved.quests.map(({ kind }) => kind);
    const quests = Object.values(GROUPS).map((group) => {
      const possible = group.filter((kind) => this.possible(kind));
      // Not the same as yesterday, if there is a choice.
      const fresh = possible.filter((kind) => !before.includes(kind));
      const options = fresh.length > 0 ? fresh : possible;
      const kind = options[Math.floor(this.random() * options.length)] ?? group[0];
      return { kind, progress: 0 };
    });
    this.saved = { ...this.saved, day, quests, seen: [] };
    this.save();
  }

  private save(): void {
    this.saveTimer ??= setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }
}
