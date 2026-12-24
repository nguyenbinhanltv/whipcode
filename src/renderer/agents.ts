import type { Activity, Agent, OverlayEvent, Problem, WhipperState } from '../shared/types';

export type BaseState = Exclude<WhipperState, 'whip'>;

export interface AgentStatus {
  readonly agent: Agent;
  readonly session: string;
  readonly project: string | null;
  readonly canOpen: boolean;
  readonly state: BaseState;
  readonly label: string | null;
  readonly activity: Activity | null;
  readonly problem: Problem | null;
  /** When this state began or was last confirmed, on the board's clock. */
  readonly since: number;
  /** When this session, or a subagent of it, last reported in. */
  readonly heard: number;
  /** When the current turn began, or null between turns. */
  readonly turnSince: number | null;
  /** How many seconds the turn that just finished took. */
  readonly took: number | null;
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };

interface Slot extends Writable<AgentStatus> {
  /** What to go back to when an error clears. */
  afterError: BaseState;
  /** Position in the order of reports; higher is more recent. */
  seq: number;
}

type Report = Omit<OverlayEvent, 'state' | 'label'>;

const DONE_FOR = 5;
const ERROR_FOR = 4;
/** Give up on `working` when no hook has reported in for this long. */
const WORKING_STALE_AFTER = 15 * 60;
/** An unanswered question stops outranking sessions that are still working. */
const WAITING_URGENT_FOR = 2 * 60;
/** A question this old most likely belongs to a session that was closed. */
const WAITING_STALE_AFTER = 60 * 60;
/** Two busy sessions take turns no faster than this, so the bot does not flicker. */
const HOLD = 4;

const blank = (agent: Agent, session: string, now: number): Slot => ({
  agent,
  session,
  project: null,
  canOpen: false,
  state: 'idle',
  label: null,
  activity: null,
  problem: null,
  since: now,
  heard: now,
  turnSince: null,
  took: null,
  afterError: 'idle',
  seq: 0,
});

/**
 * Tracks every session separately and picks the one the bot should act out. It works with a
 * clock instead of frame times, because no frames are drawn while the overlay is hidden.
 */
export class AgentBoard {
  /** Sessions with something to show. Resting ones are dropped, except the one on screen. */
  private readonly slots = new Map<string, Slot>();
  private shown: Slot;
  private shownSince: number;
  private seq = 0;

  constructor(private readonly now = (): number => Date.now() / 1000) {
    this.shown = blank('claude', '', this.now());
    this.shownSince = this.now();
  }

  get current(): AgentStatus {
    return this.shown;
  }

  /** Every session that is not resting, in the order they appeared. */
  get active(): AgentStatus[] {
    return [...this.slots.values()].filter((slot) => this.rank(slot) > 0);
  }

  /** Seconds since `time`, never negative even if the system clock was set back. */
  since(time: number): number {
    return Math.max(0, this.now() - time);
  }

  /** Records a session's new state and returns whether that session is on screen. */
  report(event: Report, state: BaseState, label: string | null): boolean {
    const { agent, session, project, activity, newTurn, turnOver, problem, canOpen } = event;
    const key = `${agent}/${session}`;
    const slot = this.slots.get(key) ?? blank(agent, session, this.now());
    this.slots.set(key, slot);
    if (turnOver) slot.afterError = 'idle';
    else if (state === 'error' && slot.state !== 'error') {
      slot.afterError = slot.state === 'working' ? 'working' : 'idle';
    }
    if (newTurn) slot.turnSince = null;
    this.set(slot, state, label);
    slot.activity = activity ?? null;
    slot.problem = problem ?? null;
    slot.project = project ?? slot.project;
    slot.canOpen = canOpen ?? slot.canOpen;
    slot.heard = slot.since;
    const parent = this.slots.get(`${agent}/${session.split('/')[0]}`);
    if (parent) parent.heard = slot.since;
    this.seq += 1;
    slot.seq = this.seq;
    this.choose();
    return slot === this.shown;
  }

  update(): void {
    for (const slot of this.slots.values()) {
      const age = this.since(slot.since);
      if (slot.state === 'done' && age > DONE_FOR) this.set(slot, 'idle', null);
      else if (slot.state === 'error' && age > ERROR_FOR) this.settle(slot);
      else if (slot.state === 'working' && this.since(slot.heard) > WORKING_STALE_AFTER) {
        this.set(slot, 'idle', null);
      } else if (slot.label !== null && slot.state === 'idle' && age > WAITING_STALE_AFTER) {
        this.set(slot, 'idle', null);
      }
    }
    this.choose();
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

  private choose(): void {
    let best = this.shown;
    for (const slot of this.slots.values()) {
      const lead = this.rank(slot) - this.rank(best);
      if (lead > 0 || (lead === 0 && slot.seq > best.seq)) best = slot;
    }
    // When everyone rests, stay with whoever was active last.
    const [next, now] = [this.rank(best), this.rank(this.shown)];
    const turn = next === now && next > 0 && this.since(this.shownSince) >= HOLD;
    if (best !== this.shown && (next > now || turn)) {
      this.shown = best;
      this.shownSince = this.now();
    }
    for (const [key, slot] of this.slots) {
      if (this.rank(slot) === 0 && slot !== this.shown) this.slots.delete(key);
    }
  }

  /** Waiting for you, then working, then a passing done or error, then resting. */
  private rank({ state, label, since }: Slot): number {
    if (state === 'working') return 3;
    if (state === 'done' || state === 'error') return 2;
    if (label === null) return 0;
    return this.since(since) < WAITING_URGENT_FOR ? 4 : 1;
  }
}
