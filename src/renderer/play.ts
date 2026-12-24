import type { Desk } from './desk';
import { mirrored, plot, type Bitmap } from './props';
import { BOT_X, INK, box, type Ctx } from './stage';

const PLANE: readonly Bitmap[] = [
  ['ww..........', '.wwww.......', '..wwwwwww...', '...wwwwwwwww', '..sssssss...', '..ss........'],
  ['............', 'www.........', '.wwwwwww....', '..wwwwwwwwww', '..sssssss...', '.sss........'],
];
const PADDLE: Bitmap = ['.rrr.', 'rrrrr', 'rrrrr', 'rrrrr', '.rrr.', '..n..', '..n..'];

const PLANE_FOR = 1.7;
const BALL_FOR = 0.6;
/** Seconds between two games. */
const PAUSE = { least: 25, most: 60 } as const;
/** How often the ball crosses the net before someone misses it. */
const RALLY = { least: 6, most: 14 } as const;
/** From where the ball leaves, and where it arrives. */
const TABLE_Y = 62;

const between = (from: number, to: number): number => from + Math.random() * (to - from);

interface Flight {
  thing: 'plane' | 'ball';
  from: Desk;
  to: Desk;
  /** 0 to 1. */
  t: number;
  left: number;
}

/** What bots do between two prompts: paper planes, and table tennis when both have nothing to do. */
export class Play {
  private flight: Flight | null = null;
  private pause: number = PAUSE.least;

  /** `onLanded` gets where a plane came down. */
  constructor(
    private readonly onLanded: (x: number, y: number) => void,
    private readonly onBounce: () => void,
  ) {}

  get active(): boolean {
    return this.flight !== null;
  }

  update(dt: number, desks: readonly Desk[]): void {
    const { flight } = this;
    if (!flight) {
      this.pause -= dt;
      if (this.pause <= 0) this.begin(desks);
      return;
    }
    const { thing, from, to } = flight;
    const over = thing === 'ball' ? !(from.leisurely && to.leisurely) : !to.status;
    if (over) return this.stop();
    flight.t += dt / (thing === 'plane' ? PLANE_FOR : BALL_FOR);
    if (flight.t < 1) return;
    if (thing === 'plane') {
      const { x, y } = this.position(flight);
      this.onLanded(x, y);
      return this.stop();
    }
    this.onBounce();
    if (flight.left <= 1) return this.stop();
    this.flight = { thing, from: to, to: from, t: 0, left: flight.left - 1 };
  }

  private stop(): void {
    if (this.flight) this.flight.from.playing = this.flight.to.playing = false;
    this.flight = null;
    this.pause = between(PAUSE.least, PAUSE.most);
  }

  private begin(desks: readonly Desk[]): void {
    this.pause = between(PAUSE.least, PAUSE.most);
    // Nobody plays with someone who is waiting for you, or in trouble.
    const pairs = desks.slice(1).flatMap((desk, i) => {
      const neighbour = desks[i];
      return neighbour?.playful && desk.playful ? [[neighbour, desk] as const] : [];
    });
    const pair = pairs[Math.floor(Math.random() * pairs.length)];
    if (!pair) return;
    const [from, to] = Math.random() < 0.5 ? pair : ([pair[1], pair[0]] as const);
    const ball = from.leisurely && to.leisurely;
    const left = Math.round(between(RALLY.least, RALLY.most));
    this.flight = { thing: ball ? 'ball' : 'plane', from, to, t: 0, left };
    from.playing = to.playing = true;
  }

  /** The side of a bot that faces the other one. */
  private side(desk: Desk, other: Desk): number {
    return desk.offset + BOT_X + (other.offset < desk.offset ? -23 : 23);
  }

  private position({ thing, from, to, t }: Flight): { x: number; y: number } {
    const start = this.side(from, to);
    const x = start + (this.side(to, from) - start) * t;
    if (thing === 'ball') return { x, y: TABLE_Y - Math.sin(Math.PI * t) * 20 };
    // It climbs, sails, and comes down on the desk.
    return { x, y: 50 - Math.sin(Math.PI * Math.min(1, t * 1.2)) * 14 + t * t * 20 + Math.sin(t * 14) };
  }

  draw(ctx: Ctx, time: number): void {
    const { flight } = this;
    if (!flight) return;
    const { x, y } = this.position(flight);
    if (flight.thing === 'plane') {
      const art = PLANE[Math.floor(time * 5) % PLANE.length] ?? [];
      const back = flight.to.offset < flight.from.offset;
      plot(ctx, back ? mirrored(art) : art, { w: '#ffffff', s: '#c4c9d8' }, x, y);
      return;
    }
    for (const [desk, other, hits] of [
      [flight.from, flight.to, flight.t < 0.2],
      [flight.to, flight.from, flight.t > 0.85],
    ] as const) {
      const lean = hits ? 2 : 0;
      const at = this.side(desk, other) + (other.offset < desk.offset ? 3 - lean : lean - 3);
      plot(ctx, PADDLE, { r: '#e02b3c', n: '#c98d5e' }, at, TABLE_Y + 3 - lean);
    }
    box(ctx, Math.round(x) - 2, Math.round(y) - 1, 5, 3, INK);
    box(ctx, Math.round(x) - 1, Math.round(y) - 2, 3, 5, INK);
    box(ctx, Math.round(x) - 1, Math.round(y) - 1, 3, 3, '#ffffff');
  }
}
