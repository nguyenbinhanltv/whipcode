import { readFileSync } from 'node:fs';
import { roughTime, say, type Language } from '../shared/strings';
import type { AnswerTimes, DayTimes, JournalDay, JournalView, OverlayEvent, Span, ToolTime } from '../shared/types';
import { writeJson } from './json-file';
import { RecentMap } from './recent';
import { isQuestion } from './reminders';

type Doing = Span['doing'];
type Day = Record<string, DayTimes>;
type Days = Record<string, Day>;

/** What is noted down about a day besides the time per project. */
interface Details {
  tools: Record<string, { uses: number; time: number }>;
  /** Seconds until you answered, for each question. */
  answers: number[];
}

/** What the menu shows: a title and a line for each project, per period. */
export type JournalReport = { title: string; lines: string[] }[];

interface Session {
  project: string;
  doing: Doing | null;
  /** When it last reported in. */
  heard: number;
  /** Everything before this is already booked. */
  booked: number;
  /** The stretch of today that is still growing. */
  span: Span | null;
  /** The open question, and which session or subagent asked it. */
  asked: { by: string; at: number } | null;
}

const DAYS_KEPT = 30;
const PROJECTS_SHOWN = 8;
const SAVE_AFTER_MS = 30_000;
const SPANS_KEPT = 4000;
const ANSWERS_KEPT = 500;
const TOOLS_KEPT = 100;
/**
 * The longest stretch without news that still counts. Whoever is silent for longer has crashed,
 * and a question that nobody answers all night has been forgotten rather than waited for.
 */
const LONGEST = { worked: 15 * 60, waited: 60 * 60 } as const;
/** Seconds. A question that is gone sooner was not answered by a person. */
const QUICKEST_ANSWER = 1;

const DATE = /^\d{4}-\d\d-\d\d$/;

const dayOf = (time: number): string => {
  const date = new Date(time);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** The start of the day that is `back` days ago. Days are not always 24 hours long. */
const startOf = (time: number, back = 0): number => {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime();
};

const positive = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const NOTHING: Readonly<DayTimes> = { worked: 0, waited: 0, done: 0 };

function parseDays(raw: Record<string, unknown>): Days {
  const days: Days = {};
  for (const [day, projects] of Object.entries(raw)) {
    if (!DATE.test(day)) continue;
    days[day] = Object.fromEntries(
      Object.entries(asObject(projects)).map(([project, times]) => {
        const { worked, waited, done } = asObject(times);
        return [project, { worked: positive(worked), waited: positive(waited), done: positive(done) }];
      }),
    );
  }
  return days;
}

function parseDetails(raw: Record<string, unknown>): Record<string, Details> {
  const days = Object.entries(raw).filter(([day]) => DATE.test(day));
  return Object.fromEntries(
    days.map(([day, value]) => {
      const { tools, answers } = asObject(value);
      const used = Object.entries(asObject(tools)).map(([tool, sums]) => {
        const { uses, time } = asObject(sums);
        return [tool, { uses: positive(uses), time: positive(time) }] as const;
      });
      const times = Array.isArray(answers) ? answers.map(positive).filter((time) => time > 0) : [];
      return [day, { tools: Object.fromEntries(used), answers: times }];
    }),
  );
}

function parseSpans(raw: unknown): Span[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(asObject).flatMap(({ project, doing, from, to }): Span[] => {
    if (typeof project !== 'string' || (doing !== 'worked' && doing !== 'waited')) return [];
    const span = { project, doing, from: positive(from), to: positive(to) } as const;
    return span.from > 0 && span.to > span.from ? [span] : [];
  });
}

/** `2h 5m`, `12m`, `under 1m`. */
const duration = (language: Language, time: number): string =>
  time < 60 ? say(language, 'under 1m') : roughTime(language, time);

const median = (values: readonly number[]): number | null => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const low = sorted[Math.ceil(middle) - 1];
  const high = sorted[Math.floor(middle)];
  return low === undefined || high === undefined ? null : (low + high) / 2;
};

/**
 * Notes down how long agents worked on each project, which tools they used and how long they
 * waited for you. It stays in one file on this computer, and holds nothing but names and times.
 */
export class Journal {
  private days: Days;
  private details: Record<string, Details>;
  /** Today, stretch by stretch. */
  private spans: Span[];
  private readonly sessions = new RecentMap<Session>();
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly path: string,
    private readonly enabled: () => boolean,
    private readonly now = (): number => Date.now(),
  ) {
    let raw: Record<string, unknown> = {};
    try {
      raw = asObject(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      // No file yet, or a broken one: start with an empty journal.
    }
    // Days are at the top, where older versions of the app expect them.
    this.days = parseDays(raw);
    this.details = parseDetails(asObject(raw['details']));
    this.spans = parseSpans(raw['today']);
  }

  hear(event: OverlayEvent): void {
    const { agent, session, state, project, turnOver, used } = event;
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
    const next: Session = {
      project: project ?? known?.project ?? agent,
      doing,
      heard: this.now(),
      booked: this.now(),
      span: known?.span ?? null,
      asked: known?.asked ?? null,
    };
    if (doing === 'waited') next.asked ??= { by: session, at: this.now() };
    else if (next.asked?.by === session) {
      if (doing === 'worked') this.answered((this.now() - next.asked.at) / 1000);
      next.asked = null;
    }
    this.sessions.set(key, next);
    if (used) this.use(used.tool, used.time);
    if (state === 'done' && subagent === undefined && this.enabled()) {
      this.timesOf(this.now(), next.project).done += 1;
      this.saveSoon();
    }
  }

  report(language: Language): JournalReport {
    this.settleAll();
    return [
      { title: say(language, 'Today'), lines: summary(this.sum(1), language) },
      { title: say(language, 'Last 7 Days'), lines: summary(this.sum(7), language) },
    ].filter(({ lines }) => lines.length > 0);
  }

  /** Everything the journal window shows. The last day is today. */
  view(language: Language): JournalView {
    this.settleAll();
    const days = Array.from({ length: DAYS_KEPT }, (_, i): JournalDay => {
      const start = startOf(this.now(), DAYS_KEPT - 1 - i);
      const date = dayOf(start);
      const tools = Object.entries(this.details[date]?.tools ?? {});
      return {
        start,
        projects: Object.entries(this.days[date] ?? {}).map(([project, times]) => ({ project, ...times })),
        tools: tools.map(([tool, sums]): ToolTime => ({ tool, ...sums })),
      };
    });
    return {
      days,
      today: this.spans.filter(({ to }) => to > startOf(this.now())),
      answers: [this.answersOf(0), this.answersOf(7)],
      note: this.note(language),
    };
  }

  /** What was done on the last day before today that anything was done on, to paste somewhere. */
  note(language: Language): string | null {
    for (let back = 1; back < DAYS_KEPT; back++) {
      const start = startOf(this.now(), back);
      const lines = Object.entries(this.days[dayOf(start)] ?? {})
        .filter(([, { worked, done }]) => worked >= 60 || done > 0)
        .sort(([, a], [, b]) => b.worked - a.worked)
        .map(([project, { worked, done }]) => {
          const time = say(language, '{0}: {1} of agent work', project, duration(language, worked));
          if (done === 0) return `- ${time}`;
          return `- ${time}, ${done === 1 ? say(language, '1 turn done') : say(language, '{0} turns done', done)}`;
        });
      if (lines.length === 0) continue;
      const form = { weekday: 'long', day: 'numeric', month: 'long' } as const;
      return [new Date(start).toLocaleDateString(language, form), ...lines].join('\n');
    }
    return null;
  }

  /** One line for each project and day, for a spreadsheet. */
  csv(): string {
    this.settleAll();
    const minutes = (time: number): string => (time / 60).toFixed(1);
    const rows = Object.keys(this.days)
      .sort()
      .flatMap((date) =>
        Object.entries(this.days[date] ?? {}).map(([project, { worked, waited, done }]) =>
          [date, cell(project), minutes(worked), minutes(waited), done].join(','),
        ),
      );
    return `${['date,project,worked_minutes,waited_minutes,turns_done', ...rows].join('\r\n')}\r\n`;
  }

  /** Every project of the last weeks. */
  get projects(): string[] {
    return [...new Set(Object.values(this.days).flatMap((day) => Object.keys(day)))];
  }

  clear(): void {
    this.days = {};
    this.details = {};
    this.spans = [];
    for (const session of this.sessions.values()) {
      Object.assign(session, { booked: this.now(), span: null, asked: null });
    }
    this.save();
  }

  flush(): void {
    this.settleAll();
    if (this.saveTimer) this.save();
  }

  /** Days added up, today and those before it. */
  private sum(days: number): Day {
    const total: Day = {};
    for (let back = 0; back < days; back++) {
      const day = this.days[dayOf(startOf(this.now(), back))] ?? {};
      for (const [project, { worked, waited, done }] of Object.entries(day)) {
        const sum = (total[project] ??= { ...NOTHING });
        sum.worked += worked;
        sum.waited += waited;
        sum.done += done;
      }
    }
    return total;
  }

  /** How fast you answered in the seven days that ended `back` days ago. */
  private answersOf(back: number): AnswerTimes {
    const times = Array.from({ length: 7 }, (_, i) => dayOf(startOf(this.now(), back + i))).flatMap(
      (date) => this.details[date]?.answers ?? [],
    );
    return { count: times.length, median: median(times) };
  }

  private answered(time: number): void {
    if (!this.enabled() || time < QUICKEST_ANSWER || time > LONGEST.waited) return;
    const { answers } = this.detailsOf(this.now());
    if (answers.length < ANSWERS_KEPT) answers.push(Math.round(time));
    this.saveSoon();
  }

  private use(tool: string, time: number): void {
    if (!this.enabled()) return;
    const { tools } = this.detailsOf(this.now());
    if (!Object.hasOwn(tools, tool) && Object.keys(tools).length >= TOOLS_KEPT) return;
    const sum = (Object.hasOwn(tools, tool) && tools[tool]) || { uses: 0, time: 0 };
    tools[tool] = { uses: sum.uses + 1, time: sum.time + time };
    this.saveSoon();
  }

  private timesOf(time: number, project: string): DayTimes {
    const day = (this.days[dayOf(time)] ??= {});
    const times = (Object.hasOwn(day, project) && day[project]) || { ...NOTHING };
    day[project] = times;
    return times;
  }

  private detailsOf(time: number): Details {
    return (this.details[dayOf(time)] ??= { tools: {}, answers: [] });
  }

  private settleAll(): void {
    for (const session of this.sessions.values()) this.settle(session);
  }

  private settle(session: Session): void {
    const { project, doing, heard, booked, span } = session;
    if (!this.enabled()) {
      session.booked = this.now();
      session.asked = null;
    }
    if (!doing || !this.enabled()) return;
    const until = Math.min(this.now(), heard + LONGEST[doing] * 1000);
    const time = (until - booked) / 1000;
    if (time <= 0) return;
    session.booked = until;
    this.timesOf(until, project)[doing] += time;
    if (span && span.doing === doing && span.project === project && booked - span.to < 1000) span.to = until;
    else {
      session.span = { project, doing, from: booked, to: until };
      this.spans.push(session.span);
    }
    this.saveSoon();
  }

  private saveSoon(): void {
    // Quitting saves as well, so this need not keep anything running.
    this.saveTimer ??= setTimeout(() => this.save(), SAVE_AFTER_MS).unref();
  }

  private save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.days = latest(this.days);
    this.details = latest(this.details);
    const midnight = startOf(this.now());
    this.spans = this.spans.filter(({ to }) => to > midnight).slice(-SPANS_KEPT);
    try {
      writeJson(this.path, { ...this.days, details: this.details, today: this.spans }, undefined, '');
    } catch (error) {
      console.warn('[journal] could not save:', error);
    }
  }
}

/** The newest days of a table that has a line for each day. */
function latest<T>(days: Record<string, T>): Record<string, T> {
  const kept = Object.keys(days).sort().slice(-DAYS_KEPT);
  return Object.fromEntries(Object.entries(days).filter(([day]) => kept.includes(day)));
}

/** A folder can have any name, also one that a spreadsheet would take for a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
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
