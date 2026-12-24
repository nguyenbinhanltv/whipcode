import { drawSmallText, smallTextWidth } from './font';
import { BOT_X, DESK_TOP, INK, box, type Ctx, type Point } from './stage';

/** Big endings for long combos, on top of the bot that was hit. */

export type Finisher = 'lightning' | 'stamp';

/** The combo that calls down the lightning, and how many more it takes for each stamp. */
const LIGHTNING_AT = 10;
const STAMP_EVERY = 25;

/** What happens when a combo grows from one number to another. */
export function finisherFor(before: number, after: number): Finisher | null {
  if (Math.floor(after / STAMP_EVERY) > Math.floor(before / STAMP_EVERY)) return 'stamp';
  return before < LIGHTNING_AT && after >= LIGHTNING_AT ? 'lightning' : null;
}

interface Timing {
  /** Seconds until it lands, and until all of it is gone. */
  lands: number;
  over: number;
}
const TIMING: Record<Finisher, Timing> = {
  lightning: { lands: 0.22, over: 1.1 },
  stamp: { lands: 0.24, over: 2.2 },
};
const BOLT_FOR = 0.3;
const STAMP_RESTS = 0.4;
const STAMP_LIFTS = 0.35;

/** From the cloud to the antenna, relative to the bot. */
const BOLT: readonly Point[] = [
  { x: 2, y: 17 },
  { x: -7, y: 27 },
  { x: 4, y: 30 },
  { x: -5, y: 40 },
  { x: 5, y: 43 },
  { x: -1, y: 58 },
];
const STAMP = { width: 50, height: 11 } as const;

export class FinalBlow {
  private kind: Finisher | null = null;
  private offset = 0;
  private time = 0;
  private landed = false;

  /** `onLanded` gets the offset of the desk. */
  constructor(private readonly onLanded: (kind: Finisher, offset: number) => void) {}

  get active(): boolean {
    return this.kind !== null;
  }

  /** `offset` is the one of the desk. */
  start(kind: Finisher, offset: number): void {
    this.kind = kind;
    this.offset = offset;
    this.time = 0;
    this.landed = false;
  }

  update(dt: number): void {
    const { kind } = this;
    if (!kind) return;
    this.time += dt;
    const { lands, over } = TIMING[kind];
    if (!this.landed && this.time >= lands) {
      this.landed = true;
      this.onLanded(kind, this.offset);
    }
    if (this.time >= over) this.kind = null;
  }

  draw(ctx: Ctx, calm: boolean): void {
    if (!this.kind) return;
    ctx.translate(this.offset + BOT_X, 0);
    if (this.kind === 'lightning') this.drawStorm(ctx, calm);
    else this.drawStamp(ctx);
    ctx.translate(-this.offset - BOT_X, 0);
  }

  private drawStorm(ctx: Ctx, calm: boolean): void {
    const { lands, over } = TIMING.lightning;
    const since = this.time - lands;
    const coming = Math.min(1, this.time / lands);
    const going = Math.max(0, (this.time - over + 0.25) / 0.25);
    const y = Math.round(9 - (1 - coming) * 22 - going * 22);
    if (since >= 0 && since < BOLT_FOR) {
      drawBolt(ctx, 3, INK);
      drawBolt(ctx, 1, since < 0.06 && !calm ? '#ffffff' : '#ffe08a');
    }
    for (const [grow, color] of [
      [1, INK],
      [0, '#5a6078'],
    ] as const) {
      for (const [x, top, width, height] of [
        [-20, 0, 40, 8],
        [-14, -5, 16, 8],
        [-2, -3, 15, 8],
      ] as const) {
        box(ctx, x - grow, y + top - grow, width + grow * 2, height + grow * 2, color);
      }
    }
    box(ctx, -12, y - 4, 10, 2, '#8a90a8');
    box(ctx, -18, y + 1, 12, 2, '#737a94');
  }

  private drawStamp(ctx: Ctx): void {
    const { lands, over } = TIMING.stamp;
    const since = this.time - lands;
    const floor = DESK_TOP - STAMP.height;
    const fallen = Math.min(1, this.time / lands) ** 3;
    const lifted = Math.max(0, (since - STAMP_RESTS) / STAMP_LIFTS) ** 2;
    if (since >= STAMP_RESTS && this.time < over) {
      // What it leaves behind fades by thinning out.
      const fading = Math.max(0, (this.time - over + 0.4) / 0.4);
      drawImprint(ctx, floor - 5, fading);
    }
    if (lifted >= 2) return;
    const y = Math.round(floor - (1 - fallen) * 90 - lifted * 90);
    const left = -STAMP.width / 2;
    box(ctx, -6, y - 27, 12, 28, INK);
    box(ctx, -9, y - 36, 18, 13, INK);
    box(ctx, -8, y - 35, 16, 11, '#a8703a');
    box(ctx, -7, y - 34, 5, 4, '#d9a35f');
    box(ctx, -5, y - 25, 10, 25, '#8a5529');
    box(ctx, -4, y - 25, 3, 25, '#c98d5e');
    box(ctx, left - 1, y - 1, STAMP.width + 2, STAMP.height + 2, INK);
    box(ctx, left, y, STAMP.width, STAMP.height - 3, '#c98d5e');
    box(ctx, left, y, STAMP.width, 1, '#e3ad7c');
    box(ctx, left, y + STAMP.height - 3, STAMP.width, 3, '#e02b3c');
  }
}

function drawBolt(ctx: Ctx, thickness: number, color: string): void {
  BOLT.slice(1).forEach((to, i) => {
    const from = BOLT[i] ?? to;
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    for (let step = 0; step <= steps; step++) {
      const x = Math.round(from.x + ((to.x - from.x) * step) / steps);
      const y = Math.round(from.y + ((to.y - from.y) * step) / steps);
      const inset = (thickness - 1) / 2;
      box(ctx, x - inset, y - inset, thickness + 1, thickness, color);
    }
  });
}

/** `DEADLINE` in a red frame. With `fading` from 0 to 1, more and more of it is gone. */
function drawImprint(ctx: Ctx, y: number, fading: number): void {
  if (fading >= 1) return;
  const text = 'DEADLINE';
  const width = smallTextWidth(text) + 8;
  const left = -Math.floor(width / 2);
  const shown = Math.round(13 * (1 - fading));
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, y - 1, width, shown);
  ctx.clip();
  box(ctx, left, y - 1, width, 13, '#fff8f0');
  box(ctx, left + 1, y, width - 2, 11, '#e02b3c');
  box(ctx, left + 2, y + 1, width - 4, 9, '#fff8f0');
  drawSmallText(ctx, text, left + 4, y + 3, '#e02b3c');
  ctx.restore();
}
