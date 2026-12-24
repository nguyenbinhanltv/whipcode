import {
  BIG_TEXT_ROOM,
  MIN_SCENE_WIDTH,
  SCENE_HEIGHT,
  type Banner,
  type Hit,
  type Lines,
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
import { FinalBlow, finisherFor, type Finisher } from './finishers';
import { drawOutlinedText, drawSmallText, drawText, smallTextWidth, textWidth } from './font';
import { Gauges } from './gauges';
import { Particles } from './particles';
import { Play } from './play';
import { RACK, drawNote, drawRack } from './props';
import type { Outfit } from './seasons';
import { BOT_COLORS } from './bot-art';
import { BOT_X, DEV_POS, GROUND, INK, STRIKE, box, drawShadow, type Ctx } from './stage';
import { signOf, type StateSign } from './state-signs';
import { Surprises } from './surprises';
import { clockTime } from './time';
import { Whip, drawFlashArc } from './whip';

export type { Sheets } from './desk';

const HITSTOP = 0.075;
const FLASH_ARC = 0.11;
const SHAKE = 0.24;

const COMBO_RESET = 4;
const OVERCLOCK_AT = 5;
/** Seconds a whip may be early or late and still be on the beat. */
const ON_BEAT = 0.1;
/** Pulled back less than this, a whip is an ordinary one. */
const LEAST_PULL = 0.15;

const MUG_FOR = 25;
const BANNER_FOR = 5;
/** A sign with news stays longer, because you may not be looking yet. */
const NEWS_FOR = 12;
/** What is left of a sign when the next one is waiting. */
const HURRY = 2.5;
const SIGNS_WAITING = 4;
const SHOUT_FOR = 1.6;
/** Seconds. A turn as short as this gets a small celebration. */
const BRIEF = 15;

/** Seconds the dev hops after a hit. */
const HURT = 0.6;
/** Between two turns the music goes on for this many seconds. */
const ENCORE = 8;
/** What flies about after a hit at full force. */
const SPLINTERS = ['#ffd166', '#ffffff', '#ff8a3d'];
/** What flies off the duster. */
const PLUMES = ['#b5452c', '#eda04a', '#7a2620'];

/** How far each desk stands from the right-most one. The rack fits between the first two. */
const DESK_OFFSETS = [0, -140, -256] as const;
/** The same for bubbles that are twice as wide. */
const BIG_DESK_OFFSETS = [0, -280, -512] as const;
/** The least room the whip needs between the dev and the nearest desk. */
const AISLE = 60;
/** The room between the dev and the desks when they stand close. */
const CLOSE_AISLE = 34;
/** How fast the dev walks over when a desk comes or goes, in art pixels per second. */
const WALK = 260;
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
  sign: StateSign;
  canOpen: boolean;
  mark: Mark | null;
}

/** What happens in the scene that is worth counting. */
export interface SceneEvents {
  hit(hit: Hit): void;
  coffee(endedStrike: boolean): void;
  stroke(): void;
}

interface Sign {
  head: string;
  title: string;
  seconds: number;
  /** When it appears. */
  onShow?: () => void;
}

/** Any of them, but not the same as the last time. */
function another(lines: readonly string[], last: string): string {
  const others = lines.filter((line) => line !== last);
  return others[Math.floor(Math.random() * others.length)] ?? last;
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
  private readonly finale: FinalBlow;
  private readonly trouble: Surprises;

  /** Art pixels between the dev and the right-most desk beyond the minimum width, now and at most. */
  private gap = 0;
  private maxGap = 0;
  private maxDesks = 1;
  private hitstop = 0;
  private shake = 0;
  private arc = 0;
  private hurt = 0;
  /** Seconds since somebody last worked. */
  private sinceWork = Number.POSITIVE_INFINITY;

  private combo = 0;
  /** Whips in a row on the beat of the music. */
  private groove = 0;
  /** How far the whip is pulled back, and how far it was for the one in the air. Both 0 to 1. */
  private pulled = 0;
  private force = 0;
  /** What the next hit ends with. */
  private finisher: Finisher | null = null;
  private shout = { text: '', left: 0 };
  sinceWhip = Number.POSITIVE_INFINITY;
  /** The last one landed at full force. */
  private full = false;
  /** Whether this combo has already had its `OVERCLOCKED!` fanfare. */
  private fanfared = false;

  time = 0;
  private mugLeft = 0;
  private banner = { head: '', title: '', left: 0, total: BANNER_FOR };
  private readonly signs: Sign[] = [];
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
  surprises = true;
  lines: Lines = { shout: [], answer: [], done: [] };
  projects: ProjectRules = {};
  stateSigns = false;
  private isBig = false;
  private isClose = false;
  private isSwapped = false;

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
    this.finale = new FinalBlow((kind, offset) => this.finish(kind, offset));
    this.trouble = new Surprises({
      remark: (text) => this.currentDesk.say(text),
      solved: (kind, x, y) => {
        if (kind === 'printer') this.particles.confetti(x, y, 14, ['#ffffff', '#d8dcea']);
        else if (kind === 'standup') this.particles.confetti(x, y - 12, 14);
        else this.particles.sparks(x, y - 12, 8);
        sfx.fixed();
      },
    });
    this.seatEveryone();
  }

  /** `width` is that of the whole canvas, in art pixels. */
  resize(width: number): void {
    this.maxGap = Math.max(0, width - MIN_SCENE_WIDTH);
    this.arrange();
    this.stand(this.wantedGap);
  }

  /** The dev stands this far from the desks. */
  private stand(gap: number): void {
    this.gap = gap;
    this.whipping.gap = this.comeback.gap = gap;
    this.sfx.spread = this.whipping.distance * (this.isSwapped ? -1 : 1);
  }

  private get wantedGap(): number {
    if (!this.isClose) return this.maxGap;
    const needed = DEV_ROOM + CLOSE_AISLE + this.deskWidth - MIN_SCENE_WIDTH;
    return Math.max(0, Math.min(this.maxGap, needed));
  }

  /** While they stand close, the dev makes room for a new desk, and comes back when it is gone. */
  private walk(dt: number): void {
    const way = this.wantedGap - this.gap;
    if (way === 0 || this.whipping.moving || this.comeback.moving || this.pulled > 0) return;
    const step = this.calm ? Infinity : Math.max(1, Math.round(WALK * dt));
    this.stand(this.gap + Math.sign(way) * Math.min(Math.abs(way), step));
  }

  /** The two stand next to each other. */
  set close(close: boolean) {
    if (close === this.isClose) return;
    this.isClose = close;
    this.stand(this.wantedGap);
  }

  /** Everybody has changed places, as in a mirror. */
  get swapped(): boolean {
    return this.isSwapped;
  }

  set swapped(swapped: boolean) {
    this.isSwapped = swapped;
    this.stand(this.gap);
  }

  get bigText(): boolean {
    return this.isBig;
  }

  set bigText(big: boolean) {
    if (big === this.isBig) return;
    this.isBig = big;
    this.desks.forEach((desk, i) => {
      desk.offset = (big ? BIG_DESK_OFFSETS : DESK_OFFSETS)[i] ?? 0;
    });
    this.arrange();
    this.stand(this.wantedGap);
  }

  /** From the dev's edge of the scene to the bots'. The canvas may be wider. */
  get width(): number {
    return MIN_SCENE_WIDTH + this.gap;
  }

  /** The rows above the usual ones. */
  get headroom(): number {
    return this.isBig ? BIG_TEXT_ROOM : 0;
  }

  /** The empty columns between the edge of the canvas and the dev. */
  get margin(): number {
    return this.maxGap - this.gap;
  }

  /** The columns of the canvas that belong to the scene. */
  get cut(): { left: number; width: number } {
    return { left: this.isSwapped ? 0 : this.margin, width: this.width };
  }

  /** From a pixel of the canvas to a place in the scene. */
  locate(column: number, row: number): { x: number; y: number } {
    const fromDevSide = this.isSwapped ? MIN_SCENE_WIDTH + this.maxGap - 1 - column : column;
    return { x: fromDevSide - this.margin, y: row - this.headroom };
  }

  /** Makes a canvas take places in the scene. */
  place(ctx: Ctx): void {
    const { margin, headroom } = this;
    if (this.isSwapped) ctx.setTransform(-1, 0, 0, 1, MIN_SCENE_WIDTH + this.maxGap - margin, headroom);
    else ctx.setTransform(1, 0, 0, 1, margin, headroom);
  }

  /** The most sessions to show at a desk of their own, as far as the screen has room. */
  set deskLimit(count: number) {
    this.maxDesks = count;
    this.arrange();
  }

  private arrange(): void {
    const fitting = this.desks.filter(({ offset }) => offset === 0 || this.maxGap + offset >= AISLE);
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
    const { agent, session, canOpen, mark, name, branch, machine, mode, context, level } = status;
    const project = status.nick ?? status.project;
    const { language } = this;
    const doing =
      describe(status, this) ?? say(language, status.state === 'idle' ? 'resting' : status.state);
    const known = context === null ? doing : say(language, '{0}, {1}% full', doing, context);
    const text = [
      known,
      ...(mode ? [say(language, MODE_TEXTS[mode])] : []),
      ...(level !== null && level > 1 ? [say(language, 'level {0}', level)] : []),
    ].join(', ');
    const title = project ?? name ?? agent;
    const color = this.colorOf(status.project) ?? BOT_COLORS[agent].light;
    const place = [branch, machine].filter(Boolean).join(', ');
    const sign = signOf(status);
    return { agent, session, color, sign, canOpen, mark, name: place ? `${title} (${place})` : title, text };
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

  /** The lights are out in the whole office. */
  get powerCut(): boolean {
    return this.trouble.kind === 'blackout';
  }

  get frameRate(): number {
    if (this.whipping.moving || this.comeback.moving || this.gap !== this.wantedGap) return 60;
    if (this.shake > 0 || this.hitstop > 0 || this.hurt > 0 || this.finale.active) return 60;
    const { banner, mugLeft, particles, play } = this;
    const dancing = this.sinceWhip < COMBO_RESET && this.sfx.offBeat !== null;
    const lively =
      banner.left > 0 || mugLeft > 0 || particles.count > 0 || play.active || this.trouble.active || dancing;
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
    const { answer } = this.lines;
    if (answer.length > 0 && !desk.temper.onStrike) desk.tell(another(answer, ''));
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
    const onShow = (): void => this.sfx.unlock();
    this.showBanner({ head: 'ACHIEVEMENT!', title: say(this.language, title), seconds: BANNER_FOR, onShow });
  }

  /** Today is your birthday. */
  congratulate(): void {
    const title = say(this.language, 'Have a great day!');
    this.showBanner({ head: 'HAPPY BIRTHDAY!', title, seconds: NEWS_FOR });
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
    this.events.stroke();
    return true;
  }

  /** Returns whether there was something to fix at this point. */
  fix(x: number, y: number): boolean {
    return this.trouble.fix(x - this.gap, y);
  }

  /** The countdown is over. */
  alarm(): void {
    // This one cannot wait.
    this.banner.left = 0;
    this.showBanner({ head: 'DEADLINE!', title: say(this.language, 'Time is up!'), seconds: BANNER_FOR });
    this.sfx.alarm();
  }

  /** A sign with news from the main process. */
  announce({ head, text, cheer }: Banner): void {
    if (!cheer) return this.showBanner({ head, title: text, seconds: NEWS_FOR });
    const onShow = (): void => {
      this.sfx.unlock();
      const { project } = cheer;
      const desk = this.desks.find(({ status }) => status?.project === project);
      if (project === undefined) this.particles.confetti(DEV_POS.x + 27 - this.gap, 40, 30);
      else if (desk) this.particles.confetti(BOT_X + desk.offset, 46, 45);
    };
    this.showBanner({ head, title: text, seconds: BANNER_FOR, onShow });
  }

  /** One sign after the other. */
  private showBanner(sign: Sign): void {
    if (this.banner.left <= 0) return this.raise(sign);
    this.signs.push(sign);
    if (this.signs.length > SIGNS_WAITING) this.signs.shift();
    this.banner.left = Math.min(this.banner.left, HURRY);
  }

  private raise({ head, title, seconds, onShow }: Sign): void {
    this.banner = { head, title, left: seconds, total: seconds };
    onShow?.();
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
    const clicked = x === undefined ? undefined : this.deskAt(x);
    this.swing(clicked ?? this.currentDesk, 0);
  }

  private deskAt(x: number): Desk | undefined {
    return this.desks.find((desk) => desk.covers(x - this.gap));
  }

  /** Whether you can take the whip in your own hand here. */
  grips(x: number): boolean {
    return x < DEV_ROOM && !this.deskAt(x);
  }

  /** You pull the whip back, from 0 to 1. */
  pull(power: number): void {
    this.pulled = power < LEAST_PULL ? 0 : power;
    this.whipping.pull(this.pulled);
  }

  /** You let go of it. */
  release(): void {
    const force = this.pulled;
    this.pull(0);
    this.swing(this.currentDesk, force);
  }

  private swing(desk: Desk, force: number): void {
    const { offBeat } = this.sfx;
    const onBeat = offBeat !== null && Math.abs(offBeat) <= ON_BEAT;
    this.groove = onBeat ? this.groove + 1 : 0;
    if (onBeat) this.sfx.groove(this.groove);
    const before = this.combo;
    this.combo += force >= 1 ? 2 : 1;
    this.finisher = finisherFor(before, this.combo) ?? this.finisher;
    this.force = force;
    const { shout } = this.lines;
    if (shout.length > 0) this.shout = { text: another(shout, this.shout.text), left: SHOUT_FOR };
    this.chatter.whip();
    this.sinceWhip = 0;
    if (force > 0) this.whipping.release(desk);
    else this.whipping.crack(desk, this.combo > 1);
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
    if (state === 'done' && this.lines.done.length > 0) at?.tell(another(this.lines.done, ''));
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
    if (this.banner.left <= 0) {
      const next = this.signs.shift();
      if (next) this.raise(next);
    }
    this.shout.left -= dt;
    // Holding the whip back is part of the combo.
    if (this.pulled === 0) this.sinceWhip += dt;
    if (this.sinceWhip > COMBO_RESET) {
      this.combo = this.groove = 0;
      this.fanfared = this.full = false;
    }
    this.shake = Math.max(0, this.shake - dt);
    this.arc = Math.max(0, this.arc - dt);
    this.hurt = Math.max(0, this.hurt - dt);
    this.board.update();
    this.seatEveryone();
    this.walk(dt);
    this.chatter.update();
    this.whipping.update(dt);
    this.avenge();
    this.comeback.update(dt);
    this.finale.update(dt);
    for (const desk of this.desks) {
      desk.standing = this.trouble.kind === 'standup';
      desk.arm = this.comeback.moving && desk === this.comeback.target ? this.reaching : null;
      desk.update(dt);
    }
    this.play.update(dt, this.desks);
    if (this.officeCat) this.cat.update(dt, this.office);
    const busy = this.desks.some(({ status }) => status?.state === 'working');
    const asked = this.desks.some((desk) => desk.needsYou);
    this.trouble.update(dt, { ...this.office, carefree: this.surprises && busy && !asked });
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
    const { force } = this;
    this.force = 0;
    this.hitstop = gentle ? 0 : HITSTOP * (1 + force * 0.6);
    this.shake = gentle || this.calm ? 0 : SHAKE * (1 + force * 0.6);
    this.arc = this.weapon === 'whip' && !this.calm ? FLASH_ARC : 0;
    desk.hit();
    if (!gentle) this.cat.startle();
    if (this.weapon === 'duster') {
      this.particles.confetti(desk.offset + STRIKE.x, STRIKE.y - 8, 12, PLUMES);
    }
    if (force >= 1) this.particles.confetti(desk.offset + STRIKE.x + 6, STRIKE.y, 16, SPLINTERS);
    this.full = force >= 1;
    this.events.hit({ combo: this.combo, groove: this.groove, full: this.full });
    this.particles.clearSnores();
    this.sfx.hit(this.weapon, Math.min(1, this.combo / OVERCLOCK_AT), desk.agent);
    if (this.overclocked && !this.fanfared) {
      this.fanfared = true;
      this.sfx.overclock();
    } else if (this.combo > 1 && this.groove === 0) {
      this.sfx.combo(this.combo);
    }
    if (this.finisher) this.finale.start(this.finisher, desk.offset);
    this.finisher = null;
  }

  /** The big ending of a combo comes down on a desk. */
  private finish(kind: Finisher, offset: number): void {
    const x = offset + BOT_X;
    this.shake = this.calm ? 0 : SHAKE * 1.5;
    this.desks.find((desk) => desk.offset === offset)?.jump();
    if (kind === 'lightning') {
      this.particles.soot(x, 44, 10);
      this.particles.sparks(x, 56, 10);
    } else {
      this.particles.dust(x - 26, GROUND - 14, 12);
      this.particles.dust(x + 26, GROUND - 14, 12);
    }
    this.cat.startle();
    this.sfx.finish(kind);
  }

  // -- Drawing --------------------------------------------------------------

  draw(ctx: Ctx): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    this.place(ctx);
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
    else if (this.isSwapped && this.sheets.band) this.drawOnBand(ctx, 'DEADLINE', '#ffffff');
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
    });
    this.trouble.dim(ctx, this.width, SCENE_HEIGHT);
    onBotSide(() => {
      this.trouble.draw(ctx, this.calm);
      this.finale.draw(ctx, this.calm);
      if (this.arc > 0) {
        ctx.translate(whipping.target.offset, 0);
        drawFlashArc(ctx, this.arc / FLASH_ARC);
        ctx.translate(-whipping.target.offset, 0);
      }
      this.particles.draw(ctx);
      this.drawBubbles(ctx);
    });
    // The HUD sits near the edge, so the shake would push it out of the window.
    this.place(ctx);
    if (this.pulled > 0) this.drawForce(ctx);
    this.drawShout(ctx);
    this.drawCombo(ctx);
    this.drawBanner(ctx);
  }

  /** How high the dev is in the air after a hit. */
  private get hop(): number {
    return Math.round(Math.sin((this.hurt / HURT) * Math.PI) * 9);
  }

  private drawDev(ctx: Ctx): void {
    const { hop } = this;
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
    if (this.sheets.band) return this.drawOnBand(ctx, text, color);
    const start = DEV_POS.x + 27 - Math.floor(textWidth(text) / 2);
    drawOutlinedText(ctx, text, start, DEV_POS.y - 10 - this.hop, color, INK);
  }

  private drawOnBand(ctx: Ctx, text: string, color: string): void {
    const { x, y } = bandAt(this.whipping.devAnimation, this.time);
    const start = DEV_POS.x + x - Math.floor(smallTextWidth(text) / 2);
    drawSmallText(ctx, text, start, DEV_POS.y + y - this.hop, color);
  }

  private drawBubbles(ctx: Ctx): void {
    this.desks.forEach((desk, i) => desk.drawBubble(ctx, i > 0));
  }

  private drawBanner(ctx: Ctx): void {
    const { head, title, left, total } = this.banner;
    if (left <= 0) return;
    // Slides down at first and back up at the end.
    const y = -24 - Math.round(Math.max(0, 1 - left * 4, 1 - (total - left) * 4) * 60);
    const width = Math.max(textWidth(title), 66) + 12;
    const size = this.isBig ? 2 : 1;
    ctx.save();
    ctx.translate(this.signPost(width * size), 63);
    ctx.scale(size, size);
    box(ctx, 0, y, width, 24, INK);
    box(ctx, 1, y + 1, width - 2, 22, '#ffd166');
    box(ctx, 2, y + 2, width - 4, 20, '#fff8f0');
    // In a mirrored picture, the text starts at the other end.
    const at = (wide: number): number => (this.isSwapped ? width - 6 - wide : 6);
    drawSmallText(ctx, head, at(smallTextWidth(head)), y + 4, '#e07a4b');
    drawText(ctx, title, at(textWidth(title)), y + 12, INK);
    ctx.restore();
  }

  /** Where a sign of this width goes: next to the dev, on whichever side there is room. */
  private signPost(width: number): number {
    if (97 + width <= this.width - 2) return 97;
    return width + 4 <= this.margin ? -width - 4 : Math.max(2, this.width - width - 2);
  }

  /** What you shout, in a bubble of the dev's own. */
  private drawShout(ctx: Ctx): void {
    const { text, left } = this.shout;
    if (left <= 0 || this.banner.left > 0) return;
    const width = textWidth(text) + 8;
    const x = Math.max(8, Math.min(DEV_POS.x + 62, this.width - width - 2));
    const y = 36;
    box(ctx, x, y - 1, width, 14, INK);
    box(ctx, x - 1, y, width + 2, 12, INK);
    box(ctx, x - 4, y + 8, 4, 5, INK);
    box(ctx, x, y, width, 12, '#ffffff');
    box(ctx, x - 2, y + 8, 3, 2, '#ffffff');
    box(ctx, x - 3, y + 10, 2, 1, '#ffffff');
    drawText(ctx, text, x + 4, y + 2, INK);
  }

  /** How far the whip is pulled back. */
  private drawForce(ctx: Ctx): void {
    const x = DEV_POS.x + 70;
    const y = 52;
    const full = this.pulled >= 1;
    const lit = full && (this.calm || Math.floor(this.time * 10) % 2 === 0);
    const height = Math.round(28 * this.pulled);
    box(ctx, x - 1, y - 1, 7, 30, INK);
    box(ctx, x, y, 5, 28, '#4a4f66');
    box(ctx, x, y + 28 - height, 5, height, lit ? '#ffffff' : full ? '#ff5a5f' : '#ffd166');
    if (full) drawOutlinedText(ctx, 'MAX', x - 6, y - 11, '#ffd166', INK);
  }

  /** The last whip was a special one, or you are on the beat. */
  private drawPraise(ctx: Ctx): void {
    const { offBeat } = this.sfx;
    if (offBeat !== null) {
      const near = Math.max(0, 1 - Math.abs(offBeat) / 0.2);
      drawNote(ctx, 63, 31 - Math.round(near * 4), Math.abs(offBeat) <= ON_BEAT);
    }
    const praise = [
      ...(this.full ? ['FULL FORCE!'] : []),
      ...(this.groove > 0 ? [`ON BEAT x${this.groove}`] : []),
    ].join(' ');
    if (praise) drawOutlinedText(ctx, praise, 4, 4, '#8fe3ff', INK);
  }

  private drawCombo(ctx: Ctx): void {
    if (this.combo > 0) this.drawPraise(ctx);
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
