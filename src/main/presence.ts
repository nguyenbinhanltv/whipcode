/** Without a key or the mouse for this long, you are not there. */
const IDLE_MS = 5 * 60_000;
/** A lock screen that is gone again after this is not worth a report. */
const SHORT_MS = 2 * 60_000;
const BACK_MS = 15_000;

/** Notices when you leave the computer, and tells when you come back. */
export class Presence {
  private left: number | null = null;
  private locked = false;

  constructor(
    /** Seconds since the last key or mouse movement. */
    private readonly idle: () => number,
    private readonly onReturn: (left: number) => void,
    private readonly now = (): number => Date.now(),
  ) {}

  /** The screen was locked, or the computer goes to sleep. */
  leave(locked: boolean): void {
    this.locked ||= locked;
    this.left ??= this.now();
  }

  unlock(): void {
    this.locked = false;
    this.comeBack();
  }

  /** To be called every few seconds. */
  check(): void {
    if (this.locked) return;
    const idle = this.idle() * 1000;
    if (this.left === null && idle >= IDLE_MS) this.left = this.now() - idle;
    else if (this.left !== null && idle < BACK_MS) this.comeBack();
  }

  private comeBack(): void {
    const { left } = this;
    this.left = null;
    if (left !== null && this.now() - left >= SHORT_MS) this.onReturn(left);
  }
}
