import { MIN_SCENE_WIDTH, type Worker } from '../shared/types';
import { letters } from '../shared/letters';
import { timeOfDay, roughTime, say, sayLabel, type Language, type Text } from '../shared/strings';
import type { AgentStatus } from './agents';
import { BOT_COLORS } from './bot-art';
import { drawBubble, type Rect } from './bubble';
import { drawOutlinedText, drawSmallText, smallTextWidth } from './font';
import type { Particles } from './particles';
import {
  drawActivity,
  drawBlossom,
  drawCake,
  drawCup,
  drawHelper,
  drawLamp,
  drawLevel,
  drawMode,
  drawMug,
  drawPot,
  drawProblem,
  drawProgress,
  drawPullRequest,
  drawPumpkin,
  drawStarLantern,
  drawStopwatch,
  drawStrikeSign,
  signWidth,
  warmth,
} from './props';
import type { Outfit } from './seasons';
import { signOf } from './state-signs';
import {
  BOT_LAYOUT,
  type BotAnimation,
  type DevAnimation,
  type SpriteSheet,
} from './sprites';
import { BOT_POS, BOT_X, DESK_TOP, GROUND, INK, STRIKE, box, drawShadow, type Ctx } from './stage';
import { Temper } from './temper';
import { clockTime } from './time';

const PANIC = 0.55;
const OVERDRIVE = 3;
const NAP_AFTER = 20;
const REMARK_FOR = 3;
/** Seconds before the prompt cache goes cold in which the bot says so. */
const LAST_SIP = 60;
/** Seconds a question may stay open before the bot takes the whip, and between two such lessons. */
const PATIENCE = 10 * 60;
const MAX_LESSONS = 3;

const WORK_LABELS = ['Thinking...', 'Editing...', 'Running...'] as const;
const WORK_LABEL_FOR = 2.6;
/** Turns shorter than this, in seconds, are not worth timing. */
const TIMED_FROM = 10;
/** Longest text over a desk with neighbours on both sides, without a sign in front of it. */
const MAX_SIDE_TEXT = 17;
/** The row below the tail of a bubble. */
const TAIL_END = 39;
/** How wide the tabs on a bubble may get, next to another desk and without one. */
const MAX_SIDE_TABS = 108;
const MAX_TABS = 160;
/** Subagents beyond this many are only counted. */
const MAX_HELPERS_DRAWN = 4;

const KEYS = { x: 108, y: 82, columns: 11, rows: 2 };

export interface Sheets {
  dev: SpriteSheet<DevAnimation>;
  /** The dev wears our headband, which has room for the countdown. */
  band: boolean;
  bots: Record<Worker, SpriteSheet<BotAnimation>>;
}

/** What all desks have in common. */
export interface Room {
  readonly particles: Particles;
  readonly sheets: Sheets;
  /** Seconds the scene has been running. */
  readonly time: number;
  readonly outfit: Outfit;
  readonly dark: boolean;
  readonly calm: boolean;
  readonly language: Language;
  /** Minutes without news before a busy session counts as silent, or 0 for never. */
  readonly silenceAfter: number;
  /** When the usage limit that has been reached ends, in milliseconds, if that is known. */
  readonly limitEnds: number | null;
  /** Everything there is to read is twice as big. */
  readonly bigText: boolean;
  /** Bubbles show the state as a shape as well. */
  readonly stateSigns: boolean;
  colorOf(project: string | null): string | null;
  readonly overclocked: boolean;
  /** Seconds since the dev last reached for the whip. */
  readonly sinceWhip: number;
  readonly mugs: boolean;
  /** Nothing moves for a moment after a hit. */
  readonly frozen: boolean;
  /** Seconds since a time on the board's clock. */
  since(time: number): number;
  keyPressed(desk: Desk): void;
  recovered(desk: Desk): void;
}

export const isSilent = ({ state, heard }: AgentStatus, room: Room): boolean =>
  state === 'working' && room.silenceAfter > 0 && room.since(heard) >= room.silenceAfter * 60;

/** Out of usage, so there is nothing to do but wait. */
const asleep = ({ state, problem }: AgentStatus): boolean => state === 'idle' && problem === 'limit';

/** `Running... 2:14`, `Allow Bash?`, `Done in 4m!`, or null when there is nothing to say. */
export function describe(status: AgentStatus, room: Room, timed = true): string | null {
  const { state, turnSince, took, helpers } = status;
  const { language } = room;
  const label = status.label === null ? null : sayLabel(language, status.label);
  const rough = (seconds: number): string => roughTime(language, seconds);
  if (state === 'done') {
    if (label !== null || took === null || took < TIMED_FROM) return label;
    return say(language, 'Done in {0}!', rough(took));
  }
  if (state === 'idle' && label === null && helpers.length > 0) {
    if (helpers.length === 1) return say(language, '1 helper at work');
    return say(language, '{0} helpers', helpers.length);
  }
  if (state === 'idle' && label === null && status.background > 0) {
    if (status.background === 1) return say(language, 'Watching a job');
    return say(language, 'Watching {0} jobs', status.background);
  }
  if (asleep(status) && room.limitEnds !== null) {
    return say(language, 'Asleep till {0}', timeOfDay(room.limitEnds));
  }
  if (state !== 'working') return label;
  if (isSilent(status, room)) {
    return say(language, 'No news for {0}', rough(room.since(status.heard)));
  }
  const usual = WORK_LABELS[Math.floor(room.time / WORK_LABEL_FOR) % WORK_LABELS.length];
  const text = label ?? say(language, usual ?? WORK_LABELS[0]);
  const seconds = turnSince === null ? 0 : room.since(turnSince);
  return timed && seconds >= TIMED_FROM ? `${text} ${clockTime(seconds)}` : text;
}

/** One bot with its desk, and everything that happens around it. */
export class Desk {
  readonly temper = new Temper();
  /** Null while nobody sits here. */
  status: AgentStatus | null = null;
  /** The costume drawn last, to notice when another agent sits down. */
  agent: Worker = 'claude';

  private panic = 0;
  private overdrive = 0;
  private botTime = 0;
  private emit = 0;
  private lastKeyFrame = -1;
  private litKeys: { column: number; row: number; left: number }[] = [];
  /** Something the bot says for a moment, in place of what it is doing. */
  private remark = { text: '', left: 0 };
  /** The bot holds the whip: over its head, stretched out towards the dev, or by its side. */
  arm: 'up' | 'out' | 'down' | null = null;
  /** It plays with a neighbour, so it is awake. */
  playing = false;
  /** Everybody has to stand. */
  standing = false;
  /** The last moment of a warm cache that the bot has already told you about. */
  private toldCold = 0;
  /** Which question it has hit back for, how old that was the last time, and how often it did. */
  private grudge = { since: 0, age: 0, lessons: 0 };
  /** Where the bubble was last drawn, in the coordinates of the bot's side. */
  private bubble: Rect | null = null;

  /** `offset` is how far this desk stands from the right-most one, in art pixels. */
  constructor(
    public offset: number,
    private readonly room: Room,
  ) {}

  /** Someone sits down, stands up or goes on working. Changes come with a small pop. */
  seat(status: AgentStatus | null): void {
    const { particles } = this.room;
    const before = this.status;
    this.status = status;
    if (!status) {
      if (before) particles.dust(this.offset + BOT_X, GROUND - 2, 14);
      return;
    }
    const arrived = !before && this.offset !== 0;
    if (arrived) {
      this.panic = this.overdrive = 0;
      this.remark.left = 0;
      particles.dust(this.offset + BOT_X, GROUND - 2, 14);
    }
    if (arrived || status.agent !== this.agent) {
      this.agent = status.agent;
      const { body, light } = BOT_COLORS[status.agent];
      particles.confetti(this.offset + BOT_X, 58, 14, [body, light]);
    }
  }

  private get unbothered(): boolean {
    return this.panic === 0 && !this.temper.onStrike && this.arm === null;
  }

  /** Nothing to do until you come up with something. */
  get leisurely(): boolean {
    const { status } = this;
    if (!status || !this.unbothered || status.state !== 'idle') return false;
    return status.label === null && status.problem === null && status.helpers.length === 0;
  }

  /** In the mood for a paper plane. */
  get playful(): boolean {
    return this.leisurely || (this.unbothered && this.status?.state === 'working');
  }

  get napping(): boolean {
    return this.status !== null && this.animation(this.status) === 'nap';
  }

  /** You have kept its question waiting for too long, once again. */
  get fedUp(): boolean {
    const { status, grudge } = this;
    const asks = status && status.state === 'idle' && status.label !== null;
    if (!asks || status.problem || status.mark === 'muted' || !this.unbothered) return false;
    if (grudge.since !== status.since) this.grudge = { since: status.since, age: 0, lessons: 0 };
    const { age, lessons } = this.grudge;
    return lessons < MAX_LESSONS && this.room.since(status.since) >= age + PATIENCE;
  }

  /** It is about to hit back. */
  avenge(): void {
    const { since, lessons } = this.grudge;
    this.grudge = { since, age: this.room.since(since), lessons: lessons + 1 };
  }

  say(text: Text, ...values: number[]): void {
    this.tell(say(this.room.language, text, ...values));
  }

  /** Says something in words that need no translation, because you wrote them. */
  tell(text: string): void {
    this.remark = { text, left: REMARK_FOR };
  }

  /** The bot flies out of its chair. */
  jump(): void {
    this.panic = PANIC;
    this.botTime = 0;
  }

  /** A weapon lands here. */
  hit(): void {
    const { particles } = this.room;
    this.jump();
    const wasOnStrike = this.temper.onStrike;
    if (this.temper.whipped() || wasOnStrike) this.say('No coffee, no code!');
    this.overdrive = this.temper.onStrike ? 0 : OVERDRIVE;
    particles.dust(this.offset + STRIKE.x, STRIKE.y + 2, 10);
    particles.dust(this.offset + STRIKE.x - 6, GROUND - 2, 12);
    particles.sweat(this.offset + BOT_X, 50, 8);
  }

  /** Returns whether it ended a strike. */
  coffee(): boolean {
    const ended = this.temper.coffee();
    this.say(ended ? 'Back to work!' : 'Thanks, boss!');
    this.room.particles.hearts(this.offset + BOT_X, 44, ended ? 9 : 4);
    return ended;
  }

  /** From the right edge of the screen to the left side of this desk and its props. */
  get width(): number {
    if (!this.status) return 0;
    const { tasks, pr } = this.status;
    const left = pr === null ? 74 : Math.min(74, 92 - signWidth(pr));
    return MIN_SCENE_WIDTH - this.offset - (tasks ? Math.min(42, left) : left);
  }

  /** Whether a point on the bot's side belongs to this desk. */
  covers(x: number): boolean {
    return this.status !== null && x >= this.offset + 60 && x < this.offset + MIN_SCENE_WIDTH + 8;
  }

  bubbleCovers(x: number, y: number): boolean {
    const { bubble } = this;
    if (!bubble || x < bubble.x || x >= bubble.x + bubble.width) return false;
    return y >= bubble.y && y < bubble.y + bubble.height;
  }

  /** It waits for you, or cannot go on without you. */
  get needsYou(): boolean {
    const { status } = this;
    return status !== null && status.state === 'idle' && status.label !== null;
  }

  /** Frames per second worth drawing for this desk. */
  get frameRate(): number {
    if (!this.status) return 0;
    if (this.panic > 0 || this.status.state === 'done') return 60;
    const busy = this.status.state === 'working' || this.status.helpers.length > 0;
    return busy || this.overdrive > 0 ? 30 : 12;
  }

  // -- Simulation -----------------------------------------------------------

  update(dt: number): void {
    this.temper.update(dt);
    this.remark.left -= dt;
    if (!this.status) return;
    this.warnOfCold(this.status);
    const wasPanicking = this.panic > 0;
    this.panic = Math.max(0, this.panic - dt);
    if (!wasPanicking) this.overdrive = Math.max(0, this.overdrive - dt);
    else if (this.panic === 0) this.room.recovered(this);

    const typing = this.animation(this.status) === 'type';
    const speed = typing && this.overdrive > 0 ? 2 : 1;
    this.botTime += dt * speed;
    this.litKeys = this.litKeys.filter((key) => (key.left -= dt) > 0);
    if (typing) this.pressKeys();
    this.emitAmbient(this.animation(this.status), dt * speed);
  }

  /** Going on before the cache is cold is cheaper and faster, so there is something to win. */
  private warnOfCold(status: AgentStatus): void {
    const expiresAt = status.cache?.warm ? status.cache.expiresAt : null;
    if (expiresAt === null || expiresAt === this.toldCold || !this.leisurely) return;
    const left = (expiresAt - Date.now()) / 1000;
    if (left <= 0 || left > LAST_SIP) return;
    this.toldCold = expiresAt;
    this.say('Coffee gets cold!');
  }

  /** Lights a key under whichever hand just landed. */
  private pressKeys(): void {
    const frame = Math.floor(this.botTime * BOT_LAYOUT.animations.type.fps);
    if (frame === this.lastKeyFrame) return;
    this.lastKeyFrame = frame;
    this.room.keyPressed(this);
    const half = Math.floor(KEYS.columns / 2);
    const column = Math.floor(Math.random() * half) + (frame % 2 === 0 ? half + 1 : 0);
    this.litKeys.push({ column, row: Math.floor(Math.random() * KEYS.rows), left: 0.09 });
    if (Math.random() < 0.35) {
      this.room.particles.sparks(this.offset + KEYS.x + column * 3, KEYS.y, 1);
    }
  }

  /** Slow, state-dependent emitters. `emit` counts down to the next puff. */
  private emitAmbient(animation: BotAnimation, dt: number): void {
    this.emit -= dt;
    if (this.emit > 0) return;
    this.emit = 0.3;
    const { particles, overclocked, mugs, time } = this.room;
    const x = this.offset + BOT_X;
    if (mugs || this.watching) particles.steam(this.offset + 100, 68);
    switch (animation) {
      case 'type':
        if (overclocked || this.overdrive > 0 || Math.random() < 0.4) {
          particles.steam(x + (Math.random() < 0.5 ? -15 : 15), 52);
        }
        if (this.overdrive > 0) particles.sweat(x, 54, 1);
        break;
      case 'nap':
        this.emit = 1.1;
        particles.snore(x + 12, 40, Math.floor(time) % 2 === 0);
        break;
      case 'cheer':
        particles.confetti(x, 44, 5);
        break;
      case 'dizzy':
        this.emit = 0.16;
        particles.soot(x, 40);
        break;
      case 'idle':
      case 'panic':
        break;
    }
  }

  private animation(status: AgentStatus): BotAnimation {
    const { state, label, activity, since, helpers, background } = status;
    if (this.panic > 0) return 'panic';
    if (this.arm) return this.arm === 'up' ? 'cheer' : 'idle';
    if (this.overdrive > 0) return 'type';
    if (this.temper.onStrike) return 'idle';
    switch (state) {
      case 'working':
        return activity === 'read' ? 'idle' : 'type';
      case 'done':
        return 'cheer';
      case 'error':
        return 'dizzy';
      case 'idle': {
        // A label such as `Allow Bash?` means the bot is waiting on you, not sleeping.
        const resting = label === null && helpers.length === 0 && background === 0;
        const { room } = this;
        if (this.playing) return 'idle';
        if (asleep(status)) return room.sinceWhip > 3 ? 'nap' : 'idle';
        return resting && Math.min(room.since(since), room.sinceWhip) > NAP_AFTER ? 'nap' : 'idle';
      }
    }
  }

  private text(status: AgentStatus, timed: boolean): string | null {
    const { room } = this;
    if (this.panic > 0) return null;
    const { state, label } = status;
    // Nothing may cover a question that is waiting for you.
    if (this.remark.left > 0 && !(state === 'idle' && label)) return this.remark.text;
    return describe(status, room, timed) ?? (this.overdrive > 0 ? say(room.language, 'On it!!') : null);
  }

  /** Something goes on in the background, so there is a pot on the desk. */
  private get watching(): boolean {
    const { status } = this;
    return status !== null && status.state === 'idle' && status.background > 0;
  }

  // -- Drawing --------------------------------------------------------------

  /** Everything but the bubble. The caller has moved the origin to the bot's side. */
  draw(ctx: Ctx): void {
    const { status, room } = this;
    if (!status) return;
    ctx.translate(this.offset, 0);
    drawShadow(ctx, 94, 60);
    if (status.tasks && (status.state !== 'idle' || status.label !== null)) {
      drawProgress(ctx, status.tasks, BOT_COLORS[status.agent].body);
    }
    if (status.pr) drawPullRequest(ctx, status.pr);
    this.drawDecoration(ctx);
    this.drawTable(ctx, status.name ?? this.agent, room.colorOf(status.project));
    if (status.mode) drawMode(ctx, status.mode, room.time, room.calm);
    if (status.level !== null && status.level > 1) drawLevel(ctx, status.level);
    this.drawBot(ctx, status);
    if (this.arm === 'out') this.drawArm(ctx);
    this.drawSituation(ctx, status);
    if (this.temper.onStrike) drawStrikeSign(ctx, room.time);
    this.drawHelpers(ctx, status);
    ctx.translate(-this.offset, 0);
  }

  /** Something for the holiday, or else a lamp when it is dark. */
  private drawDecoration(ctx: Ctx): void {
    const { outfit, dark, time } = this.room;
    if (outfit === 'halloween') drawPumpkin(ctx, time, dark);
    else if (outfit === 'midautumn') drawStarLantern(ctx, time, dark);
    else if (outfit === 'birthday') drawCake(ctx, time, dark);
    else if (dark) drawLamp(ctx);
    else if (outfit === 'tet') drawBlossom(ctx);
  }

  /** The bot's arm with the handle of the whip, across the desk. */
  private drawArm(ctx: Ctx): void {
    const { body, dark } = BOT_COLORS[this.agent];
    box(ctx, 90, 69, 20, 7, INK);
    box(ctx, 94, 68, 9, 9, INK);
    box(ctx, 102, 70, 8, 5, body);
    box(ctx, 102, 74, 8, 1, dark);
    box(ctx, 95, 69, 7, 7, '#fff8f0');
    box(ctx, 91, 71, 4, 2, '#a86c38');
    box(ctx, 91, 73, 4, 1, '#7a4a24');
  }

  drawMug(ctx: Ctx): void {
    const { status, room, watching } = this;
    if (!status || (!room.mugs && !watching && !status.cache)) return;
    ctx.translate(this.offset, 0);
    if (watching) drawPot(ctx, room.time);
    else if (room.mugs || !status.cache) drawMug(ctx);
    else drawCup(ctx, warmth(status.cache), room.time);
    ctx.translate(-this.offset, 0);
  }

  /** `crowded` leaves out the clock, because another desk needs the space. */
  drawBubble(ctx: Ctx, crowded: boolean): void {
    this.bubble = null;
    const { status } = this;
    const text = status && this.text(status, !crowded);
    if (!status || !text) return;
    const { bigText, stateSigns, time } = this.room;
    const sign = stateSigns ? signOf(status) : null;
    const longest = MAX_SIDE_TEXT - (sign ? 1 : 0);
    // Bigger bubbles grow out of the point where their tail ends.
    const size = bigText ? 2 : 1;
    const middle = this.offset + BOT_X;
    ctx.save();
    ctx.translate(middle, TAIL_END);
    ctx.scale(size, size);
    const { x, y, width, height } = drawBubble(
      ctx,
      {
        ...status,
        sign,
        project: status.nick ?? status.project,
        text: crowded ? letters(text).slice(0, longest).join('') : text,
        color: this.room.colorOf(status.project),
        tabRoom: crowded ? MAX_SIDE_TABS : MAX_TABS,
      },
      -2,
      Math.floor((MIN_SCENE_WIDTH - 3 - middle) / size),
      time,
    );
    ctx.restore();
    this.bubble = {
      x: middle + x * size,
      y: TAIL_END + y * size,
      width: width * size,
      height: height * size,
    };
  }

  private drawTable(ctx: Ctx, title: string, runner: string | null): void {
    box(ctx, 93, DESK_TOP - 1, 62, 13, INK);
    box(ctx, 95, 90, 7, 7, INK);
    box(ctx, 146, 90, 7, 7, INK);
    box(ctx, 96, 90, 5, 6, '#6b4630');
    box(ctx, 147, 90, 5, 6, '#6b4630');
    box(ctx, 94, DESK_TOP, 60, 9, '#c98d5e');
    box(ctx, 94, DESK_TOP, 60, 1, '#e3ad7c');
    box(ctx, 94, 88, 60, 3, '#8f5d3c');
    // A cloth in the colour of the project.
    if (runner) box(ctx, 94, DESK_TOP, 60, 2, runner);

    // Name plate hanging between the desk legs.
    const name = title.toUpperCase();
    const plate = smallTextWidth(name) + 6;
    const left = BOT_X - Math.floor(plate / 2);
    box(ctx, left - 1, 88, plate + 2, 10, INK);
    box(ctx, left, 89, plate, 8, BOT_COLORS[this.agent].body);
    box(ctx, left, 96, plate, 1, BOT_COLORS[this.agent].dark);
    drawSmallText(ctx, name, left + 3, 90, '#ffffff');

    const width = KEYS.columns * 3 + 1;
    box(ctx, KEYS.x - 2, KEYS.y - 2, width + 2, KEYS.rows * 3 + 3, INK);
    box(ctx, KEYS.x - 1, KEYS.y - 1, width, KEYS.rows * 3 + 1, '#5a6078');
    for (let row = 0; row < KEYS.rows; row++) {
      for (let column = 0; column < KEYS.columns; column++) {
        const lit = this.litKeys.some((key) => key.column === column && key.row === row);
        box(ctx, KEYS.x + column * 3, KEYS.y + row * 3, 2, 2, lit ? '#ffe08a' : '#d8dcea');
      }
    }
  }

  private drawBot(ctx: Ctx, status: AgentStatus): void {
    const { room } = this;
    const animation = this.animation(status);
    let y = BOT_POS.y;
    if (animation === 'panic') {
      const progress = 1 - this.panic / PANIC;
      y -= Math.round(Math.sin(Math.min(1, progress * 1.25) * Math.PI) * 13);
    } else if (animation === 'cheer' && !this.arm) {
      y -= Math.round(Math.abs(Math.sin(room.since(status.since) * 6)) * 5);
    } else if (this.standing) {
      // One after the other has something to say, and rises a little more.
      const turn = Math.floor(room.time / 2.5 + this.offset / 100) % 3 === 0;
      y -= turn && !room.calm ? 7 + (Math.floor(room.time * 5) % 2) : 6;
    }
    // White for as long as the hit freezes everything.
    const flash = room.frozen && this.panic === PANIC && !room.calm ? '#ffffff' : undefined;
    room.sheets.bots[this.agent].draw(ctx, animation, this.botTime, BOT_POS.x, y, flash);
  }

  /** What the bot is busy with, or what is wrong, next to its head. */
  private drawSituation(ctx: Ctx, status: AgentStatus): void {
    const { time } = this.room;
    if (this.temper.onStrike) return;
    if (status.problem) return drawProblem(ctx, status.problem, time);
    // The bot holds a prop only while it is calmly doing that work.
    if (this.panic > 0 || this.overdrive > 0 || status.state !== 'working') return;
    if (isSilent(status, this.room)) drawStopwatch(ctx, time);
    else if (status.activity) drawActivity(ctx, status.activity, time);
  }

  private drawHelpers(ctx: Ctx, { helpers, agent }: AgentStatus): void {
    helpers.slice(0, MAX_HELPERS_DRAWN).forEach(({ state }, i) => {
      drawHelper(ctx, BOT_COLORS[agent], state, i, this.room.time);
    });
    const more = helpers.length - MAX_HELPERS_DRAWN;
    if (more > 0) drawOutlinedText(ctx, `+${more}`, 80, 68, '#ffffff', INK);
  }
}
