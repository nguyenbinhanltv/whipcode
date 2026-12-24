import type { OverlayEvent } from '../shared/types';

/** When to bring up a question again that nobody has answered. */
const REMIND_AFTER_MS = [60_000, 5 * 60_000];

const keyOf = ({ agent, session }: OverlayEvent): string => `${agent}/${session}`;

export const isQuestion = ({ state, label }: OverlayEvent): boolean =>
  state === 'idle' && label !== undefined;

/** Keeps a timer per open question. Runs in the main process, which a hidden window does not slow. */
export class Reminders {
  private readonly timers = new Map<string, NodeJS.Timeout[]>();

  constructor(private readonly remind: (event: OverlayEvent) => void) {}

  hear(event: OverlayEvent): void {
    if (event.state === 'whip') return;
    // Any news from a session means its last question has been dealt with or replaced.
    const key = keyOf(event);
    this.forget(key);
    if (!isQuestion(event)) return;
    this.timers.set(
      key,
      REMIND_AFTER_MS.map((delay) => setTimeout(() => this.remind(event), delay)),
    );
  }

  clear(): void {
    for (const key of [...this.timers.keys()]) this.forget(key);
  }

  private forget(key: string): void {
    this.timers.get(key)?.forEach((timer) => clearTimeout(timer));
    this.timers.delete(key);
  }
}
