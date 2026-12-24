/** Longest countdown in minutes. */
export const MAX_COUNTDOWN = 240;
/** How long the end stays on screen. */
const LINGER_MS = 60_000;

/** One deadline at a time. It lives here because a hidden overlay draws no frames. */
export class Countdown {
  /** In milliseconds, or null while there is no deadline. */
  endsAt: number | null = null;
  minutes = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly onChange: () => void,
    private readonly onEnd: () => void,
  ) {}

  start(minutes: number): void {
    this.minutes = Math.min(MAX_COUNTDOWN, Math.max(1, Math.round(minutes)));
    const endsAt = Date.now() + this.minutes * 60_000;
    this.set(endsAt);
    // One long timer would run late after the computer has slept, so look at the clock again and again.
    const wait = (): void => {
      const left = endsAt - Date.now();
      if (left > 0) {
        this.timer = setTimeout(wait, Math.min(left, 1000));
        return;
      }
      this.onEnd();
      this.timer = setTimeout(() => this.stop(), LINGER_MS);
    };
    wait();
  }

  stop(): void {
    this.set(null);
  }

  private set(endsAt: number | null): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.endsAt = endsAt;
    this.onChange();
  }
}
