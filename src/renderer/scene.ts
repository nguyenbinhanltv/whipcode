import {
  MAX_LABEL_LENGTH,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  type OverlayEvent,
  type WhipperState,
} from '../shared/types';
import type { Sfx } from './audio';
import { drawOutlinedText, drawText, textWidth } from './font';
import { Particles } from './particles';
import {
  WHIP_ANCHORS,
  type ClaudeAnimation,
  type DevAnimation,
  type SpriteSheet,
} from './sprites';

type BaseState = Exclude<WhipperState, 'whip'>;
interface Point {
  x: number;
  y: number;
}
type Curve = readonly [Point, Point, Point, Point];

const INK = '#1d1a26';
const GROUND = 96;

const DEV_POS: Point = { x: 0, y: GROUND - 57 };
const CLAUDE_X = 124;
const DESK_TOP = 79;
const CLAUDE_POS: Point = { x: CLAUDE_X - 28, y: DESK_TOP - 40 };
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
const DONE_FOR = 5;
const ERROR_FOR = 4;
/** Give up on `working` when no hook has reported in for this long. */
const WORKING_STALE_AFTER = 15 * 60;

const WORK_LABELS = ['Thinking...', 'Editing...', 'Running...'] as const;
const WORK_LABEL_FOR = 2.6;

const KEYS = { x: 108, y: 82, columns: 11, rows: 2 };

/** Owns all scene state. `update` advances time, `draw` paints one frame. */
export class Scene {
  private readonly particles = new Particles();

  private base: BaseState = 'idle';
  private label: string | null = null;
  private baseTime = 0;
  /** What to go back to when an error clears. */
  private afterError: BaseState = 'idle';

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
  private claudeTime = 0;
  private emit = 0;
  private lastKeyFrame = -1;
  private litKeys: { column: number; row: number; left: number }[] = [];

  constructor(
    private readonly dev: SpriteSheet<DevAnimation>,
    private readonly claude: SpriteSheet<ClaudeAnimation>,
    private readonly sfx: Sfx,
  ) {}

  /** Frames per second worth drawing right now; a resting scene needs very few. */
  get frameRate(): number {
    if (this.whipTime !== null || this.panic > 0 || this.shake > 0 || this.hitstop > 0) return 60;
    if (this.base === 'done') return 60;
    if (this.base === 'working' || this.overdrive > 0 || this.particles.count > 0) return 30;
    return 12;
  }

  handle(event: OverlayEvent): void {
    if (event.state === 'whip') this.whip();
    else this.enter(event.state, event.label ?? null);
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

  private enter(state: BaseState, label: string | null): void {
    const changed = state !== this.base;
    if (state === 'error' && this.base !== 'error') {
      this.afterError = this.base === 'working' ? 'working' : 'idle';
    }
    this.base = state;
    this.label = label;
    this.baseTime = 0;
    this.particles.clearSnores();
    if (state === 'done') {
      this.sfx.done();
      this.particles.confetti(CLAUDE_X, 46, 45);
    } else if (state === 'error') {
      this.sfx.error();
      this.particles.soot(CLAUDE_X, 42, 9);
    } else if (changed) {
      this.emit = 0;
    }
  }

  // -- Simulation -----------------------------------------------------------

  update(dt: number): void {
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }
    this.time += dt;
    this.updateBase(dt);
    this.updateWhip(dt);
    this.updateClaude(dt);
    this.particles.update(dt);
  }

  private updateBase(dt: number): void {
    this.baseTime += dt;
    if (this.base === 'done' && this.baseTime > DONE_FOR) this.enter('idle', null);
    else if (this.base === 'error' && this.baseTime > ERROR_FOR) this.enter(this.afterError, null);
    else if (this.base === 'working' && this.baseTime > WORKING_STALE_AFTER) {
      this.enter('idle', null);
    }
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
    this.claudeTime = 0;
    this.particles.clearSnores();
    this.sfx.crack(Math.min(1, this.combo / OVERCLOCK_AT));
    this.particles.dust(STRIKE.x, STRIKE.y + 2, 10);
    this.particles.dust(STRIKE.x - 6, GROUND - 2, 12);
    this.particles.sweat(CLAUDE_X, 50, 8);
  }

  private updateClaude(dt: number): void {
    const wasPanicking = this.panic > 0;
    this.panic = Math.max(0, this.panic - dt);
    if (!wasPanicking) this.overdrive = Math.max(0, this.overdrive - dt);

    const typing = this.claudeAnimation === 'type';
    const speed = typing && this.overdrive > 0 ? 2 : 1;
    this.claudeTime += dt * speed;
    this.litKeys = this.litKeys.filter((key) => (key.left -= dt) > 0);
    if (typing) this.pressKeys();
    this.emitAmbient(dt * speed);
  }

  /** Lights a key under whichever hand just landed. */
  private pressKeys(): void {
    const frame = Math.floor(this.claudeTime * this.claude.layout.animations.type.fps);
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
    switch (this.claudeAnimation) {
      case 'type':
        if (this.overclocked || this.overdrive > 0 || Math.random() < 0.4) {
          this.particles.steam(CLAUDE_X + (Math.random() < 0.5 ? -15 : 15), 52);
        }
        if (this.overdrive > 0) this.particles.sweat(CLAUDE_X, 54, 1);
        break;
      case 'nap':
        this.emit = 1.1;
        this.particles.snore(CLAUDE_X + 12, 40, Math.floor(this.time) % 2 === 0);
        break;
      case 'cheer':
        this.particles.confetti(CLAUDE_X, 44, 5);
        break;
      case 'dizzy':
        this.emit = 0.16;
        this.particles.soot(CLAUDE_X, 40);
        break;
      case 'idle':
      case 'panic':
        break;
    }
  }

  private get overclocked(): boolean {
    return this.combo >= OVERCLOCK_AT;
  }

  private get claudeAnimation(): ClaudeAnimation {
    if (this.panic > 0) return 'panic';
    if (this.overdrive > 0) return 'type';
    switch (this.base) {
      case 'working':
        return 'type';
      case 'done':
        return 'cheer';
      case 'error':
        return 'dizzy';
      case 'idle':
        // A label such as "Need input!" means Claude is waiting on you, not sleeping.
        return this.label === null && Math.min(this.baseTime, this.sinceWhip) > NAP_AFTER
          ? 'nap'
          : 'idle';
    }
  }

  private get bubbleText(): string | null {
    if (this.panic > 0) return null;
    if (this.label) return this.label;
    if (this.base === 'working') {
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
    // While wound up, the lash hangs behind the dev's head.
    const lashBehind = this.whipTime !== null && this.whipTime < this.windup;
    this.drawShadows(ctx);
    if (lashBehind) drawLash(ctx, lash);
    this.dev.draw(ctx, this.devAnimation, this.time, DEV_POS.x, DEV_POS.y);
    this.drawDesk(ctx);
    this.drawClaude(ctx);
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

  /** The lash is a Bezier curve whose control points ease between key poses. */
  private lashCurve(): Curve {
    const [, a, b, c] = this.lashShape();
    // The dev's hand snaps between frames, so the lash has to start where the hand is now.
    const [hand] = lashPose(this.devAnimation, [0, 0], [0, 0], [0, 0]);
    return [hand, a, b, c];
  }

  private lashShape(): Curve {
    const sway = Math.sin(this.time * 1.8);
    const rest = lashPose('idle', [2, 11], [16, 12], [21 + sway, 5]);
    if (this.whipTime === null) return rest;

    const back = lashPose('windup', [-14, -22], [-40, -14], [-42, 22]);
    const over = lashPose('crack', [-8, -40], [26, -48], [36, -20]);
    const ripple = Math.sin(this.whipTime * 70) * 3;
    const out = lashPose(
      'crack',
      [14, -7 + ripple],
      [28, 5 - ripple],
      [STRIKE.x - DEV_POS.x - WHIP_ANCHORS.crack.x, STRIKE.y - DEV_POS.y - WHIP_ANCHORS.crack.y],
    );
    const fall = lashPose('recover', [12, 2], [22, 15], [36, 11]);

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

  private drawClaude(ctx: CanvasRenderingContext2D): void {
    const animation = this.claudeAnimation;
    let y = CLAUDE_POS.y;
    if (animation === 'panic') {
      const progress = 1 - this.panic / PANIC;
      y -= Math.round(Math.sin(Math.min(1, progress * 1.25) * Math.PI) * 13);
    } else if (animation === 'cheer') {
      y -= Math.round(Math.abs(Math.sin(this.baseTime * 6)) * 5);
    }
    const flash = this.hitstop > 0 ? '#ffffff' : undefined;
    this.claude.draw(ctx, animation, this.claudeTime, CLAUDE_POS.x, y, flash);
  }

  private drawBubble(ctx: CanvasRenderingContext2D): void {
    const text = this.bubbleText?.slice(0, MAX_LABEL_LENGTH);
    if (!text) return;
    const width = textWidth(text) + 8;
    const x = Math.min(SCENE_WIDTH - 3 - width, Math.round(CLAUDE_X - width / 2));
    const y = 23 + (Math.floor(this.time * 2) % 2);
    const tail = CLAUDE_X - 2;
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

type Offset = readonly [number, number];

/** A curve that starts at the hand for `animation`; the rest are offsets from it. */
function lashPose(animation: DevAnimation, a: Offset, b: Offset, c: Offset): Curve {
  const anchor = WHIP_ANCHORS[animation];
  const x = DEV_POS.x + anchor.x;
  const y = DEV_POS.y + anchor.y;
  const at = ([dx, dy]: Offset): Point => ({ x: x + dx, y: y + dy });
  return [{ x, y }, at(a), at(b), at(c)];
}

const easeOut = (t: number): number => 1 - (1 - t) ** 2;

function mix(from: Curve, to: Curve, t: number): Curve {
  const lerp = (i: 0 | 1 | 2 | 3): Point => ({
    x: from[i].x + (to[i].x - from[i].x) * t,
    y: from[i].y + (to[i].y - from[i].y) * t,
  });
  return [lerp(0), lerp(1), lerp(2), lerp(3)];
}

function drawLash(ctx: CanvasRenderingContext2D, [a, b, c, d]: Curve): void {
  const steps = 72;
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    points.push({
      x: Math.round(u ** 3 * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t ** 3 * d.x),
      y: Math.round(u ** 3 * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t ** 3 * d.y),
    });
  }
  const thick = steps * 0.45;
  ctx.fillStyle = INK;
  points.forEach(({ x, y }, i) => {
    const size = i < thick ? 2 : 1;
    ctx.fillRect(x - 1, y, size + 2, size);
    ctx.fillRect(x, y - 1, size, size + 2);
  });
  points.forEach(({ x, y }, i) => {
    const size = i < thick ? 2 : 1;
    ctx.fillStyle = i > steps - 5 ? '#f2d7a8' : i % 8 < 4 ? '#a86c38' : '#8a5529';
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
