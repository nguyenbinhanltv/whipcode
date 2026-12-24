import { readFileSync } from 'node:fs';
import { roughTime, say, type Language } from '../shared/strings';
import type { OverlayEvent } from '../shared/types';
import { writeJson } from './json-file';
import { RecentMap } from './recent';
import { isQuestion } from './reminders';

/** Seconds. */
interface Times {
  worked: number;
  /** How long questions stayed open. */
  waited: number;
}
type Day = Record<string, Times>;
type Days = Record<string, Day>;

/** What the menu shows: a title and a line for each project, per period. */
export type JournalReport = { title: string; lines: string[] }[];

interface Session {
  project: string;
  doing: keyof Times | null;
  /** When it last reported in. */
  heard: number;
  /** Everything before this is already booked. */
  booked: number;
}

const DAYS_KEPT = 30;
const PROJECTS_SHOWN = 8;
const SAVE_AFTER_MS = 30_000;
/**
 * The longest stretch without news that still counts. Whoever is silent for longer has crashed,
 * and a question that nobody answers all night has been forgotten rather than waited for.
 */
const LONGEST = { worked: 15 * 60, waited: 60 * 60 } as const;

const dayOf = (time: number): string => {
  const date = new Date(time);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const seconds = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function parse(raw: unknown): Days {
  const days: Days = {};
  for (const [day, projects] of Object.entries(asObject(raw))) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
    days[day] = Object.fromEntries(
      Object.entries(asObject(projects)).map(([project, times]) => {
        const { worked, waited } = asObject(times);
        return [project, { worked: seconds(worked), waited: seconds(waited) }];
      }),
    );
  }
  return days;
}

/** `2h 5m`, `12m`, `under 1m`. */
const duration = (language: Language, time: number): string =>
  time < 60 ? say(language, 'under 1m') : roughTime(language, time);

/**
 * Notes down how long agents worked on each project and how long they waited for you. It stays
 * in one file on this computer, and holds nothing but folder names and times.
 */
export class Journal {
  private days: Days;
  private readonly sessions = new RecentMap<Session>();
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly path: string,
    private readonly enabled: () => boolean,
    private readonly now = (): number => Date.now(),
  ) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      // No file yet, or a broken one: start with an empty journal.
    }
    this.days = parse(raw);
  }

  hear(event: OverlayEvent): void {
    const { agent, session, state, project, turnOver } = event;
    if (state === 'whip') return;
    const [owner, subagent] = session.split('/');
    const key = `${agent}/${owner}`;
    const known = this.sessions.get(key);
    if (known) this.settle(known);
    let doing: Session['doing'] = null;
    if (isQuestion(event) && !event.problem) doing = 'waited';
    else if (state === 'working' || (state === 'error' && !turnOver)) doing = 'worked';
    // When a subagent stops, its session goes on with whatever it was doing.
    else if (subagent !== undefined) doing = known?.doing === 'waited' ? 'worked' : (known?.doing ?? null);
    this.sessions.set(key, {
      project: project ?? known?.project ?? agent,
      doing,
      heard: this.now(),
      booked: this.now(),
    });
  }

  report(language: Language): JournalReport {
    for (const session of this.sessions.values()) this.settle(session);
    const now = this.now();
    const today = this.days[dayOf(now)] ?? {};
    const week: Day = {};
    const start = new Date(now);
    for (let i = 0; i < 7; i++) {
      for (const [project, { worked, waited }] of Object.entries(this.days[dayOf(start.getTime())] ?? {})) {
        const sum = (week[project] ??= { worked: 0, waited: 0 });
        sum.worked += worked;
        sum.waited += waited;
      }
      start.setDate(start.getDate() - 1);
    }
    return [
      { title: say(language, 'Today'), lines: summary(today, language) },
      { title: say(language, 'Last 7 Days'), lines: summary(week, language) },
    ].filter(({ lines }) => lines.length > 0);
  }

  /** Every project of the last weeks. */
  get projects(): string[] {
    return [...new Set(Object.values(this.days).flatMap((day) => Object.keys(day)))];
  }

  clear(): void {
    this.days = {};
    for (const session of this.sessions.values()) session.booked = this.now();
    this.save();
  }

  flush(): void {
    for (const session of this.sessions.values()) this.settle(session);
    if (this.saveTimer) this.save();
  }

  private settle(session: Session): void {
    const { project, doing, heard, booked } = session;
    if (!this.enabled()) session.booked = this.now();
    if (!doing || !this.enabled()) return;
    const until = Math.min(this.now(), heard + LONGEST[doing] * 1000);
    const time = (until - booked) / 1000;
    if (time <= 0) return;
    session.booked = until;
    const day = (this.days[dayOf(until)] ??= {});
    const times = (day[project] ??= { worked: 0, waited: 0 });
    times[doing] += time;
    // Quitting saves as well, so this need not keep anything running.
    this.saveTimer ??= setTimeout(() => this.save(), SAVE_AFTER_MS).unref();
  }

  private save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const kept = Object.keys(this.days).sort().slice(-DAYS_KEPT);
    this.days = Object.fromEntries(kept.map((day) => [day, this.days[day] ?? {}]));
    try {
      writeJson(this.path, this.days);
    } catch (error) {
      console.warn('[journal] could not save:', error);
    }
  }
}

function summary(day: Day, language: Language): string[] {
  const projects = Object.entries(day).sort(([, a], [, b]) => b.worked - a.worked);
  const lines = projects.slice(0, PROJECTS_SHOWN).map(([project, { worked, waited }]) => {
    const line = `${project}: ${duration(language, worked)}`;
    return waited < 60 ? line : say(language, '{0}, waited {1} for you', line, duration(language, waited));
  });
  const more = projects.length - lines.length;
  return more > 0 ? [...lines, say(language, 'and {0} more', more)] : lines;
}
