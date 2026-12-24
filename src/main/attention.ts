import type { OverlayEvent } from '../shared/types';
import { roughTime, type Text } from '../shared/strings';
import type { Say } from './dialogs';
import { RecentMap } from './recent';
import { isQuestion } from './reminders';

/** A question, or a problem that keeps the session from going on. */
export const needsYou = (event: OverlayEvent): boolean =>
  isQuestion(event) || (event.problem !== undefined && event.problem !== 'blocked');

export interface Waiting {
  event: OverlayEvent;
  /** In milliseconds. */
  since: number;
}

/** A question this old most likely belongs to a session that was closed. */
const FORGOTTEN_AFTER_MS = 60 * 60_000;
const FINISHES_KEPT = 200;

interface Turn {
  /** When you sent the last prompt. */
  prompt: number | null;
  /** The same, but it goes on while commands run in the background. */
  job: number | null;
}

/** Keeps track of what is worth your attention: who waits, how long a turn took, what you missed. */
export class Attention {
  /** By session or subagent. */
  private readonly asking = new RecentMap<Waiting>();
  private readonly turns = new RecentMap<Turn>();
  private readonly finishes: { at: number; failed: boolean }[] = [];

  constructor(
    private readonly ignored: (event: OverlayEvent) => boolean,
    private readonly now = (): number => Date.now(),
  ) {}

  /** Takes note of an event. Returns how many seconds the turn took that is over with it. */
  hear(event: OverlayEvent): number | null {
    if (event.state === 'whip') return null;
    const key = `${event.agent}/${event.session}`;
    const now = this.now();
    if (needsYou(event)) {
      // A notification that repeats a question does not start it again.
      this.asking.set(key, { event, since: this.asking.get(key)?.since ?? now });
    } else {
      this.asking.delete(key);
    }
    if (event.gone) {
      for (const other of [...this.asking.keys()]) {
        if (other.startsWith(`${key}/`)) this.asking.delete(other);
      }
    }
    if (event.session.includes('/')) return null;
    const failed = event.state === 'error' && event.turnOver === true;
    if (event.state === 'done' || (failed && !needsYou(event))) {
      this.finishes.push({ at: now, failed });
      if (this.finishes.length > FINISHES_KEPT) this.finishes.shift();
    }
    return this.time(key, event, now);
  }

  /** How many seconds the question of a session has been open, or null without one. */
  openFor({ agent, session }: OverlayEvent): number | null {
    const asked = this.asking.get(`${agent}/${session}`);
    return asked ? (this.now() - asked.since) / 1000 : null;
  }

  /** Sessions that wait for you, the most patient one first. */
  get waiting(): Waiting[] {
    const sessions = new Map<string, Waiting>();
    for (const one of this.asking.values()) {
      const { agent, session } = one.event;
      const owner = `${agent}/${session.split('/')[0]}`;
      const since = sessions.get(owner)?.since ?? Number.POSITIVE_INFINITY;
      const forgotten = this.now() - one.since > FORGOTTEN_AFTER_MS;
      if (!forgotten && !this.ignored(one.event) && one.since < since) sessions.set(owner, one);
    }
    return [...sessions.values()].sort((a, b) => a.since - b.since);
  }

  /** `3 done, 1 waiting for 12m`, or null when nothing has happened since then. */
  missed(since: number, say: Say, language: Parameters<typeof roughTime>[0]): string | null {
    const recent = this.finishes.filter(({ at }) => at >= since);
    const failed = recent.filter((one) => one.failed).length;
    const { waiting } = this;
    const parts: [number, Text][] = [
      [recent.length - failed, '{0} done'],
      [failed, '{0} failed'],
      [waiting.length, '{0} waiting for {1}'],
    ];
    const longest = roughTime(language, (this.now() - (waiting[0]?.since ?? 0)) / 1000);
    const said = parts.filter(([count]) => count > 0).map(([count, text]) => say(text, count, longest));
    return said.length === 0 ? null : said.join(', ');
  }

  private time(key: string, event: OverlayEvent, now: number): number | null {
    const turn = this.turns.get(key) ?? { prompt: null, job: null };
    const { state, label, background } = event;
    if (state === 'working') {
      const prompt = event.newTurn ? now : (turn.prompt ?? now);
      this.turns.set(key, { prompt, job: turn.job ?? prompt });
      return null;
    }
    if (state === 'done') {
      this.turns.delete(key);
      // What still runs was there before this turn, so it has nothing to do with it.
      const start = background ? turn.prompt : turn.job;
      return start === null ? null : (now - start) / 1000;
    }
    if (state === 'idle' && background) this.turns.set(key, { ...turn, prompt: null });
    else if ((state === 'idle' && label === undefined) || event.turnOver) this.turns.delete(key);
    return null;
  }
}
