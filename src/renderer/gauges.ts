import type { Limit, Usage } from '../shared/types';
import { timeOfDay, say, type Language, type Text } from '../shared/strings';
import type { AgentBoard } from './agents';

/** The bot speaks up once at each of these, in percent. */
const WARN_AT = [80, 95] as const;
/** The last report can be from shortly before the limit was reached. */
const USED_UP = 97;
const DAY_MS = 24 * 60 * 60 * 1000;

const LIMIT_TEXTS: Record<Limit['window'], Text> = {
  five_hour: '5h limit: {0}%',
  seven_day: 'Week limit: {0}%',
};

export interface Warning {
  text: Text;
  percent: number;
  /** About the whole account, so any session may say it. */
  account: boolean;
}

/** How full each context is and how much of the limits is used. */
export class Gauges {
  private limits: Limit[] = [];
  /** The highest step already warned about, by session or limit. */
  private readonly warned = new Map<string, number>();

  constructor(private readonly board: AgentBoard) {}

  /** Returns something to say when a gauge has just passed one of the steps. */
  read({ session, context, limits, cache, pr }: Usage): Warning | null {
    if (limits.length > 0) this.limits = limits;
    this.board.measure('claude', session, { context, cache, pr });
    let warning: Warning | null = null;
    if (context !== null && this.passed(session, context)) {
      warning = { text: 'Memory {0}% full', percent: context, account: false };
    }
    for (const { window, used } of limits) {
      if (this.passed(window, used)) {
        warning = { text: LIMIT_TEXTS[window], percent: used, account: true };
      }
    }
    return warning;
  }

  /** When a limit that is used up opens again, in milliseconds. */
  resetOf(now = Date.now()): number | null {
    const times = this.limits.flatMap(({ used, resetsAt }) =>
      used >= USED_UP && resetsAt !== null && resetsAt > now ? [resetsAt] : [],
    );
    return times.length === 0 ? null : Math.max(...times);
  }

  /** `5h limit: 83%, resets 17:00` */
  lines(language: Language, now = Date.now()): string[] {
    return this.limits
      .filter(({ resetsAt }) => resetsAt === null || resetsAt > now)
      .map(({ window, used, resetsAt }) => {
        const line = say(language, LIMIT_TEXTS[window], used);
        if (resetsAt === null) return line;
        const day = new Date(resetsAt).toLocaleDateString(language, { weekday: 'short' });
        const when = `${resetsAt - now > DAY_MS ? `${day} ` : ''}${timeOfDay(resetsAt)}`;
        return say(language, '{0}, resets {1}', line, when);
      });
  }

  /** Whether `percent` is on a higher step than before. Going down again resets it. */
  private passed(gauge: string, percent: number): boolean {
    const step = WARN_AT.filter((at) => percent >= at).length;
    const before = this.warned.get(gauge) ?? 0;
    if (step === 0) this.warned.delete(gauge);
    else this.warned.set(gauge, step);
    return step > before;
  }
}
