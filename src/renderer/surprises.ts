import type { Text } from '../shared/strings';
import { drawSmallText } from './font';
import { plot, type Bitmap } from './props';
import { GROUND, INK, box, darken, drawShadow, type Ctx } from './stage';

/** Little troubles of an office. They change nothing about your sessions, and a click ends them. */

const SURPRISES = ['printer', 'blackout', 'standup'] as const;
export type Surprise = (typeof SURPRISES)[number];

const REMARKS: Record<Surprise, Text> = {
  printer: 'Paper jam!',
  blackout: 'Who hit the switch?',
  standup: 'Standup time!',
};
/** Seconds until it is over by itself. */
const LASTS: Record<Surprise, number> = { printer: 40, blackout: 20, standup: 25 };
/** Seconds of work between two of them. */
const PAUSE = { least: 20 * 60, most: 45 * 60 } as const;
/** How long the thing stands there after it is over. */
const LEAVING = 1.2;
/** The least room it needs between the dev and the desks. */
const ROOM = 60;
/** How far left of the desks it stands. */
const PLACE = 24;

export interface Circumstances {
  /** Where the desks begin, and how much room there is in front of them. */
  desksFrom: number;
  free: number;
  /** Somebody works, and nobody waits for you. */
  carefree: boolean;
}

interface Effects {
  /** One of the bots says something about it. */
  remark(text: Text): void;
  /** `x` and `y` are where the thing stands. */
  solved(kind: Surprise, x: number, y: number): void;
}

export class Surprises {
  /** What is going on, and since how many seconds. */
  private now: { kind: Surprise; time: number; over: number | null } | null = null;
  private pause = draw();
  private x = 0;

  constructor(private readonly effects: Effects) {}

  /** What has gone wrong and is not over yet. */
  get kind(): Surprise | null {
    return this.now && this.now.over === null ? this.now.kind : null;
  }

  get active(): boolean {
    return this.now !== null;
  }

  update(dt: number, { desksFrom, free, carefree }: Circumstances): void {
    this.x = desksFrom - PLACE;
    const { now } = this;
    if (!now) {
      if (!carefree) return;
      this.pause -= dt;
      if (this.pause > 0) return;
      this.pause = draw();
      if (free >= ROOM) this.start(SURPRISES[Math.floor(Math.random() * SURPRISES.length)] ?? 'printer');
      return;
    }
    now.time += dt;
    if (now.over !== null) {
      now.over += dt;
      if (now.over > LEAVING) this.now = null;
    } else if (now.time > LASTS[now.kind] || !carefree) {
      now.over = 0;
    }
  }

  start(kind: Surprise): void {
    this.now = { kind, time: 0, over: null };
    this.effects.remark(REMARKS[kind]);
  }

  /** Whether there is something to fix at this point. Fixes it. */
  fix(x: number, y: number): boolean {
    const { now } = this;
    if (!now || now.over !== null || Math.abs(x - this.x) > 17 || y < GROUND - 40) return false;
    now.over = 0;
    this.effects.solved(now.kind, this.x, GROUND - 14);
    return true;
  }

  /** Everything that is drawn so far gets dark while the power is out. */
  dim(ctx: Ctx, width: number, height: number): void {
    if (this.kind === 'blackout') darken(ctx, width, height);
  }

  draw(ctx: Ctx, calm: boolean): void {
    const { now, x } = this;
    if (!now) return;
    const solved = now.over !== null;
    const lit = calm || Math.floor(now.time * 2) % 2 === 0;
    drawShadow(ctx, Math.round(x) - 14, 28);
    if (now.kind === 'printer') drawPrinter(ctx, x, solved, lit, solved || calm ? 0 : now.time);
    else if (now.kind === 'blackout') drawFuseBox(ctx, x, solved, lit);
    else drawWhiteboard(ctx, x, now.time);
  }
}

const draw = (): number => PAUSE.least + Math.random() * (PAUSE.most - PAUSE.least);

const PRINTER: Bitmap = [
  '.....wwwwwwwwwwwww.....',
  '.....wwsswsswsswww.....',
  '.....wwwwwwwwwwwww.....',
  '.ggggggggggggggggggggg.',
  'glllllllllllllllllllllg',
  'gllllllllllllllllllblbg',
  'ggggggggggggggggggggggg',
  'ghhhhhhhhhhhhhhhhhhhhhg',
  'ghhkkkkkkkkkkkkkkkkkhhg',
  'ghhhhhhhhhhhhhhhhhhhhhg',
  'ggggggggggggggggggggggg',
  '.ddddddddddddddddddddd.',
  '.ddddddddddddddddddddd.',
  '.dd.................dd.',
];
/** What sticks out in front when it is stuck. */
const CRUMPLED: Bitmap = ['wwswwsww.', '.wwswwsww', 'wswwwsww.', '.wwsww...'];

function drawPrinter(ctx: Ctx, x: number, solved: boolean, lit: boolean, shaking: number): void {
  const jolt = Math.floor(shaking * 9) % 6 === 0 ? 1 : 0;
  const lamp = solved ? '#3fc979' : lit ? '#ff5a5f' : '#7a2630';
  const palette = {
    w: '#ffffff',
    s: '#b9bfd0',
    g: '#6b7088',
    l: '#c9cede',
    h: '#a4aabf',
    k: '#2a2636',
    d: '#4a4f66',
    b: lamp,
  };
  plot(ctx, PRINTER, palette, x + jolt, GROUND - 8);
  if (!solved) plot(ctx, CRUMPLED, palette, x + jolt - 1, GROUND - 5);
}

function drawFuseBox(ctx: Ctx, x: number, solved: boolean, lit: boolean): void {
  const left = Math.round(x) - 8;
  box(ctx, left + 5, GROUND - 12, 6, 12, INK);
  box(ctx, left + 6, GROUND - 12, 4, 12, '#6b7088');
  box(ctx, left - 1, GROUND - 37, 18, 27, INK);
  box(ctx, left, GROUND - 36, 16, 25, '#a4aabf');
  box(ctx, left, GROUND - 36, 16, 1, '#d8dcea');
  box(ctx, left + 5, GROUND - 32, 6, 14, INK);
  // The switch is down while the power is out.
  box(ctx, left + 6, solved ? GROUND - 31 : GROUND - 24, 4, 5, '#ffd166');
  box(ctx, left + 6, GROUND - 15, 4, 3, INK);
  box(ctx, left + 6, GROUND - 15, 4, 2, solved ? '#3fc979' : lit ? '#ff5a5f' : '#7a2630');
}

function drawWhiteboard(ctx: Ctx, x: number, time: number): void {
  const left = Math.round(x) - 17;
  const top = GROUND - 40;
  box(ctx, left + 3, top + 26, 3, 14, INK);
  box(ctx, left + 28, top + 26, 3, 14, INK);
  box(ctx, left - 1, top - 1, 36, 29, INK);
  box(ctx, left, top, 34, 27, '#8f5d3c');
  box(ctx, left + 1, top + 1, 32, 25, '#ffffff');
  drawSmallText(ctx, 'STANDUP', left + 3, top + 3, '#e02b3c');
  // More and more notes, one line after the other.
  const written = Math.min(3 * 24, Math.floor(time * 6));
  for (let line = 0; line < 3; line++) {
    const length = Math.min(24, Math.max(0, written - line * 24));
    if (length > 0) box(ctx, left + 5, top + 12 + line * 4, length, 1, ['#2a78d6', '#3fa06a', '#5a6078'][line] ?? INK);
  }
}
