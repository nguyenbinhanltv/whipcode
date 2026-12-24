import {
  MAX_LABEL_LENGTH,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  type Agent,
  type OverlayEvent,
} from '../shared/types';
import { AgentBoard, type BaseState } from './agents';
import type { Sfx } from './audio';
import { drawOutlinedText, drawSmallText, drawText, smallTextWidth, textWidth } from './font';
import { Particles } from './particles';
import {
  BOT_COLORS,
  BOT_LAYOUT,
  WHIP_ANCHORS,
  type BotAnimation,
  type DevAnimation,
  type SpriteSheet,
} from './sprites';

interface Point {
  x: number;
  y: number;
}
/** Points the lash passes through, from the hand to the tip. */
type Lash = readonly Point[];

const INK = '#1d1a26';
const GROUND = 96;

const DEV_POS: Point = { x: 0, y: GROUND - 57 };
const BOT_X = 124;
const DESK_TOP = 79;
const BOT_POS: Point = { x: BOT_X - 28, y: DESK_TOP - 40 };
const STRIKE: Point = { x: 101, y: 62 };

// Whip timeline, in seconds of scene time (hitstop is extra).
const WINDUP = 0.14;
const WINDUP_COMBO = 0.05;
const SWING = 0.06;
const CRACK_HOLD = 0.12;
const RECOVER = 0.32;
const HITSTOP = 0.075;
const FLASH_ARC = 0.11;
const SHAKE = 0.24;
const PANIC = 0.55;
const OVERDRIVE = 3;

const COMBO_RESET = 4;
const OVERCLOCK_AT = 5;

const NAP_AFTER = 20;

const WORK_LABELS = ['Thinking...', 'Editing...', 'Running...'] as const;
const WORK_LABEL_FOR = 2.6;

const KEYS = { x: 108, y: 82, columns: 11, rows: 2 };

/** Owns all scene state. `update` advances time, `draw` paints one frame. */
export class Scene {
  private readonly particles = new Particles();

  private readonly board = new AgentBoard();
  /** The agent drawn last frame, to notice when another one takes over. */
  private agent: Agent = 'claude';

  /** Scene time of the current whip, or null when the dev is resting. */
  private whipTime: number | null = null;
  private windup = WINDUP;
  private cracked = false;
  private queuedWhip = false;
  private hitstop = 0;
  private shake = 0;
  private arc = 0;
  private panic = 0;
  private overdrive = 0;

  private combo = 0;
  private sinceWhip = Number.POSITIVE_INFINITY;

  private time = 0;
  private botTime = 0;
  private emit = 0;
  private lastKeyFrame = -1;
  private litKeys: { column: number; row: number; left: number }[] = [];

  constructor(
    private readonly dev: SpriteSheet<DevAnimation>,
    private readonly bots: Record<Agent, SpriteSheet<BotAnimation>>,
    private readonly sfx: Sfx,
  ) {}

  /** Frames per second worth drawing right now; a resting scene needs very few. */
  get frameRate(): number {
    if (this.whipTime !== null || this.panic > 0 || this.shake > 0 || this.hitstop > 0) return 60;
    const { state } = this.board.current;
    if (state === 'done') return 60;
    if (state === 'working' || this.overdrive > 0 || this.particles.count > 0) return 30;
    return 12;
  }

  handle(event: OverlayEvent): void {
    if (event.state === 'whip') this.whip();
    else this.enter(event, event.state);
  }

  whip(): void {
    this.combo += 1;
    this.sinceWhip = 0;
    // A whip already in the air finishes first, so fast clicking always lands cracks.
    if (this.whipTime !== null && !this.cracked) this.queuedWhip = true;
    else this.startWhip();
  }

  private startWhip(): void {
    this.queuedWhip = false;
    this.whipTime = 0;
    this.cracked = false;
    this.windup = this.combo > 1 ? WINDUP_COMBO : WINDUP;
    this.sfx.swoosh(this.windup + SWING);
  }

  private enter(event: OverlayEvent, state: BaseState): void {
    const shown = this.board.report(event, state, event.label ?? null);
    this.particles.clearSnores();
    this.followBoard();
    if (state === 'done') {
      this.sfx.done();
      // Someone else is still busy: celebrate in the finisher's colours without a costume change.
      const { body, light } = BOT_COLORS[event.agent];
      if (shown) this.particles.confetti(BOT_X, 46, 45);
      else this.particles.confetti(BOT_X, 46, 24, [body, light, '#ffffff']);
    } else if (state === 'error' && shown) {
      this.sfx.error();
      this.particles.soot(BOT_X, 42, 9);
    }
  }

  /** Swaps the costume, with a small pop, when the board picks another agent. */
  private followBoard(): void {
    const { agent } = this.board.current;
    if (agent === this.agent) return;
    this.agent = agent;
    const { body, light } = BOT_COLORS[agent];
    this.particles.confetti(BOT_X, 58, 14, [body, light]);
  }

  // -- Simulation -----------------------------------------------------------

  update(dt: number): void {
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }
    this.time += dt;
    this.board.update(dt);
    this.followBoard();
    this.updateWhip(dt);
    this.updateBot(dt);
    this.particles.update(dt);
  }

  private updateWhip(dt: number): void {
    this.sinceWhip += dt;
    if (this.sinceWhip > COMBO_RESET) this.combo = 0;
    this.shake = Math.max(0, this.shake - dt);
    this.arc = Math.max(0, this.arc - dt);
    if (this.whipTime === null) return;

    this.whipTime += dt;
    const impact = this.windup + SWING;
    if (!this.cracked && this.whipTime >= impact) {
      this.whipTime = impact;
      this.strike();
    } else if (this.cracked && this.queuedWhip && this.whipTime > impact + CRACK_HOLD * 0.5) {
      this.startWhip();
    } else if (this.whipTime > impact + CRACK_HOLD + RECOVER) {
      this.whipTime = null;
    }
  }

  private strike(): void {
    this.cracked = true;
    this.hitstop = HITSTOP;
    this.shake = SHAKE;
    this.arc = FLASH_ARC;
    this.panic = PANIC;
    this.overdrive = OVERDRIVE;
    this.botTime = 0;
    this.particles.clearSnores();
    this.sfx.crack(Math.min(1, this.combo / OVERCLOCK_AT));
    this.particles.dust(STRIKE.x, STRIKE.y + 2, 10);
    this.particles.dust(STRIKE.x - 6, GROUND - 2, 12);
    this.particles.sweat(BOT_X, 50, 8);
  }

  private updateBot(dt: number): void {
    const wasPanicking = this.panic > 0;
    this.panic = Math.max(0, this.panic - dt);
    if (!wasPanicking) this.overdrive = Math.max(0, this.overdrive - dt);

    const typing = this.botAnimation === 'type';
    const speed = typing && this.overdrive > 0 ? 2 : 1;
    this.botTime += dt * speed;
    this.litKeys = this.litKeys.filter((key) => (key.left -= dt) > 0);
    if (typing) this.pressKeys();
    this.emitAmbient(dt * speed);
  }

  /** Lights a key under whichever hand just landed. */
  private pressKeys(): void {
    const frame = Math.floor(this.botTime * BOT_LAYOUT.animations.type.fps);
    if (frame === this.lastKeyFrame) return;
    this.lastKeyFrame = frame;
    const half = Math.floor(KEYS.columns / 2);
    const column = Math.floor(Math.random() * half) + (frame % 2 === 0 ? half + 1 : 0);
    this.litKeys.push({ column, row: Math.floor(Math.random() * KEYS.rows), left: 0.09 });
    if (Math.random() < 0.35) this.particles.sparks(KEYS.x + column * 3, KEYS.y, 1);
  }

  /** Slow, state-dependent emitters. `emit` counts down to the next puff. */
  private emitAmbient(dt: number): void {
    this.emit -= dt;
    if (this.emit > 0) return;
    this.emit = 0.3;
    switch (this.botAnimation) {
      case 'type':
        if (this.overclocked || this.overdrive > 0 || Math.random() < 0.4) {
          this.particles.steam(BOT_X + (Math.random() < 0.5 ? -15 : 15), 52);
        }
        if (this.overdrive > 0) this.particles.sweat(BOT_X, 54, 1);
        break;
      case 'nap':
        this.emit = 1.1;
        this.particles.snore(BOT_X + 12, 40, Math.floor(this.time) % 2 === 0);
        break;
      case 'cheer':
        this.particles.confetti(BOT_X, 44, 5);
        break;
      case 'dizzy':
        this.emit = 0.16;
        this.particles.soot(BOT_X, 40);
        break;
      case 'idle':
      case 'panic':
        break;
    }
  }

  private get overclocked(): boolean {
    return this.combo >= OVERCLOCK_AT;
  }

  private get botAnimation(): BotAnimation {
    if (this.panic > 0) return 'panic';
    if (this.overdrive > 0) return 'type';
    const { state, label, age } = this.board.current;
    switch (state) {
      case 'working':
        return 'type';
      case 'done':
        return 'cheer';
      case 'error':
        return 'dizzy';
      case 'idle':
        // A label such as "Need input!" means the bot is waiting on you, not sleeping.
        return label === null && Math.min(age, this.sinceWhip) > NAP_AFTER
          ? 'nap'
          : 'idle';
    }
  }

  private get bubbleText(): string | null {
    if (this.panic > 0) return null;
    const { state, label } = this.board.current;
    if (label) return label;
    if (state === 'working') {
      return WORK_LABELS[Math.floor(this.time / WORK_LABEL_FOR) % WORK_LABELS.length] ?? null;
    }
    return this.overdrive > 0 ? 'On it!!' : null;
  }

  // -- Drawing --------------------------------------------------------------

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, SCENE_WIDTH, SCENE_HEIGHT);
    if (this.shake > 0 && this.hitstop <= 0) {
      const power = Math.ceil((this.shake / SHAKE) * (this.overclocked ? 4 : 3));
      const jolt = (): number => Math.round((Math.random() * 2 - 1) * power);
      ctx.translate(jolt(), jolt());
    }

    const lash = this.lashCurve();
    // The lash stays behind the dev's head until it has swung past it.
    const lashBehind = this.whipTime !== null && this.whipTime < this.windup + SWING / 2;
    this.drawShadows(ctx);
    if (lashBehind) drawLash(ctx, lash);
    this.dev.draw(ctx, this.devAnimation, this.time, DEV_POS.x, DEV_POS.y);
    this.drawDesk(ctx);
    this.drawBot(ctx);
    if (!lashBehind) drawLash(ctx, lash);
    if (this.arc > 0) drawFlashArc(ctx, this.arc / FLASH_ARC);
    this.particles.draw(ctx);
    this.drawBubble(ctx);
    // The HUD sits near the edge, so the shake would push it out of the window.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawCombo(ctx);
  }

  private get devAnimation(): DevAnimation {
    if (this.whipTime === null) return 'idle';
    if (this.whipTime < this.windup) return 'windup';
    return this.whipTime <= this.windup + SWING + CRACK_HOLD ? 'crack' : 'recover';
  }

  private lashCurve(): Lash {
    // The dev's hand snaps between frames, so the lash has to start where the hand is now.
    const anchor = WHIP_ANCHORS[this.devAnimation];
    return [{ x: DEV_POS.x + anchor.x, y: DEV_POS.y + anchor.y }, ...this.lashShape()];
  }

  /** Everything after the hand, easing between key poses given in scene pixels. */
  private lashShape(): Lash {
    const sway = Math.sin(this.time * 1.8);
    // Trails along the floor and ends in a loose coil.
    const rest = pose([47, 93], [59, 95], [72, 94], [83, 91], [81, 84 + sway * 0.5], [73 + sway, 87]);
    if (this.whipTime === null) return rest;

    const back = pose([39, 29], [25, 21], [9, 24], [2, 38], [5, 54], [1, 68]);
    const over = pose([60, 52], [59, 32], [72, 18], [92, 17], [108, 28], [112, 44]);
    const ripple = Math.sin(this.whipTime * 70) * 3;
    // Longer than the gap, so it wraps past the bot instead of just touching it.
    const out = pose(
      [73, 68 + ripple],
      [87, 69 - ripple],
      [STRIKE.x, 71],
      [118, 74],
      [137, 73 + ripple / 2],
      [151, 63 - ripple],
    );
    const fall = pose([64, 91], [77, 94], [89, 90], [102, 94], [115, 91], [127, 94]);

    let t = this.whipTime;
    if (t < this.windup) return mix(rest, back, easeOut(t / this.windup));
    t -= this.windup;
    if (t < SWING / 2) return mix(back, over, t / (SWING / 2));
    if (t < SWING) return mix(over, out, t / (SWING / 2) - 1);
    t -= SWING;
    if (t < CRACK_HOLD) return out;
    t = (t - CRACK_HOLD) / RECOVER;
    return t < 0.5 ? mix(out, fall, easeOut(t * 2)) : mix(fall, rest, t * 2 - 1);
  }

  private drawShadows(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(20, 16, 30, 0.28)';
    ctx.fillRect(11, GROUND, 32, 2);
    ctx.fillRect(15, GROUND + 2, 24, 1);
    ctx.fillRect(94, GROUND, 60, 2);
    ctx.fillRect(100, GROUND + 2, 48, 1);
  }

  private drawDesk(ctx: CanvasRenderingContext2D): void {
    const box = (x: number, y: number, w: number, h: number, color: string): void => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    box(93, DESK_TOP - 1, 62, 13, INK);
    box(95, 90, 7, 7, INK);
    box(146, 90, 7, 7, INK);
    box(96, 90, 5, 6, '#6b4630');
    box(147, 90, 5, 6, '#6b4630');
    box(94, DESK_TOP, 60, 9, '#c98d5e');
    box(94, DESK_TOP, 60, 1, '#e3ad7c');
    box(94, 88, 60, 3, '#8f5d3c');

    // Name plate hanging between the desk legs.
    const name = this.agent.toUpperCase();
    const plate = smallTextWidth(name) + 6;
    const left = BOT_X - Math.floor(plate / 2);
    box(left - 1, 88, plate + 2, 10, INK);
    box(left, 89, plate, 8, BOT_COLORS[this.agent].body);
    box(left, 96, plate, 1, BOT_COLORS[this.agent].dark);
    drawSmallText(ctx, name, left + 3, 90, '#ffffff');

    const width = KEYS.columns * 3 + 1;
    box(KEYS.x - 2, KEYS.y - 2, width + 2, KEYS.rows * 3 + 3, INK);
    box(KEYS.x - 1, KEYS.y - 1, width, KEYS.rows * 3 + 1, '#5a6078');
    for (let row = 0; row < KEYS.rows; row++) {
      for (let column = 0; column < KEYS.columns; column++) {
        const lit = this.litKeys.some((key) => key.column === column && key.row === row);
        box(KEYS.x + column * 3, KEYS.y + row * 3, 2, 2, lit ? '#ffe08a' : '#d8dcea');
      }
    }
  }

  private drawBot(ctx: CanvasRenderingContext2D): void {
    const animation = this.botAnimation;
    let y = BOT_POS.y;
    if (animation === 'panic') {
      const progress = 1 - this.panic / PANIC;
      y -= Math.round(Math.sin(Math.min(1, progress * 1.25) * Math.PI) * 13);
    } else if (animation === 'cheer') {
      y -= Math.round(Math.abs(Math.sin(this.board.current.age * 6)) * 5);
    }
    const flash = this.hitstop > 0 ? '#ffffff' : undefined;
    this.bots[this.agent].draw(ctx, animation, this.botTime, BOT_POS.x, y, flash);
  }

  private drawBubble(ctx: CanvasRenderingContext2D): void {
    const text = this.bubbleText?.slice(0, MAX_LABEL_LENGTH);
    if (!text) return;
    const width = textWidth(text) + 8;
    const x = Math.min(SCENE_WIDTH - 3 - width, Math.round(BOT_X - width / 2));
    const y = 23 + (Math.floor(this.time * 2) % 2);
    const tail = BOT_X - 2;
    ctx.fillStyle = INK;
    ctx.fillRect(x, y - 1, width, 14);
    ctx.fillRect(x - 1, y, width + 2, 12);
    ctx.fillRect(tail - 1, y + 13, 6, 1);
    ctx.fillRect(tail, y + 14, 4, 1);
    ctx.fillRect(tail + 1, y + 15, 2, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, width, 12);
    ctx.fillRect(tail, y + 12, 4, 2);
    ctx.fillRect(tail + 1, y + 14, 2, 1);

    // Trailing dots tick over while the bubble keeps its width.
    const stem = text.replace(/\.+$/, '');
    const dots = text.length - stem.length;
    const shown = dots > 0 ? 1 + (Math.floor(this.time * 3) % dots) : 0;
    drawText(ctx, stem + '.'.repeat(shown), x + 4, y + 2, INK);
  }

  private drawCombo(ctx: CanvasRenderingContext2D): void {
    if (this.combo < 2) return;
    const pop = this.sinceWhip < 0.1 ? -1 : 0;
    const x = 4;
    const y = 15 + pop;
    if (this.overclocked) {
      const color = Math.floor(this.time * 10) % 2 === 0 ? '#ffd166' : '#ff6b4a';
      drawOutlinedText(ctx, 'OVERCLOCKED!', x, y, color, INK);
      drawOutlinedText(ctx, `x${this.combo}`, x, y + 10, '#ffffff', INK);
    } else {
      drawOutlinedText(ctx, `Combo x${this.combo}!`, x, y, '#ffd166', INK);
    }
    // Time left before the combo drops.
    const left = Math.round(30 * (1 - this.sinceWhip / COMBO_RESET));
    const barY = this.overclocked ? y + 13 : y + 10;
    const barX = this.overclocked ? x + 6 * String(this.combo).length + 9 : x;
    ctx.fillStyle = INK;
    ctx.fillRect(barX - 1, barY - 1, 32, 3);
    ctx.fillStyle = '#ff6b4a';
    ctx.fillRect(barX, barY, Math.max(0, left), 1);
  }
}

// -- Whip geometry ------------------------------------------------------------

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
  const steps = 32;
  for (let i = 0; i + 1 < lash.length; i++) {
    const b = lash[i] as Point;
    const c = lash[i + 1] as Point;
    const a = lash[i - 1] ?? b;
    const d = lash[i + 2] ?? c;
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

function drawLash(ctx: CanvasRenderingContext2D, lash: Lash): void {
  const pixels = tracePixels(lash);
  const thick = pixels.length * 0.4;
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
function drawFlashArc(ctx: CanvasRenderingContext2D, strength: number): void {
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
