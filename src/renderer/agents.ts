import type { Agent, OverlayEvent, WhipperState } from '../shared/types';

export type BaseState = Exclude<WhipperState, 'whip'>;

export interface AgentStatus {
  agent: Agent;
  state: BaseState;
  label: string | null;
  /** Seconds since this state began or was last confirmed. */
  age: number;
}

interface Slot extends AgentStatus {
  /** What to go back to when an error clears. */
  afterError: BaseState;
  /** Position in the order of reports; higher is more recent. */
  seq: number;
}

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

const blank = (agent: Agent): Slot => ({
  agent,
  state: 'idle',
  label: null,
  age: 0,
  afterError: 'idle',
  seq: 0,
});

/** Tracks every session separately and picks the one the bot should act out. */
export class AgentBoard {
  /** Sessions with something to show. Resting ones are dropped, except the one on screen. */
  private readonly slots = new Map<string, Slot>();
  private shown = blank('claude');
  private shownFor = 0;
  private seq = 0;

  get current(): AgentStatus {
    return this.shown;
  }

  /** Records a session's new state and returns whether that session is on screen. */
  report(
    { agent, session }: Pick<OverlayEvent, 'agent' | 'session'>,
    state: BaseState,
    label: string | null,
  ): boolean {
    const key = `${agent}/${session}`;
    const slot = this.slots.get(key) ?? blank(agent);
    this.slots.set(key, slot);
    if (state === 'error' && slot.state !== 'error') {
      slot.afterError = slot.state === 'working' ? 'working' : 'idle';
    }
    this.set(slot, state, label);
    this.seq += 1;
    slot.seq = this.seq;
    this.choose();
    return slot === this.shown;
  }

  update(dt: number): void {
    this.shownFor += dt;
    this.shown.age += dt;
    for (const slot of this.slots.values()) {
      if (slot !== this.shown) slot.age += dt;
      if (slot.state === 'done' && slot.age > DONE_FOR) this.set(slot, 'idle', null);
      else if (slot.state === 'error' && slot.age > ERROR_FOR) this.set(slot, slot.afterError, null);
      else if (slot.state === 'working' && slot.age > WORKING_STALE_AFTER) {
        this.set(slot, 'idle', null);
      } else if (slot.label !== null && slot.state === 'idle' && slot.age > WAITING_STALE_AFTER) {
        this.set(slot, 'idle', null);
      }
    }
    this.choose();
  }

  private set(slot: Slot, state: BaseState, label: string | null): void {
    slot.state = state;
    slot.label = label;
    slot.age = 0;
  }

  private choose(): void {
    let best = this.shown;
    for (const slot of this.slots.values()) {
      const lead = rank(slot) - rank(best);
      if (lead > 0 || (lead === 0 && slot.seq > best.seq)) best = slot;
    }
    // When everyone rests, stay with whoever was active last.
    const better = rank(best) > rank(this.shown);
    const turn = rank(best) === rank(this.shown) && rank(best) > 0 && this.shownFor >= HOLD;
    if (best !== this.shown && (better || turn)) {
      this.shown = best;
      this.shownFor = 0;
    }
    for (const [key, slot] of this.slots) {
      if (rank(slot) === 0 && slot !== this.shown) this.slots.delete(key);
    }
  }
}

/** Waiting for you, then working, then a passing done or error, then resting. */
function rank({ state, label, age }: Slot): number {
  if (state === 'working') return 3;
  if (state === 'done' || state === 'error') return 2;
  if (label === null) return 0;
  return age < WAITING_URGENT_FOR ? 4 : 1;
}
