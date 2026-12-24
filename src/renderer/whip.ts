import type { Weapon } from '../shared/types';
import { drawGust, drawWeapon } from './props';
import { WHIP_ANCHORS, type DevAnimation } from './sprites';
import { DEV_POS, INK, STRIKE, type Ctx, type Point } from './stage';

/** Points the lash passes through, from the hand to the tip. */
type Lash = readonly Point[];

// The timeline, in seconds of scene time (hitstop is extra).
const WINDUP = 0.14;
const WINDUP_COMBO = 0.05;
const SWING = 0.06;
const CRACK_HOLD = 0.12;
const RECOVER = 0.32;
/** Extra seconds a wide screen gives the lash to fly out and to come back. */
const SWING_FAR = 0.13;
const RECOVER_FAR = 0.25;
/** The gap, in art pixels, from which on a screen counts as wide. */
const FAR = 480;

/** The dev's arm and whatever it swings or throws, from the windup until it is back at rest. */
export class Whip<T extends { readonly offset: number }> {
  /** Seconds since the windup began, or null at rest. */
  private time: number | null = null;
  private windup = WINDUP;
  private swing = SWING;
  private cracked = false;
  private queued: T | null = null;
  /** How far you hold it back, 0 to 1. */
  private pulled = 0;
  /** Art pixels between the dev and the right-most desk beyond the minimum width. */
  gap = 0;

  /** `target` is what it was last meant for. `onSwing` gets the seconds until it lands. */
  constructor(
    public target: T,
    private readonly onSwing: (seconds: number) => void,
    private readonly onStrike: (target: T) => void,
  ) {}

  /** The gap in front of the target. */
  private get reach(): number {
    return this.gap + this.target.offset;
  }

  /** 0 when the characters are side by side, 1 when they are a screen apart. */
  get distance(): number {
    return Math.min(1, this.reach / FAR);
  }

  get moving(): boolean {
    return this.time !== null || this.pulled > 0;
  }

  /** The lash stays behind the dev's head until it has swung past it. */
  get behindDev(): boolean {
    if (this.time === null) return this.pulled > 0;
    return this.time < this.windup + this.swing / 2;
  }

  /** A whip already in the air finishes first, so fast clicking always lands cracks. */
  crack(target: T, hurried: boolean): void {
    if (this.time !== null && !this.cracked) this.queued = target;
    else this.start(target, hurried ? WINDUP_COMBO : WINDUP);
  }

  /** Holds the whip back, as far as 0 to 1. */
  pull(power: number): void {
    this.pulled = power;
  }

  /** Lets go of it. The arm is up already, so it lands sooner. */
  release(target: T): void {
    this.pulled = 0;
    if (this.time !== null && !this.cracked) this.queued = target;
    else this.start(target, 0);
  }

  update(dt: number): void {
    if (this.time === null) return;
    this.time += dt;
    const impact = this.windup + this.swing;
    if (!this.cracked && this.time >= impact) {
      this.time = impact;
      this.cracked = true;
      this.onStrike(this.target);
    } else if (this.cracked && this.queued && this.time > impact + CRACK_HOLD * 0.5) {
      this.start(this.queued, WINDUP_COMBO);
    } else if (this.time > impact + CRACK_HOLD + this.recover) {
      this.time = null;
    }
  }

  private start(target: T, windup: number): void {
    this.target = target;
    this.queued = null;
    this.time = 0;
    this.cracked = false;
    this.windup = windup;
    this.swing = SWING + SWING_FAR * this.distance * (windup < WINDUP ? 0.5 : 1);
    this.onSwing(this.windup + this.swing);
  }

  private get recover(): number {
    return RECOVER + RECOVER_FAR * this.distance;
  }

  get devAnimation(): DevAnimation {
    if (this.time === null) return this.pulled > 0 ? 'windup' : 'idle';
    if (this.time < this.windup) return 'windup';
    return this.time <= this.windup + this.swing + CRACK_HOLD ? 'crack' : 'recover';
  }

  /** Whatever the dev fights with: the lash, or something to throw. */
  draw(ctx: Ctx, weapon: Weapon, clock: number): void {
    if (weapon === 'whip') return drawLash(ctx, this.lashCurve(clock));
    const anchor = WHIP_ANCHORS[this.devAnimation];
    const hand = { x: DEV_POS.x + anchor.x + 5, y: DEV_POS.y + anchor.y };
    const strike = { x: STRIKE.x + this.reach, y: STRIKE.y };
    let t = this.time;
    if (t === null || t < this.windup) {
      return drawWeapon(ctx, weapon, hand.x, hand.y, t === null && this.pulled === 0 ? 0 : 3);
    }
    t = (t - this.windup) / this.swing;
    if (weapon === 'fan') return this.drawFan(ctx, hand, strike, t);
    if (t < 1) {
      const height = Math.sin(Math.PI * t) * (14 + 22 * this.distance);
      const x = hand.x + (strike.x - hand.x) * t;
      const y = hand.y + (strike.y - hand.y) * t - height;
      return drawWeapon(ctx, weapon, x, y, Math.floor(t * (4 + 8 * this.distance)));
    }
    // It bounces off and drops to the floor; the dev always has another one.
    t = ((t - 1) * this.swing - CRACK_HOLD) / this.recover;
    if (t < 0) return drawWeapon(ctx, weapon, strike.x - 4, strike.y);
    if (t < 0.6) {
      const fall = t / 0.6;
      const y = strike.y - Math.sin(Math.PI * Math.min(1, fall * 1.4)) * 8 + fall * fall * 28;
      return drawWeapon(ctx, weapon, strike.x - 4 - fall * 16, y, -Math.floor(fall * 4));
    }
    drawWeapon(ctx, weapon, hand.x, hand.y);
  }

  /** The fan stays in the hand. What crosses the screen is the wind. */
  private drawFan(ctx: Ctx, hand: Point, strike: Point, t: number): void {
    drawWeapon(ctx, 'fan', hand.x - 3, hand.y);
    const after = ((t - 1) * this.swing) / (CRACK_HOLD + this.recover);
    if (t < 1) drawGust(ctx, hand.x + (strike.x - hand.x) * t, 60, 1);
    else if (after < 1) drawGust(ctx, strike.x + 14 + after * 40, 58, 1 - after);
  }

  private lashCurve(clock: number): Lash {
    // The dev's hand snaps between frames, so the lash has to start where the hand is now.
    const anchor = WHIP_ANCHORS[this.devAnimation];
    return [{ x: DEV_POS.x + anchor.x, y: DEV_POS.y + anchor.y }, ...this.lashShape(clock)];
  }

  /** Everything after the hand, easing between key poses given in scene pixels. */
  private lashShape(clock: number): Lash {
    const sway = Math.sin(clock * 1.8);
    // Trails along the floor and ends in a loose coil.
    const rest = pose(
      [51, 93],
      [62, 95],
      [73, 95],
      [84, 93],
      [89, 88],
      [84, 83],
      [75, 84 + sway * 0.5],
      [72, 89],
      [78, 91],
      [82 + sway * 0.5, 88],
    );
    // Thrown up and back over the dev's head, mostly off the edge of the screen.
    const back = pose(
      [43, 29],
      [29, 20],
      [13, 21],
      [1, 30],
      [-12, 40],
      [-26, 50],
      [-40, 60],
      [-54, 68],
      [-68, 74],
      [-82, 78],
    );
    if (this.time === null) return this.pulled > 0 ? mix(rest, back, 0.35 + this.pulled * 0.65) : rest;

    let t = this.time;
    if (t < this.windup) return mix(rest, back, easeOut(t / this.windup));
    t -= this.windup;
    if (t < this.swing) return this.lashInFlight(t / this.swing);
    t -= this.swing;
    if (t < CRACK_HOLD) return this.lashOut();

    t = (t - CRACK_HOLD) / this.recover;
    const reach = STRIKE.x + this.reach - 52;
    const fall = Array.from({ length: LASH_POINTS }, (_, i) => ({
      x: 52 + (reach * (i + 1)) / LASH_POINTS,
      y: i % 2 === 0 ? 91 : 94,
    }));
    return t < 0.4 ? mix(this.lashOut(), fall, easeOut(t / 0.4)) : mix(fall, rest, (t - 0.4) / 0.6);
  }

  /** Straight across the screen, with waves in it, and wrapped past the bot. */
  private lashOut(): Lash {
    const ripple = Math.sin((this.time ?? 0) * 70) * 3;
    const strike = STRIKE.x + this.reach;
    const taut = Array.from({ length: TAUT_POINTS }, (_, i) => {
      const along = (i + 1) / TAUT_POINTS;
      return {
        x: HAND_OUT.x + (strike - HAND_OUT.x) * along,
        y: HAND_OUT.y - along + (i % 2 === 0 ? ripple : -ripple) * (1 - along * 0.6),
      };
    });
    return [
      ...taut,
      { x: strike + 17, y: 74 },
      { x: strike + 30, y: 75 },
      { x: strike + 40, y: 72 },
      { x: strike + 50, y: 63 - ripple },
    ];
  }

  /**
   * A loop runs from the hand to the bot, as on a real whip: the lash below it already lies
   * straight, and the rest trails behind above it, its tip moving twice as fast as the loop.
   */
  private lashInFlight(progress: number): Lash {
    const span = STRIKE.x + this.reach - HAND_OUT.x;
    const front = HAND_OUT.x + span * progress;
    const trailing = (span + 50) * (1 - progress);
    const height = 24 + 14 * progress;
    const wave = Math.sin(progress * 9) * 5;
    const below = Array.from({ length: TAUT_POINTS }, (_, i) => {
      const along = (i + 1) / TAUT_POINTS;
      return {
        x: HAND_OUT.x + (front - HAND_OUT.x) * along,
        y: HAND_OUT.y + (i % 2 === 0 ? wave : -wave) * along * (1 - along),
      };
    });
    const flying = [
      ...below,
      { x: front + 13, y: (HAND_OUT.y + height) / 2 + 4 },
      { x: front + 2, y: height },
      { x: front - trailing * 0.5, y: height - 6 + wave * 0.6 },
      { x: front - trailing, y: height + 6 - wave },
    ];
    // In the last moment the tip whips over the loop and down onto the bot.
    return mix(flying, this.lashOut(), progress ** 5);
  }
}

// -- Whip geometry ------------------------------------------------------------

/** Every pose has this many points after the hand, so any two can be blended. */
const LASH_POINTS = 10;
/** Of those, how many lie between the hand and the bot when the lash is out. */
const TAUT_POINTS = 6;
/** Where the hand is while the dev's arm is stretched out. */
const HAND_OUT: Point = {
  x: DEV_POS.x + WHIP_ANCHORS.crack.x,
  y: DEV_POS.y + WHIP_ANCHORS.crack.y,
};

const pose = (...points: readonly (readonly [number, number])[]): Lash =>
  points.map(([x, y]) => ({ x, y }));

const easeOut = (t: number): number => 1 - (1 - t) ** 2;

function mix(from: Lash, to: Lash, t: number): Lash {
  return from.map((a, i) => {
    const b = to[i] ?? a;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
}

/** The pixels of a smooth (Catmull-Rom) curve through `lash`, in order and without repeats. */
function tracePixels(lash: Lash): Point[] {
  const pixels: Point[] = [];
  for (let i = 0; i + 1 < lash.length; i++) {
    const b = lash[i] as Point;
    const c = lash[i + 1] as Point;
    const a = lash[i - 1] ?? b;
    const d = lash[i + 2] ?? c;
    const steps = Math.max(16, Math.ceil(Math.hypot(c.x - b.x, c.y - b.y) * 1.5));
    const at = (axis: 'x' | 'y', t: number): number =>
      Math.round(
        b[axis] +
          (t * (c[axis] - a[axis]) +
            t * t * (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) +
            t ** 3 * (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis])) /
            2,
      );
    for (let step = 0; step <= steps; step++) {
      const x = at('x', step / steps);
      const y = at('y', step / steps);
      const last = pixels.at(-1);
      if (!last || last.x !== x || last.y !== y) pixels.push({ x, y });
    }
  }
  return pixels;
}

function drawLash(ctx: Ctx, lash: Lash): void {
  const pixels = tracePixels(lash);
  // Only the last stretch thins out, or a lash across the whole screen would be hard to see.
  const thick = pixels.length - Math.min(pixels.length * 0.6, 120);
  ctx.fillStyle = INK;
  pixels.forEach(({ x, y }, i) => {
    const size = i < thick ? 2 : 1;
    ctx.fillRect(x - 1, y, size + 2, size);
    ctx.fillRect(x, y - 1, size, size + 2);
  });
  pixels.forEach(({ x, y }, i) => {
    const size = i < thick ? 2 : 1;
    ctx.fillStyle = i > pixels.length - 5 ? '#f2d7a8' : i % 6 < 3 ? '#a86c38' : '#8a5529';
    ctx.fillRect(x, y, size, size);
  });
}

/** White crescent along the swing plus a star where the tip breaks the sound barrier. */
export function drawFlashArc(ctx: Ctx, strength: number): void {
  const center = { x: 62, y: 82 };
  const radius = 43;
  const from = -2.05;
  const to = -0.48;
  const steps = 110;
  for (const [color, scale] of [
    ['#ffe9a8', 1],
    ['#ffffff', 0.6],
  ] as const) {
    ctx.fillStyle = color;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = from + (to - from) * t;
      // Thickest near the tip, and thinner as the flash dies away.
      const width = Math.sin(Math.PI * t ** 1.8) * 7 * scale * strength;
      // Half-pixel steps, or rounding leaves pinholes in the crescent.
      for (let w = 0; w < width; w += 0.5) {
        ctx.fillRect(
          Math.round(center.x + Math.cos(angle) * (radius - w)),
          Math.round(center.y + Math.sin(angle) * (radius - w)),
          1,
          1,
        );
      }
    }
  }
  const reach = Math.round(4 + strength * 6);
  const { x, y } = STRIKE;
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(x - reach, y, reach * 2 + 1, 1);
  ctx.fillRect(x, y - reach, 1, reach * 2 + 1);
  ctx.fillStyle = '#ffffff';
  const core = Math.ceil(reach / 2);
  ctx.fillRect(x - core, y - 1, core * 2 + 1, 3);
  ctx.fillRect(x - 1, y - core, 3, core * 2 + 1);
  for (let i = 2; i <= core; i++) {
    for (const [sx, sy] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      ctx.fillRect(x + sx * i, y + sy * i, 1, 1);
    }
  }
}
