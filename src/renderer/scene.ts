import {
  MIN_SCENE_WIDTH,
  SCENE_HEIGHT,
  type Banner,
  type Mark,
  type Mode,
  type OverlayEvent,
  type Usage,
  type Weapon,
  type Worker,
} from '../shared/types';
import { PROJECT_COLORS, ruleFor, type ProjectRules } from '../shared/projects';
import { say, type Language, type Text } from '../shared/strings';
import { AgentBoard, type AgentStatus, type BaseState } from './agents';
import type { Sfx } from './audio';
import { OfficeCat, type Office } from './cat';
import { Chatter } from './chatter';
import { Desk, describe, type Room, type Sheets } from './desk';
import { bandAt } from './dev-art';
import { drawOutlinedText, drawSmallText, drawText, smallTextWidth, textWidth } from './font';
import { Gauges } from './gauges';
import { Particles } from './particles';
import { Play } from './play';
import { RACK, drawRack } from './props';
import type { Outfit } from './seasons';
import { BOT_COLORS } from './bot-art';
import { BOT_X, DEV_POS, GROUND, INK, STRIKE, drawShadow, type Ctx } from './stage';
import { clockTime } from './time';
import { Whip, drawFlashArc } from './whip';

export type { Sheets } from './desk';

const HITSTOP = 0.075;
const FLASH_ARC = 0.11;
const SHAKE = 0.24;

const COMBO_RESET = 4;
const OVERCLOCK_AT = 5;

const MUG_FOR = 25;
const BANNER_FOR = 5;
/** A sign with news stays longer, because you may not be looking yet. */
const NEWS_FOR = 12;
/** Seconds. A turn as short as this gets a small celebration. */
const BRIEF = 15;

/** Seconds the dev hops after a hit. */
const HURT = 0.6;
/** Between two turns the music goes on for this many seconds. */
const ENCORE = 8;
/** What flies off the duster. */
const PLUMES = ['#b5452c', '#eda04a', '#7a2620'];

/** How far each desk stands from the right-most one. The rack fits between the first two. */
const DESK_OFFSETS = [0, -140, -256] as const;
/** The least room the whip needs between the dev and the nearest desk. */
const AISLE = 60;
/** How far the dev and the whip on the floor reach from the left edge. */
const DEV_ROOM = 96;

const MODE_TEXTS: Record<Mode, Text> = {
  plan: 'plan mode',
  edits: 'edits without asking',
  auto: 'auto mode',
  bypass: 'asks for nothing',
};

/** One line in the list of sessions. */
export interface SessionRow {
  agent: Worker;
  session: string;
  /** Of the project, or else of the agent. */
  color: string;
  name: string;
  text: string;
  canOpen: boolean;
  mark: Mark | null;
}

/** What happens in the scene that is worth counting. */
export interface SceneEvents {
  hit(combo: number): void;
  coffee(endedStrike: boolean): void;
}

/** Owns all scene state. `update` advances time, `draw` paints one frame. */
export class Scene implements Room {
  readonly particles = new Particles();
  private readonly board = new AgentBoard();
  private readonly chatter: Chatter;
  private readonly desks: readonly [Desk, ...Desk[]];
  private readonly whipping: Whip<Desk>;
  /** The other way round: a bot that has waited for too long whips the dev. */
  private readonly comeback: Whip<Desk>;
  private readonly cat = new OfficeCat();
  private readonly play: Play;

  /** Art pixels between the dev and the right-most desk beyond the minimum width. */
  private gap = 0;
  private maxDesks = 1;
  private hitstop = 0;
  private shake = 0;
  private arc = 0;
  private hurt = 0;
  /** Seconds since somebody last worked. */
  private sinceWork = Number.POSITIVE_INFINITY;

  private combo = 0;
  sinceWhip = Number.POSITIVE_INFINITY;
  /** Whether this combo has already had its `OVERCLOCKED!` fanfare. */
  private fanfared = false;

  time = 0;
  private mugLeft = 0;
  private banner = { head: '', title: '', left: 0, total: BANNER_FOR };
  /** When the countdown ends, in milliseconds. */
  deadline: number | null = null;
  private readonly gauges: Gauges;

  weapon: Weapon = 'whip';
  outfit: Outfit = 'plain';
  dark = false;
  calm = false;
  language: Language = 'en';
  silenceAfter = 5;
  officeCat = true;
  revenge = true;
  projects: ProjectRules = {};

  constructor(
    public sheets: Sheets,
    private readonly sfx: Sfx,
    private readonly events: SceneEvents,
  ) {
    this.gauges = new Gauges(this.board);
    this.chatter = new Chatter((speaker, line) => sfx.speak(speaker, line));
    const [first, ...others] = DESK_OFFSETS;
    this.desks = [new Desk(first, this), ...others.map((offset) => new Desk(offset, this))];
    this.whipping = new Whip<Desk>(
      this.desks[0],
      (seconds) => sfx.swoosh(seconds),
      (desk) => this.strike(desk),
    );
    this.comeback = new Whip<Desk>(
      this.desks[0],
      (seconds) => sfx.swoosh(seconds, true),
      (desk) => this.strikeBack(desk),
    );
    this.play = new Play(
      (x, y) => this.particles.dust(x, y, 4),
      () => sfx.key(),
    );
    this.seatEveryone();
  }

  resize(width: number): void {
    this.gap = Math.max(0, width - MIN_SCENE_WIDTH);
    this.whipping.gap = this.comeback.gap = this.gap;
    this.sfx.spread = this.whipping.distance;
    this.arrange();
  }

  /** The most sessions to show at a desk of their own, as far as the screen has room. */
  set deskLimit(count: number) {
    this.maxDesks = count;
    this.arrange();
  }

  private arrange(): void {
    const fitting = DESK_OFFSETS.filter((offset) => offset === 0 || this.gap + offset >= AISLE);
    this.board.resize(Math.min(this.maxDesks, fitting.length));
    this.seatEveryone();
  }

  /** What every busy or waiting session is up to, for the list. */
  get sessions(): SessionRow[] {
    return this.board.active.map((status) => this.row(status));
  }

  /** How much of the account's limits is used, for the end of the list. */
  get limits(): string[] {
    return this.gauges.lines(this.language);
  }

  private row(status: AgentStatus): SessionRow {
    const { agent, session, canOpen, mark, name, branch, mode, context } = status;
    const project = status.nick ?? status.project;
    const { language } = this;
    const doing =
      describe(status, this) ?? say(language, status.state === 'idle' ? 'resting' : status.state);
    const known = context === null ? doing : say(language, '{0}, {1}% full', doing, context);
    const text = mode ? `${known}, ${say(language, MODE_TEXTS[mode])}` : known;
    const title = project ?? name ?? agent;
    const color = this.colorOf(status.project) ?? BOT_COLORS[agent].light;
    return { agent, session, color, canOpen, mark, name: branch ? `${title} (${branch})` : title, text };
  }

  mark({ agent, session }: Pick<SessionRow, 'agent' | 'session'>, mark: Mark | null): void {
    this.board.mark(agent, session, mark);
    this.seatEveryone();
  }

  /** How far the desks in use, and what stands next to them, reach from the right edge. */
  get deskWidth(): number {
    return Math.max(...this.desks.map((desk) => desk.width));
  }

  /** The session whose bubble covers this point, if its app can be opened. */
  openableAt(x: number, y: number): SessionRow | null {
    const status = this.desks.find((desk) => desk.bubbleCovers(x - this.gap, y))?.status;
    return status?.canOpen ? this.row(status) : null;
  }

  get frameRate(): number {
    if (this.whipping.moving || this.comeback.moving) return 60;
    if (this.shake > 0 || this.hitstop > 0 || this.hurt > 0) return 60;
    const { banner, mugLeft, particles, play } = this;
    const lively = banner.left > 0 || mugLeft > 0 || particles.count > 0 || play.active;
    return Math.max(lively ? 30 : 12, this.officeCat ? this.cat.frameRate : 0, ...this.desks.map((desk) => desk.frameRate));
  }

  // -- Room -----------------------------------------------------------------

  get limitEnds(): number | null {
    return this.gauges.resetOf();
  }

  /** The colour you gave to a project. */
  colorOf(project: string | null): string | null {
    const { color } = ruleFor(this.projects, project);
    return color ? PROJECT_COLORS[color] : null;
  }

  get overclocked(): boolean {
    return this.combo >= OVERCLOCK_AT;
  }

  get mugs(): boolean {
    return this.mugLeft > 0;
  }

  get frozen(): boolean {
    return this.hitstop > 0;
  }

  since(time: number): number {
    return this.board.since(time);
  }

  /** Several keyboards at once would be a racket, so only one can be heard. */
  keyPressed(desk: Desk): void {
    if (desk === this.currentDesk) this.sfx.key();
  }

  recovered(desk: Desk): void {
    this.chatter.recovered(desk.agent, desk.temper.onStrike ? 'refuse' : 'reply');
  }

  // -- What happens ---------------------------------------------------------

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
    this.sfx.news('question');
    this.chatter.hear(event);
  }

  coffee(): void {
    if (this.mugLeft > MUG_FOR - 3) return;
    this.mugLeft = MUG_FOR;
    const ended = this.desks.filter((desk) => desk.status && desk.coffee()).length > 0;
    this.chatter.react(this.currentDesk.agent, 'thanks');
    this.events.coffee(ended);
  }

  celebrate(title: Text): void {
    this.showBanner('ACHIEVEMENT!', say(this.language, title), BANNER_FOR);
    this.sfx.unlock();
  }

  /** Today is your birthday. */
  congratulate(): void {
    this.showBanner('HAPPY BIRTHDAY!', say(this.language, 'Have a great day!'), NEWS_FOR);
    this.particles.confetti(BOT_X, 46, 45);
    this.particles.confetti(DEV_POS.x + 27 - this.gap, 40, 45);
    this.sfx.birthday();
  }

  /** Returns whether there is a cat at this point. It likes that. */
  stroke(x: number, y: number): boolean {
    const { head } = this.cat;
    if (!this.officeCat || !head || !this.cat.covers(x - this.gap, y)) return false;
    this.cat.stroke();
    this.particles.hearts(head.x, head.y, 4);
    this.sfx.purr();
    return true;
  }

  /** The countdown is over. */
  alarm(): void {
    this.showBanner('DEADLINE!', say(this.language, 'Time is up!'), BANNER_FOR);
    this.sfx.alarm();
  }

  /** A sign with news from the main process. */
  announce({ head, text }: Banner): void {
    this.showBanner(head, text, NEWS_FOR);
  }

  private showBanner(head: string, title: string, seconds: number): void {
    this.banner = { head, title, left: seconds, total: seconds };
  }

  /** Context and limits, as Claude Code reports them. The bot speaks up when they run low. */
  measure(usage: Usage, quietly = false): void {
    const warning = this.gauges.read(usage);
    if (!warning || quietly) return;
    const seated = this.desks.filter(({ status }) => status?.agent === 'claude');
    const desk = seated.find(({ status }) => status?.session === usage.session);
    (desk ?? (warning.account ? seated[0] : undefined))?.say(warning.text, warning.percent);
  }

  /** At the desk under `x`, or else at the one that matters most. */
  whip(x?: number): void {
    const clicked =
      x === undefined ? undefined : this.desks.find((desk) => desk.covers(x - this.gap));
    this.combo += 1;
    this.chatter.whip();
    this.sinceWhip = 0;
    this.whipping.crack(clicked ?? this.currentDesk, this.combo > 1);
  }

  private get currentDesk(): Desk {
    return this.desks[this.board.currentSeat] ?? this.desks[0];
  }

  private enter(event: OverlayEvent, state: BaseState): void {
    const slept = this.deskOf(event)?.status?.problem === 'limit';
    const shown = this.board.report(event, state, event.label ?? null);
    this.particles.clearSnores();
    this.seatEveryone();
    if (event.mark === 'muted') return;
    // An answer after a few seconds is no reason for a party.
    const brief = state === 'done' && event.took !== undefined && event.took < BRIEF;
    this.chatter.hear(brief ? { ...event, state: 'idle' } : event);
    const at = this.deskOf(event);
    if (slept && event.newTurn) at?.say('Good morning!');
    const x = BOT_X + (at ?? this.desks[0]).offset;
    if (state === 'idle' && event.label) {
      this.sfx.news('question');
    } else if (state === 'done') {
      this.sfx.news('done', brief);
      // Someone without a desk finished: celebrate in their colours, at someone else's desk.
      const { body, light } = BOT_COLORS[event.agent];
      if (shown) this.particles.confetti(x, 46, brief ? 12 : 45);
      else this.particles.confetti(x, 46, brief ? 8 : 24, [body, light, '#ffffff']);
    } else if (state === 'idle' && event.background) {
      this.sfx.news('done', true);
    } else if (state === 'error' && shown) {
      this.sfx.news('error');
      this.particles.soot(x, 42, 9);
    }
  }

  private deskOf({ agent, session }: OverlayEvent): Desk | undefined {
    return this.desks.find(
      ({ status }) => status?.agent === agent && status.session === session.split('/')[0],
    );
  }

  private seatEveryone(): void {
    const { seated } = this.board;
    this.desks.forEach((desk, i) => desk.seat(seated[i] ?? null));
  }

  // -- Simulation -----------------------------------------------------------

  update(dt: number): void {
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }
    this.time += dt;
    this.mugLeft -= dt;
    this.banner.left -= dt;
    this.sinceWhip += dt;
    if (this.sinceWhip > COMBO_RESET) {
      this.combo = 0;
      this.fanfared = false;
    }
    this.shake = Math.max(0, this.shake - dt);
    this.arc = Math.max(0, this.arc - dt);
    this.hurt = Math.max(0, this.hurt - dt);
    this.board.update();
    this.seatEveryone();
    this.chatter.update();
    this.whipping.update(dt);
    this.avenge();
    this.comeback.update(dt);
    for (const desk of this.desks) {
      desk.arm = this.comeback.moving && desk === this.comeback.target ? this.reaching : null;
      desk.update(dt);
    }
    this.play.update(dt, this.desks);
    if (this.officeCat) this.cat.update(dt, this.office);
    const busy = this.desks.some(({ status }) => status?.state === 'working');
    this.sinceWork = busy ? 0 : this.sinceWork + dt;
    this.sfx.accompany(this.sinceWork < ENCORE);
    this.particles.update(dt);
  }

  private get reaching(): Desk['arm'] {
    const { devAnimation } = this.comeback;
    return devAnimation === 'windup' ? 'up' : devAnimation === 'crack' ? 'out' : 'down';
  }

  private get office(): Office {
    const desksFrom = MIN_SCENE_WIDTH - this.deskWidth;
    return {
      desksFrom,
      free: this.gap + desksFrom - DEV_ROOM,
      keyboardFree: this.desks[0].napping && !this.mugs,
    };
  }

  /** The most patient bot has had enough, and picks up the whip. */
  private avenge(): void {
    if (!this.revenge || this.comeback.moving || this.whipping.moving) return;
    const desk = this.desks.find((one) => one.fedUp);
    if (!desk) return;
    desk.avenge();
    this.comeback.crack(desk, false);
  }

  private strikeBack(desk: Desk): void {
    this.hitstop = HITSTOP;
    this.shake = this.calm ? 0 : SHAKE;
    this.hurt = HURT;
    const x = DEV_POS.x + 27 - this.gap;
    this.particles.sweat(x, 50, 8);
    this.particles.dust(x, GROUND - 2, 12);
    this.cat.startle();
    this.sfx.payback(desk.agent);
  }

  private strike(desk: Desk): void {
    // A feather only tickles, and wind only cools.
    const gentle = this.weapon === 'feather' || this.weapon === 'fan';
    this.hitstop = gentle ? 0 : HITSTOP;
    this.shake = gentle || this.calm ? 0 : SHAKE;
    this.arc = this.weapon === 'whip' && !this.calm ? FLASH_ARC : 0;
    desk.hit();
    if (!gentle) this.cat.startle();
    if (this.weapon === 'duster') {
      this.particles.confetti(desk.offset + STRIKE.x, STRIKE.y - 8, 12, PLUMES);
    }
    this.events.hit(this.combo);
    this.particles.clearSnores();
    this.sfx.hit(this.weapon, Math.min(1, this.combo / OVERCLOCK_AT), desk.agent);
    if (this.overclocked && !this.fanfared) {
      this.fanfared = true;
      this.sfx.overclock();
    } else if (this.combo > 1) {
      this.sfx.combo(this.combo);
    }
  }

  // -- Drawing --------------------------------------------------------------

  draw(ctx: Ctx): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, MIN_SCENE_WIDTH + this.gap, SCENE_HEIGHT);
    if (this.shake > 0 && this.hitstop <= 0) {
      const power = Math.ceil((this.shake / SHAKE) * (this.overclocked ? 4 : 3));
      const jolt = (): number => Math.round((Math.random() * 2 - 1) * power);
      ctx.translate(jolt(), jolt());
    }

    const { whipping } = this;
    const swing = (): void => whipping.draw(ctx, this.weapon, this.time);
    const onBotSide = (paint: () => void): void => {
      ctx.translate(this.gap, 0);
      paint();
      ctx.translate(-this.gap, 0);
    };
    drawShadow(ctx, DEV_POS.x + 11, 32);
    if (whipping.behindDev) swing();
    this.drawDev(ctx);
    if (this.deadline !== null) this.drawCountdown(ctx, this.deadline);
    // The lash passes behind the desks on its way, and wraps around the one it is meant for.
    const target = this.desks.indexOf(whipping.target);
    onBotSide(() => {
      if (this.board.standing > 0) {
        drawShadow(ctx, RACK.x - 1, RACK.width + 2);
        drawRack(ctx, this.board.active, this.time, this.calm);
      }
      if (this.comeback.behindDev) this.drawComeback(ctx);
      this.desks.slice(0, target + 1).forEach((desk) => desk.draw(ctx));
    });
    if (!whipping.behindDev) swing();
    onBotSide(() => {
      this.desks.slice(target + 1).forEach((desk) => desk.draw(ctx));
      this.desks.forEach((desk) => desk.drawMug(ctx));
      this.play.draw(ctx, this.time);
      if (this.officeCat) this.cat.draw(ctx);
      if (this.comeback.moving && !this.comeback.behindDev) this.drawComeback(ctx);
      if (this.arc > 0) {
        ctx.translate(whipping.target.offset, 0);
        drawFlashArc(ctx, this.arc / FLASH_ARC);
        ctx.translate(-whipping.target.offset, 0);
      }
      this.particles.draw(ctx);
      this.drawBubbles(ctx);
    });
    // The HUD sits near the edge, so the shake would push it out of the window.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawCombo(ctx);
    this.drawBanner(ctx);
  }

  private drawDev(ctx: Ctx): void {
    const hop = Math.round(Math.sin((this.hurt / HURT) * Math.PI) * 9);
    const flash = this.frozen && this.hurt === HURT && !this.calm ? '#ffffff' : undefined;
    const { x, y } = DEV_POS;
    this.sheets.dev.draw(ctx, this.whipping.devAnimation, this.time, x, y - hop, flash);
    if (this.hurt === 0) return;
    const text = say(this.language, 'Ouch!');
    const left = Math.max(2, x + 27 - Math.floor(textWidth(text) / 2));
    drawOutlinedText(ctx, text, left, y - 13 - hop, '#ffd166', INK);
  }

  /** The lash of a bot is the one of the dev, seen in a mirror. */
  private drawComeback(ctx: Ctx): void {
    ctx.save();
    ctx.translate(MIN_SCENE_WIDTH + this.comeback.target.offset, 0);
    ctx.scale(-1, 1);
    this.comeback.draw(ctx, 'whip', this.time);
    ctx.restore();
  }

  /** On the headband, or over the head of a dev that was not drawn by us. */
  private drawCountdown(ctx: Ctx, deadline: number): void {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const text = clockTime(left);
    const urgent = left <= 60;
    const lit = this.calm || Math.floor(this.time * 2) % 2 === 0;
    const color = urgent && lit ? '#ffd166' : '#ffffff';
    if (this.sheets.band) {
      const { x, y } = bandAt(this.whipping.devAnimation, this.time);
      const start = DEV_POS.x + x - Math.floor(smallTextWidth(text) / 2);
      drawSmallText(ctx, text, start, DEV_POS.y + y, color);
    } else {
      const start = DEV_POS.x + 27 - Math.floor(textWidth(text) / 2);
      drawOutlinedText(ctx, text, start, DEV_POS.y - 10, color, INK);
    }
  }

  private drawBubbles(ctx: Ctx): void {
    this.desks.forEach((desk, i) => desk.drawBubble(ctx, i > 0));
  }

  private drawBanner(ctx: Ctx): void {
    const { head, title, left, total } = this.banner;
    if (left <= 0) return;
    // Slides down at first and back up at the end.
    const y = 40 - Math.round(Math.max(0, 1 - left * 4, 1 - (total - left) * 4) * 60);
    const x = 98;
    const width = Math.max(textWidth(title), 66) + 10;
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y - 1, width + 2, 24);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(x, y, width, 22);
    ctx.fillStyle = '#fff8f0';
    ctx.fillRect(x + 1, y + 1, width - 2, 20);
    drawSmallText(ctx, head, x + 5, y + 3, '#e07a4b');
    drawText(ctx, title, x + 5, y + 11, INK);
  }

  private drawCombo(ctx: Ctx): void {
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
