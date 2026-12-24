import type {
  Activity,
  Cache,
  Worker,
  Mark,
  Mode,
  OverlayEvent,
  Problem,
  PullRequest,
  TaskCount,
  WhipperState,
} from '../shared/types';

export type BaseState = Exclude<WhipperState, 'whip'>;

/** What a session's status line says about it. */
export interface Gauge {
  /** How full its context is in percent. */
  readonly context: number | null;
  readonly cache: Cache | null;
  readonly pr: PullRequest | null;
}
const NO_GAUGE: Gauge = { context: null, cache: null, pr: null };

/** What one session, or one subagent of it, is doing. */
export interface AgentStatus extends Gauge {
  readonly agent: Worker;
  readonly session: string;
  /** What it calls itself, unless it is one of the known agents. */
  readonly name: string | null;
  readonly project: string | null;
  /** The worktree it works in, if that is not the project itself. */
  readonly branch: string | null;
  /** The computer it runs on, unless it is this one. */
  readonly machine: string | null;
  /** What to call it instead of `project`. */
  readonly nick: string | null;
  readonly mode: Mode | null;
  /** How far the bot has come in this project, or null when nobody counts. */
  readonly level: number | null;
  readonly canOpen: boolean;
  readonly mark: Mark | null;
  readonly state: BaseState;
  readonly label: string | null;
  readonly activity: Activity | null;
  readonly problem: Problem | null;
  readonly tasks: TaskCount | null;
  /** Commands that go on although the turn is over. */
  readonly background: number;
  /** When this state began or was last confirmed, on the board's clock. */
  readonly since: number;
  /** When this session, or a subagent of it, last reported in. */
  readonly heard: number;
  /** When the current turn began, or null between turns. */
  readonly turnSince: number | null;
  /** How many seconds the turn that just finished took. */
  readonly took: number | null;
  /** Its subagents that are not resting. */
  readonly helpers: readonly AgentStatus[];
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };

interface Slot extends Writable<Omit<AgentStatus, 'helpers' | keyof Gauge>> {
  helpers: Map<string, Slot>;
  /** What to go back to when an error clears. */
  afterError: BaseState;
  /** Position in the order of reports; higher is more recent. */
  seq: number;
  /** When it last got a seat. */
  seatedAt: number;
}

type Report = Omit<OverlayEvent, 'state' | 'label'>;

const DONE_FOR = 5;
const ERROR_FOR = 4;
/** Give up on `working` when no hook has reported in for this long. */
const WORKING_STALE_AFTER = 15 * 60;
/** An unanswered question stops outranking sessions that are still working. */
const WAITING_URGENT_FOR = 2 * 60;
/** A question or a background command this old most likely belongs to a session that was closed. */
const WAITING_STALE_AFTER = 60 * 60;
/** Two busy sessions take turns no faster than this, so the bot does not flicker. */
const HOLD = 4;
/** Sessions can vanish without a word, so do not remember all of them. */
const MAX_GAUGES = 50;
/** More than any other rank, so a pinned session never has to give up its seat. */
const PINNED = 5;

const blank = (agent: Worker, session: string, now: number): Slot => ({
  agent,
  session,
  name: null,
  project: null,
  branch: null,
  machine: null,
  nick: null,
  mode: null,
  level: null,
  canOpen: false,
  mark: null,
  state: 'idle',
  label: null,
  activity: null,
  problem: null,
  tasks: null,
  background: 0,
  since: now,
  heard: now,
  turnSince: null,
  took: null,
  helpers: new Map(),
  afterError: 'idle',
  seq: 0,
  seatedAt: now,
});

const asks = ({ state, label }: Slot): boolean => state === 'idle' && label !== null;

/**
 * Tracks every session separately and decides which ones get a desk. It works with a clock
 * instead of frame times, because no frames are drawn while the overlay is hidden.
 */
export class AgentBoard {
  /** Sessions with something to show. Resting ones are dropped, except those with a seat. */
  private readonly slots = new Map<string, Slot>();
  /** The first seat is never empty. The others are free while there is nobody to fill them. */
  private seats: [Slot, ...(Slot | null)[]];
  private seq = 0;
  /** Kept apart from the slots, because a resting session loses its slot but not its context. */
  private readonly gauges = new Map<string, Gauge>();

  constructor(private readonly now = (): number => Date.now() / 1000) {
    const first = blank('claude', '', this.now());
    this.slots.set('claude/', first);
    this.seats = [first];
  }

  /** How many sessions can be on screen at once. */
  resize(count: number): void {
    const [first, ...others] = this.seats;
    if (count === this.seats.length) return;
    this.seats = [first, ...Array.from({ length: count - 1 }, (_, i) => others[i] ?? null)];
    this.choose();
  }

  get seated(): (AgentStatus | null)[] {
    return this.seats.map((slot) => slot && this.present(slot));
  }

  /** The seat of the session that matters most right now. */
  get currentSeat(): number {
    const ranks = this.seats.map((slot) => (slot ? this.rank(slot) : -1));
    return ranks.indexOf(Math.max(...ranks));
  }

  get current(): AgentStatus {
    return this.present(this.seats[this.currentSeat] ?? this.seats[0]);
  }

  /** Every session that is not resting, and the pinned ones, in the order they appeared. */
  get active(): AgentStatus[] {
    return [...this.slots.values()]
      .filter((slot) => this.weight(slot) > 0)
      .map((slot) => this.present(slot));
  }

  /** Active sessions without a seat. */
  get standing(): number {
    return [...this.slots.values()].filter(
      (slot) => this.weight(slot) > 0 && !this.seats.includes(slot),
    ).length;
  }

  /** Seconds since `time`, never negative even if the system clock was set back. */
  since(time: number): number {
    return Math.max(0, this.now() - time);
  }

  /** Records a session's new state and returns whether that session itself is on screen. */
  report(event: Report, state: BaseState, label: string | null): boolean {
    const { agent, project, activity, newTurn, turnOver, problem, tasks } = event;
    const now = this.now();
    const slash = event.session.indexOf('/');
    const session = slash < 0 ? event.session : event.session.slice(0, slash);
    const key = `${agent}/${session}`;
    const owner = this.slots.get(key) ?? blank(agent, session, now);
    this.slots.set(key, owner);
    let slot = owner;
    if (slash >= 0) {
      slot = owner.helpers.get(event.session) ?? blank(agent, event.session, now);
      owner.helpers.set(event.session, slot);
    }
    owner.name = event.name ?? owner.name;
    owner.project = project ?? owner.project;
    owner.branch = event.branch ?? owner.branch;
    owner.machine = event.machine ?? owner.machine;
    owner.nick = event.nick ?? null;
    owner.mode = event.mode ?? null;
    owner.level = event.level ?? owner.level;
    owner.canOpen = event.canOpen ?? owner.canOpen;
    owner.tasks = tasks ?? null;
    owner.mark = event.mark ?? null;
    owner.heard = now;
    this.seq += 1;
    owner.seq = this.seq;

    // One-shot runs close right after finishing. Done clears itself, so let it play out.
    if (!(event.gone && slot.state === 'done')) {
      if (turnOver) slot.afterError = 'idle';
      else if (state === 'error' && slot.state !== 'error') {
        slot.afterError = slot.state === 'working' ? 'working' : 'idle';
      }
      if (newTurn) slot.turnSince = null;
      this.set(slot, state, label);
      slot.activity = activity ?? null;
      slot.problem = problem ?? null;
      slot.background = event.background ?? 0;
      slot.took = event.took ?? slot.took;
      slot.heard = now;
    }
    if (event.gone && slot === owner) owner.mark = null;
    this.choose();
    return slot === owner && this.seats.includes(owner);
  }

  /** Pins a session, mutes it, or neither. */
  mark(agent: Worker, session: string, mark: Mark | null): void {
    const slot = this.slots.get(`${agent}/${session}`);
    if (!slot) return;
    slot.mark = mark;
    this.choose();
  }

  measure(agent: Worker, session: string, { context, cache, pr }: Gauge): void {
    const key = `${agent}/${session}`;
    // Right after compacting, nobody knows how full the context is.
    const known = context ?? this.gauges.get(key)?.context ?? null;
    this.gauges.delete(key);
    this.gauges.set(key, { context: known, cache, pr });
    const oldest = this.gauges.keys().next().value;
    if (this.gauges.size > MAX_GAUGES && oldest !== undefined) this.gauges.delete(oldest);
  }

  update(): void {
    for (const slot of this.slots.values()) {
      this.age(slot);
      for (const helper of slot.helpers.values()) this.age(helper);
    }
    this.choose();
  }

  /** Lets passing states pass. */
  private age(slot: Slot): void {
    const age = this.since(slot.since);
    if (slot.state === 'done' && age > DONE_FOR) {
      const { background } = slot;
      this.set(slot, 'idle', null);
      slot.background = background;
    }
    else if (slot.state === 'error' && age > ERROR_FOR) this.settle(slot);
    else if (slot.state === 'working' && this.since(slot.heard) > WORKING_STALE_AFTER) {
      this.set(slot, 'idle', null);
    } else if ((asks(slot) || slot.background > 0) && age > WAITING_STALE_AFTER) {
      this.set(slot, 'idle', null);
    }
  }

  /** Back to work after an error, or a note on the screen when only you can fix it. */
  private settle(slot: Slot): void {
    const { label, problem, afterError } = slot;
    if (problem === 'limit' || problem === 'account') {
      this.set(slot, 'idle', label);
      slot.problem = problem;
    } else {
      this.set(slot, afterError, null);
    }
  }

  private set(slot: Slot, state: BaseState, label: string | null): void {
    const now = this.now();
    slot.state = state;
    slot.label = label;
    slot.since = now;
    slot.activity = null;
    slot.problem = null;
    slot.background = 0;
    slot.took = null;
    if (state === 'working') {
      slot.turnSince ??= now;
    } else if (state === 'done') {
      slot.took = slot.turnSince === null ? null : this.since(slot.turnSince);
      slot.turnSince = null;
    } else if (state === 'idle' && label === null) {
      slot.turnSince = null;
    }
  }

  /** A session as the overlay shows it: when a subagent asks something, the session asks. */
  private present(slot: Slot): AgentStatus {
    const helpers = [...slot.helpers.values()].map((one) => ({
      ...one,
      helpers: [],
      ...NO_GAUGE,
    }));
    const gauge = this.gauges.get(`${slot.agent}/${slot.session}`) ?? NO_GAUGE;
    const asking = asks(slot) ? undefined : [...slot.helpers.values()].find(asks);
    if (!asking) return { ...slot, helpers, ...gauge };
    const { state, label, since } = asking;
    const passing = { activity: null, problem: null, took: null };
    return { ...slot, state, label, since, ...passing, helpers, ...gauge };
  }

  private choose(): void {
    const { seats } = this;
    for (const slot of this.slots.values()) {
      for (const [key, helper] of slot.helpers) {
        if (this.rankAlone(helper) === 0) slot.helpers.delete(key);
      }
    }
    for (let i = 1; i < seats.length; i++) {
      const slot = seats[i];
      if (slot && this.weight(slot) === 0) seats[i] = null;
    }
    const waiting = [...this.slots.values()]
      .filter((slot) => this.weight(slot) > 0 && !seats.includes(slot))
      .sort((a, b) => this.weight(b) - this.weight(a) || b.seq - a.seq);
    for (const slot of waiting) {
      const seat = this.seatFor(slot);
      if (seat !== null) this.sit(slot, seat);
    }
    // The first desk is the one nobody can miss, so it should not be the one that sleeps.
    if (this.weight(seats[0]) === 0) {
      const last = seats.findLastIndex((slot, i) => i > 0 && slot !== null);
      const slot = seats[last];
      if (last > 0 && slot) {
        this.sit(slot, 0);
        seats[last] = null;
      }
    }
    for (const [key, slot] of this.slots) {
      if (this.weight(slot) === 0 && !seats.includes(slot)) this.slots.delete(key);
    }
  }

  /** A free seat, or one whose session matters less than `slot` does. */
  private seatFor(slot: Slot): number | null {
    const { seats } = this;
    if (this.weight(seats[0]) === 0) return 0;
    const free = seats.indexOf(null);
    if (free > 0) return free;
    let least = 0;
    seats.forEach((other, i) => {
      const best = seats[least];
      if (!other || !best) return;
      const lead = this.weight(best) - this.weight(other) || best.seatedAt - other.seatedAt;
      if (lead > 0) least = i;
    });
    const other = seats[least] ?? seats[0];
    const lead = this.weight(slot) - this.weight(other);
    if (lead > 0) return least;
    // With one desk, equally busy sessions take turns. With more, that would be unrest.
    const turn = seats.length === 1 && this.weight(slot) < PINNED && slot.seq > other.seq;
    return lead === 0 && turn && this.since(other.seatedAt) >= HOLD ? least : null;
  }

  private sit(slot: Slot, seat: number): void {
    this.seats[seat] = slot;
    slot.seatedAt = this.now();
  }

  /** What a session's claim to a seat is worth. Zero means that it needs none. */
  private weight(slot: Slot): number {
    return slot.mark === 'pinned' ? PINNED : this.rank(slot);
  }

  private rank(slot: Slot): number {
    let rank = this.rankAlone(slot);
    for (const helper of slot.helpers.values()) rank = Math.max(rank, this.rankAlone(helper));
    // You have said that this one does not matter.
    return slot.mark === 'muted' ? Math.min(rank, 1) : rank;
  }

  /**
   * Waiting for you, then working, then a passing done or error, then watching something in the
   * background, then resting.
   */
  private rankAlone({ state, label, since, background }: Slot): number {
    if (state === 'working') return 3;
    if (state === 'done' || state === 'error') return 2;
    if (label === null) return background > 0 ? 1 : 0;
    return this.since(since) < WAITING_URGENT_FOR ? 4 : 1;
  }
}
