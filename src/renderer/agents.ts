import { AGENTS, type Agent, type WhipperState } from '../shared/types';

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
/** An unanswered question stops outranking agents that are still working. */
const WAITING_URGENT_FOR = 2 * 60;
/** Two busy agents take turns no faster than this, so the bot does not flicker. */
const HOLD = 4;

/** Tracks every agent separately and picks the one the bot should act out. */
export class AgentBoard {
  private readonly slots: Record<Agent, Slot>;
  private shown: Agent = 'claude';
  private shownFor = 0;
  private seq = 0;

  constructor() {
    const blank = (agent: Agent): Slot => ({
      agent,
      state: 'idle',
      label: null,
      age: 0,
      afterError: 'idle',
      seq: 0,
    });
    this.slots = Object.fromEntries(AGENTS.map((agent) => [agent, blank(agent)])) as Record<
      Agent,
      Slot
    >;
  }

  get current(): AgentStatus {
    return this.slots[this.shown];
  }

  report(agent: Agent, state: BaseState, label: string | null): void {
    const slot = this.slots[agent];
    if (state === 'error' && slot.state !== 'error') {
      slot.afterError = slot.state === 'working' ? 'working' : 'idle';
    }
    this.set(slot, state, label);
    this.seq += 1;
    slot.seq = this.seq;
    this.choose();
  }

  update(dt: number): void {
    this.shownFor += dt;
    for (const slot of Object.values(this.slots)) {
      slot.age += dt;
      if (slot.state === 'done' && slot.age > DONE_FOR) this.set(slot, 'idle', null);
      else if (slot.state === 'error' && slot.age > ERROR_FOR) this.set(slot, slot.afterError, null);
      else if (slot.state === 'working' && slot.age > WORKING_STALE_AFTER) {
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
    const shown = this.slots[this.shown];
    const best = Object.values(this.slots).reduce((a, b) =>
      rank(b) > rank(a) || (rank(b) === rank(a) && b.seq > a.seq) ? b : a,
    );
    if (best === shown) return;
    // When everyone rests, stay with whoever was active last.
    const better = rank(best) > rank(shown);
    const turn = rank(best) === rank(shown) && rank(best) > 0 && this.shownFor >= HOLD;
    if (better || turn) {
      this.shown = best.agent;
      this.shownFor = 0;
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
