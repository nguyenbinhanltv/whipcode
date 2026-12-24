import {
  MAX_LABEL_LENGTH,
  MIN_SCENE_WIDTH,
  SCENE_HEIGHT,
  type Agent,
  type OverlayEvent,
  type Weapon,
} from '../shared/types';
import { AgentBoard, type AgentStatus, type BaseState } from './agents';
import type { Sfx } from './audio';
import { Chatter } from './chatter';
import { drawOutlinedText, drawSmallText, drawText, smallTextWidth, textWidth } from './font';
import { Particles } from './particles';
import {
  RACK,
  drawActivity,
  drawBlossom,
  drawLamp,
  drawMug,
  drawProblem,
  drawRack,
  drawStopwatch,
  drawStrikeSign,
  drawWeapon,
} from './props';
import type { Outfit } from './seasons';
import {
  BOT_COLORS,
  BOT_LAYOUT,
  WHIP_ANCHORS,
  type BotAnimation,
  type DevAnimation,
  type SpriteSheet,
} from './sprites';
import { Temper } from './temper';
import { clockTime, roughTime } from './time';

interface Point {
  x: number;
  y: number;
}
/** Points the lash passes through, from the hand to the tip. */
type Lash = readonly Point[];

const INK = '#1d1a26';
const GROUND = 96;

// The dev is placed from the left edge of the screen. Everything on the bot's side is placed as
// if the scene had its minimum width, then shifted to the right edge by `Scene.gap`.
const DEV_POS: Point = { x: 4, y: GROUND - 57 };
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
/** Extra seconds a wide screen gives the lash to fly out and to come back. */
const SWING_FAR = 0.13;
const RECOVER_FAR = 0.25;
/** The gap, in art pixels, from which on a screen counts as wide. */
const FAR = 480;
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

/** Turns shorter than this, in seconds, are not worth timing. */
const TIMED_FROM = 10;
const REMARK_FOR = 3;
const MUG_FOR = 25;
const BANNER_FOR = 5;

const KEYS = { x: 108, y: 82, columns: 11, rows: 2 };

/** One line in the list of sessions. */
export interface SessionRow {
  agent: Agent;
  session: string;
  name: string;
  text: string;
  canOpen: boolean;
}

export interface Sheets {
  dev: SpriteSheet<DevAnimation>;
  bots: Record<Agent, SpriteSheet<BotAnimation>>;
}

/** What happens in the scene that is worth counting. */
export interface SceneEvents {
  hit(combo: number): void;
  coffee(endedStrike: boolean): void;
}

/** Owns all scene state. `update` advances time, `draw` paints one frame. */
export class Scene {
  private readonly particles = new Particles();

  private readonly board = new AgentBoard();
  private readonly chatter: Chatter;
  /** The agent drawn last frame, to notice when another one takes over. */
  private agent: Agent = 'claude';

  /** Scene time of the current whip, or null when the dev is resting. */
  private whipTime: number | null = null;
  private windup = WINDUP;
  private swing = SWING;
  /** Art pixels between the two characters beyond the minimum width. */
  private gap = 0;
  private cracked = false;
  private queuedWhip = false;
  private hitstop = 0;
  private shake = 0;
  private arc = 0;
  private panic = 0;
  private overdrive = 0;

  private combo = 0;
  private sinceWhip = Number.POSITIVE_INFINITY;
  /** Whether this combo has already had its `OVERCLOCKED!` fanfare. */
  private fanfared = false;

  private time = 0;
  private botTime = 0;
  private emit = 0;
  private lastKeyFrame = -1;
  private litKeys: { column: number; row: number; left: number }[] = [];

  private readonly temper = new Temper();
  /** Something the bot says for a moment, in place of what it is doing. */
  private remark = { text: '', left: 0 };
  private mugLeft = 0;
  private banner = { title: '', left: 0 };

  weapon: Weapon = 'whip';
  outfit: Outfit = 'plain';
  dark = false;
  /** No flashes, no shaking and less confetti. */
  calm = false;
  /** Minutes without news before a busy session counts as silent, or 0 for never. */
  silenceAfter = 5;
  /** Where the bubble was last drawn, in art pixels from the left edge of the screen. */
  private bubble: { x: number; y: number; width: number; height: number } | null = null;

  constructor(
    private sheets: Sheets,
    private readonly sfx: Sfx,
    private readonly events: SceneEvents,
  ) {
    this.chatter = new Chatter((speaker, line) => sfx.speak(speaker, line));
  }

  resize(width: number): void {
    this.gap = Math.max(0, width - MIN_SCENE_WIDTH);
    this.sfx.spread = this.distance;
  }

  /** Swaps the art, for another season or weapon. */
  dress(sheets: Sheets): void {
    this.sheets = sheets;
  }

  /** What every busy or waiting session is up to, for the list. */
  get sessions(): SessionRow[] {
    return this.board.active.map((status) => ({
      agent: status.agent,
      session: status.session,
      canOpen: status.canOpen,
      name: status.project ?? status.agent,
      text: this.describe(status) ?? status.state,
    }));
  }

  /** The session whose bubble covers this point, if its app can be opened. */
  openableAt(x: number, y: number): SessionRow | null {
    const { bubble } = this;
    if (!bubble || x < bubble.x || x >= bubble.x + bubble.width) return null;
    if (y < bubble.y || y >= bubble.y + bubble.height) return null;
    const { agent, session } = this.board.current;
    const row = this.sessions.find((one) => one.agent === agent && one.session === session);
    return row?.canOpen ? row : null;
  }

  /** 0 when the characters are side by side, 1 when they are a screen apart. */
  private get distance(): number {
    return Math.min(1, this.gap / FAR);
  }

  private get recover(): number {
    return RECOVER + RECOVER_FAR * this.distance;
  }

  /** Frames per second worth drawing right now; a resting scene needs very few. */
  get frameRate(): number {
    if (this.whipTime !== null || this.panic > 0 || this.shake > 0 || this.hitstop > 0) return 60;
    const { state } = this.board.current;
    if (state === 'done') return 60;
    if (this.banner.left > 0 || this.mugLeft > 0) return 30;
    if (state === 'working' || this.overdrive > 0 || this.particles.count > 0) return 30;
    return 12;
  }

  handle(event: OverlayEvent): void {
    if (event.state === 'whip') this.whip();
    else this.enter(event, event.state);
  }

  /** Picks up where a reloaded page left off, without chiming about it again. */
  restore(event: OverlayEvent): void {
    if (event.state !== 'whip') this.board.report(event, event.state, event.label ?? null);
  }

  /** A question has been open for a while. */
  remind(event: OverlayEvent): void {
    this.sfx.ask();
    this.chatter.hear(event);
  }

  coffee(): void {
    if (this.mugLeft > MUG_FOR - 3) return;
    const ended = this.temper.coffee();
    this.mugLeft = MUG_FOR;
    this.say(ended ? 'Back to work!' : 'Thanks, boss!');
    this.particles.hearts(BOT_X, 44, ended ? 9 : 4);
    this.chatter.react(this.agent, 'thanks');
    this.events.coffee(ended);
  }

  celebrate(title: string): void {
    this.banner = { title, left: BANNER_FOR };
    this.sfx.unlock();
  }

  private say(text: string): void {
    this.remark = { text, left: REMARK_FOR };
  }

  whip(): void {
    this.combo += 1;
    this.chatter.whip();
    this.sinceWhip = 0;
    // A whip already in the air finishes first, so fast clicking always lands cracks.
    if (this.whipTime !== null && !this.cracked) this.queuedWhip = true;
    else this.startWhip();
  }

  private startWhip(): void {
    this.queuedWhip = false;
    this.whipTime = 0;
    this.cracked = false;
    const hurried = this.combo > 1;
    this.windup = hurried ? WINDUP_COMBO : WINDUP;
    this.swing = SWING + SWING_FAR * this.distance * (hurried ? 0.5 : 1);
    this.sfx.swoosh(this.windup + this.swing);
  }

  private enter(event: OverlayEvent, state: BaseState): void {
    const shown = this.board.report(event, state, event.label ?? null);
    this.particles.clearSnores();
    this.followBoard();
    this.chatter.hear(event);
    if (state === 'idle' && event.label) {
      this.sfx.ask();
    } else if (state === 'done') {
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
    this.temper.update(dt);
    this.remark.left -= dt;
    this.mugLeft -= dt;
    this.banner.left -= dt;
    this.board.update();
    this.followBoard();
    this.chatter.update();
    this.updateWhip(dt);
    this.updateBot(dt);
    this.particles.update(dt);
  }

  private updateWhip(dt: number): void {
    this.sinceWhip += dt;
    if (this.sinceWhip > COMBO_RESET) {
      this.combo = 0;
      this.fanfared = false;
    }
    this.shake = Math.max(0, this.shake - dt);
    this.arc = Math.max(0, this.arc - dt);
    if (this.whipTime === null) return;

    this.whipTime += dt;
    const impact = this.windup + this.swing;
    if (!this.cracked && this.whipTime >= impact) {
      this.whipTime = impact;
      this.strike();
    } else if (this.cracked && this.queuedWhip && this.whipTime > impact + CRACK_HOLD * 0.5) {
      this.startWhip();
    } else if (this.whipTime > impact + CRACK_HOLD + this.recover) {
      this.whipTime = null;
    }
  }

  private strike(): void {
    this.cracked = true;
    // A feather only tickles.
    const gentle = this.weapon === 'feather';
    this.hitstop = gentle ? 0 : HITSTOP;
    this.shake = gentle || this.calm ? 0 : SHAKE;
    this.arc = this.weapon === 'whip' && !this.calm ? FLASH_ARC : 0;
    this.panic = PANIC;
    const wasOnStrike = this.temper.onStrike;
    if (this.temper.whipped() || wasOnStrike) this.say('No coffee, no code!');
    this.overdrive = this.temper.onStrike ? 0 : OVERDRIVE;
    this.events.hit(this.combo);
    this.botTime = 0;
    this.particles.clearSnores();
    this.sfx.hit(this.weapon, Math.min(1, this.combo / OVERCLOCK_AT), this.agent);
    if (this.overclocked && !this.fanfared) {
      this.fanfared = true;
      this.sfx.overclock();
    } else if (this.combo > 1) {
      this.sfx.combo(this.combo);
    }
    this.particles.dust(STRIKE.x, STRIKE.y + 2, 10);
    this.particles.dust(STRIKE.x - 6, GROUND - 2, 12);
    this.particles.sweat(BOT_X, 50, 8);
  }

  private updateBot(dt: number): void {
    const wasPanicking = this.panic > 0;
    this.panic = Math.max(0, this.panic - dt);
    if (!wasPanicking) this.overdrive = Math.max(0, this.overdrive - dt);
    else if (this.panic === 0) {
      this.chatter.recovered(this.agent, this.temper.onStrike ? 'refuse' : 'reply');
    }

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
    this.sfx.key();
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
    if (this.mugLeft > 0) this.particles.steam(100, 70);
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
    if (this.temper.onStrike) return 'idle';
    const { state, label, activity, since } = this.board.current;
    switch (state) {
      case 'working':
        return activity === 'read' ? 'idle' : 'type';
      case 'done':
        return 'cheer';
      case 'error':
        return 'dizzy';
      case 'idle':
        // A label such as "Need input!" means the bot is waiting on you, not sleeping.
        return label === null && Math.min(this.board.since(since), this.sinceWhip) > NAP_AFTER
          ? 'nap'
          : 'idle';
    }
  }

  /** The bot holds a prop only while it is calmly doing that work. */
  private get showsActivity(): boolean {
    const calm = this.panic <= 0 && this.overdrive <= 0 && !this.temper.onStrike;
    return calm && this.board.current.state === 'working';
  }

  private isSilent({ state, heard }: AgentStatus): boolean {
    const { silenceAfter } = this;
    return state === 'working' && silenceAfter > 0 && this.board.since(heard) >= silenceAfter * 60;
  }

  private get bubbleText(): string | null {
    if (this.panic > 0) return null;
    const { state, label } = this.board.current;
    // Nothing may cover a question that is waiting for you.
    if (this.remark.left > 0 && !(state === 'idle' && label)) return this.remark.text;
    return this.describe(this.board.current) ?? (this.overdrive > 0 ? 'On it!!' : null);
  }

  /** `Running... 2:14`, `Allow Bash?`, `Done in 4m!`, or null when there is nothing to say. */
  private describe(status: AgentStatus): string | null {
    const { state, label, turnSince, took } = status;
    if (state === 'done') {
      return label ?? (took !== null && took >= TIMED_FROM ? `Done in ${roughTime(took)}!` : null);
    }
    if (state !== 'working') return label;
    if (this.isSilent(status)) return `No news for ${roughTime(this.board.since(status.heard))}`;
    const work =
      label ?? WORK_LABELS[Math.floor(this.time / WORK_LABEL_FOR) % WORK_LABELS.length] ?? '';
    const seconds = turnSince === null ? 0 : this.board.since(turnSince);
    const text = work.slice(0, MAX_LABEL_LENGTH);
    return seconds >= TIMED_FROM ? `${text} ${clockTime(seconds)}` : text;
  }

  // -- Drawing --------------------------------------------------------------

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, MIN_SCENE_WIDTH + this.gap, SCENE_HEIGHT);
    if (this.shake > 0 && this.hitstop <= 0) {
      const power = Math.ceil((this.shake / SHAKE) * (this.overclocked ? 4 : 3));
      const jolt = (): number => Math.round((Math.random() * 2 - 1) * power);
      ctx.translate(jolt(), jolt());
    }

    const lash = this.lashCurve();
    // The lash stays behind the dev's head until it has swung past it.
    const lashBehind = this.whipTime !== null && this.whipTime < this.windup + this.swing / 2;
    drawShadow(ctx, DEV_POS.x + 11, 32);
    if (lashBehind) this.drawArms(ctx, lash);
    this.sheets.dev.draw(ctx, this.devAnimation, this.time, DEV_POS.x, DEV_POS.y);
    ctx.translate(this.gap, 0);
    drawShadow(ctx, 94, 60);
    const { active } = this.board;
    if (active.length > 1) {
      drawShadow(ctx, RACK.x - 1, RACK.width + 2);
      drawRack(ctx, active, this.time, this.calm);
    }
    if (this.dark) drawLamp(ctx);
    else if (this.outfit === 'tet') drawBlossom(ctx);
    this.drawDesk(ctx);
    this.drawBot(ctx);
    this.drawSituation(ctx);
    if (this.temper.onStrike) drawStrikeSign(ctx, this.time);
    ctx.translate(-this.gap, 0);
    if (!lashBehind) this.drawArms(ctx, lash);
    ctx.translate(this.gap, 0);
    if (this.mugLeft > 0) drawMug(ctx);
    if (this.arc > 0) drawFlashArc(ctx, this.arc / FLASH_ARC);
    this.particles.draw(ctx);
    this.drawBubble(ctx);
    // The HUD sits near the edge, so the shake would push it out of the window.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawCombo(ctx);
    this.drawBanner(ctx);
  }

  /** What the bot is busy with, or what is wrong, next to its head. */
  private drawSituation(ctx: CanvasRenderingContext2D): void {
    const { current } = this.board;
    if (this.temper.onStrike) return;
    if (current.problem) drawProblem(ctx, current.problem, this.time);
    else if (!this.showsActivity) return;
    else if (this.isSilent(current)) drawStopwatch(ctx, this.time);
    else if (current.activity) drawActivity(ctx, current.activity, this.time);
  }

  private get devAnimation(): DevAnimation {
    if (this.whipTime === null) return 'idle';
    if (this.whipTime < this.windup) return 'windup';
    return this.whipTime <= this.windup + this.swing + CRACK_HOLD ? 'crack' : 'recover';
  }

  /** Whatever the dev fights with: the lash, or something to throw. */
  private drawArms(ctx: CanvasRenderingContext2D, lash: Lash): void {
    const { weapon } = this;
    if (weapon === 'whip') return drawLash(ctx, lash);
    const anchor = WHIP_ANCHORS[this.devAnimation];
    const hand = { x: DEV_POS.x + anchor.x + 5, y: DEV_POS.y + anchor.y };
    const strike = { x: STRIKE.x + this.gap, y: STRIKE.y };
    let t = this.whipTime;
    if (t === null || t < this.windup) {
      return drawWeapon(ctx, weapon, hand.x, hand.y, t === null ? 0 : 3);
    }
    t = (t - this.windup) / this.swing;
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

  private lashCurve(): Lash {
    // The dev's hand snaps between frames, so the lash has to start where the hand is now.
    const anchor = WHIP_ANCHORS[this.devAnimation];
    return [{ x: DEV_POS.x + anchor.x, y: DEV_POS.y + anchor.y }, ...this.lashShape()];
  }

  /** Everything after the hand, easing between key poses given in scene pixels. */
  private lashShape(): Lash {
    const sway = Math.sin(this.time * 1.8);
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
    if (this.whipTime === null) return rest;

    let t = this.whipTime;
    if (t < this.windup) {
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
      return mix(rest, back, easeOut(t / this.windup));
    }
    t -= this.windup;
    if (t < this.swing) return this.lashInFlight(t / this.swing);
    t -= this.swing;
    if (t < CRACK_HOLD) return this.lashOut();

    t = (t - CRACK_HOLD) / this.recover;
    const reach = STRIKE.x + this.gap - 52;
    const fall = Array.from({ length: LASH_POINTS }, (_, i) => ({
      x: 52 + (reach * (i + 1)) / LASH_POINTS,
      y: i % 2 === 0 ? 91 : 94,
    }));
    return t < 0.4 ? mix(this.lashOut(), fall, easeOut(t / 0.4)) : mix(fall, rest, (t - 0.4) / 0.6);
  }

  /** Straight across the screen, with waves in it, and wrapped past the bot. */
  private lashOut(): Lash {
    const ripple = Math.sin((this.whipTime ?? 0) * 70) * 3;
    const strike = STRIKE.x + this.gap;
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
    const span = STRIKE.x + this.gap - HAND_OUT.x;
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
      y -= Math.round(Math.abs(Math.sin(this.board.since(this.board.current.since) * 6)) * 5);
    }
    const flash = this.hitstop > 0 && !this.calm ? '#ffffff' : undefined;
    this.sheets.bots[this.agent].draw(ctx, animation, this.botTime, BOT_POS.x, y, flash);
  }

  private drawBubble(ctx: CanvasRenderingContext2D): void {
    const text = this.bubbleText;
    this.bubble = null;
    if (!text) return;
    const width = textWidth(text) + 8;
    const x = Math.min(MIN_SCENE_WIDTH - 3 - width, Math.round(BOT_X - width / 2));
    const y = 23 + (Math.floor(this.time * 2) % 2);
    this.bubble = { x: x + this.gap, y: y - 9, width, height: 24 };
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

    // The dots tick over while the bubble keeps its width.
    const [, stem = text, dots = '', rest = ''] = /^(.*?)(\.+)( [\d:]+)?$/.exec(text) ?? [];
    const shown = dots ? 1 + (Math.floor(this.time * 3) % dots.length) : 0;
    drawText(ctx, (stem + '.'.repeat(shown)).padEnd(stem.length + dots.length) + rest, x + 4, y + 2, INK);

    // Which project this is about, on a tab sticking out of the bubble.
    const { agent, project } = this.board.current;
    const name = project?.toUpperCase() ?? '';
    const tab = smallTextWidth(name) + 6;
    if (tab <= 6) return;
    ctx.fillStyle = INK;
    ctx.fillRect(x + 2, y - 9, tab + 2, 9);
    ctx.fillStyle = BOT_COLORS[agent].body;
    ctx.fillRect(x + 3, y - 8, tab, 8);
    drawSmallText(ctx, name, x + 6, y - 7, '#ffffff');
  }

  private drawBanner(ctx: CanvasRenderingContext2D): void {
    const { title, left } = this.banner;
    if (left <= 0) return;
    // Slides down at first and back up at the end.
    const y = 40 - Math.round(Math.max(0, 1 - left * 4, 1 - (BANNER_FOR - left) * 4) * 60);
    const x = 98;
    const width = Math.max(textWidth(title), 66) + 10;
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y - 1, width + 2, 24);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(x, y, width, 22);
    ctx.fillStyle = '#fff8f0';
    ctx.fillRect(x + 1, y + 1, width - 2, 20);
    drawSmallText(ctx, 'ACHIEVEMENT!', x + 5, y + 3, '#e07a4b');
    drawText(ctx, title, x + 5, y + 11, INK);
  }

  private drawCombo(ctx: CanvasRenderingContext2D): void {
    if (this.combo < 2) return;
    const pop = this.sinceWhip < 0.1 ? -1 : 0;
    const x = 4;
    const y = 15 + pop;
    if (this.overclocked) {
      const lit = this.calm || Math.floor(this.time * 10) % 2 === 0;
      const color = lit ? '#ffd166' : '#ff6b4a';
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

function drawShadow(ctx: CanvasRenderingContext2D, x: number, width: number): void {
  const inset = Math.round(width / 9);
  ctx.fillStyle = 'rgba(20, 16, 30, 0.28)';
  ctx.fillRect(x, GROUND, width, 2);
  ctx.fillRect(x + inset, GROUND + 2, width - inset * 2, 1);
}

function drawLash(ctx: CanvasRenderingContext2D, lash: Lash): void {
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
