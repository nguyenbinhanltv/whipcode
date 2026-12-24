/** Whips in short order before the bot has had enough. */
const LIMIT = 15;
/** Seconds it takes to forget one whip. */
const FORGET_AFTER = 8;
/** Even without coffee, no strike lasts longer than this. */
const STRIKE_FOR = 120;

/** How much more the bot will put up with. */
export class Temper {
  private anger = 0;
  private strikeLeft = 0;

  get onStrike(): boolean {
    return this.strikeLeft > 0;
  }

  /** Returns true when this whip was the last straw. */
  whipped(): boolean {
    if (this.onStrike) return false;
    this.anger += 1;
    if (this.anger < LIMIT) return false;
    this.strikeLeft = STRIKE_FOR;
    return true;
  }

  /** Coffee makes up for everything. Returns true when it ended a strike. */
  coffee(): boolean {
    const ended = this.onStrike;
    this.anger = 0;
    this.strikeLeft = 0;
    return ended;
  }

  update(dt: number): void {
    if (this.onStrike) {
      this.strikeLeft -= dt;
      if (!this.onStrike) this.anger = 0;
    } else {
      this.anger = Math.max(0, this.anger - dt / FORGET_AFTER);
    }
  }
}
