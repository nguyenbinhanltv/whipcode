import type { OverlayEvent } from '../shared/types';

/** When to bring up a question again that nobody has answered. */
const REMIND_AFTER_MS = [60_000, 5 * 60_000];

const keyOf = ({ agent, session }: Pick<OverlayEvent, 'agent' | 'session'>): string =>
  `${agent}/${session}`;

export const isQuestion = ({ state, label }: OverlayEvent): boolean =>
  state === 'idle' && label !== undefined;

/** `question`: it still waits for your answer. `silence`: it is working, but has gone quiet. */
export type ReminderKind = 'question' | 'silence';

export interface ReminderChoices {
  remindQuestions: boolean;
  /** Minutes without news before a busy session counts as silent, or 0 for never. */
  silenceAfter: number;
}

interface Watch {
  event: OverlayEvent;
  timers: NodeJS.Timeout[];
}

/** Keeps timers per session. Runs in the main process, which a hidden window does not slow. */
export class Reminders {
  private readonly watched = new Map<string, Watch>();

  constructor(
    private readonly remind: (event: OverlayEvent, kind: ReminderKind) => void,
    private readonly choices: () => ReminderChoices,
  ) {}

  hear(event: OverlayEvent): void {
    if (event.state === 'whip') return;
    if (event.mark === 'muted') return this.forget(keyOf(event));
    // Any news from a session means its last question has been dealt with or replaced.
    this.watch(event);
    // A subagent's news shows that the session waiting for it is alive as well.
    const slash = event.session.indexOf('/');
    if (slash < 0) return;
    const parent = this.watched.get(
      keyOf({ agent: event.agent, session: event.session.slice(0, slash) }),
    );
    if (parent?.event.state === 'working') this.watch(parent.event);
  }

  clear(): void {
    for (const key of [...this.watched.keys()]) this.forget(key);
  }

  private watch(event: OverlayEvent): void {
    const key = keyOf(event);
    this.forget(key);
    const { remindQuestions, silenceAfter } = this.choices();
    const plan: [ReminderKind, number[]] | null =
      isQuestion(event) && remindQuestions
        ? ['question', REMIND_AFTER_MS]
        : // A subagent that hangs also silences the session waiting for it.
          event.state === 'working' && silenceAfter > 0 && !event.session.includes('/')
          ? ['silence', [silenceAfter * 60_000]]
          : null;
    if (!plan) return;
    const [kind, delays] = plan;
    const timers = delays.map((delay) => setTimeout(() => this.remind(event, kind), delay));
    this.watched.set(key, { event, timers });
  }

  private forget(key: string): void {
    this.watched.get(key)?.timers.forEach((timer) => clearTimeout(timer));
    this.watched.delete(key);
  }
}
