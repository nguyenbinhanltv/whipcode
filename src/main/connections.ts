import { AGENTS, type Agent, type Connection, type OverlayEvent, type TestResult } from '../shared/types';
import { TARGETS, type HookInstaller } from './hook-installer';
import { TEST_SESSION, playHooks } from './hook-test';

const MINUTE_MS = 60_000;
/** Between the steps of a test, so that you can watch the bot play them. */
const STEP_MS = 1200;
/** How long a success is worth showing. */
const PRAISE_MS = 10_000;
/** An answer can take a moment after the hook has ended. */
const GRACE_MS = 500;

/** Which agents report in, for the check in the settings window. */
export class Connections {
  private readonly heard = new Map<Agent, number>();
  private readonly tests = new Map<Agent, TestResult>();
  /** The agents whose current test has reached the hook server. */
  private readonly arrived = new Set<Agent>();

  constructor(
    private readonly installer: HookInstaller,
    private readonly onChange: () => void,
    private readonly step = STEP_MS,
  ) {}

  /** Notes that an agent has reported in. Returns whether that was only a test. */
  hear({ agent, session }: OverlayEvent): boolean {
    if (agent === 'other') return false;
    if (session === TEST_SESSION) {
      this.arrived.add(agent);
      return true;
    }
    const before = this.heard.get(agent) ?? 0;
    const now = Date.now();
    // The window shows hours and minutes, so it need not know about every event.
    if (now - before < MINUTE_MS) return false;
    this.heard.set(agent, now);
    if (this.tests.get(agent) === 'lost') this.tests.delete(agent);
    this.onChange();
    return false;
  }

  async test(agent: Agent): Promise<void> {
    if (this.tests.get(agent) === 'running' || this.installer.status(agent) !== 'on') return;
    this.arrived.delete(agent);
    this.finish(agent, 'running');
    await playHooks(agent, this.installer.hooks(agent), this.step);
    await new Promise((done) => setTimeout(done, GRACE_MS));
    this.finish(agent, this.arrived.has(agent) ? 'arrived' : 'lost');
  }

  get all(): Record<Agent, Connection> {
    const connections = AGENTS.map((agent): [Agent, Connection] => [
      agent,
      {
        name: TARGETS[agent].name,
        status: this.installer.status(agent),
        heard: this.heard.get(agent) ?? null,
        disabled: this.installer.disabled(agent),
        test: this.tests.get(agent) ?? null,
      },
    ]);
    return Object.fromEntries(connections) as Record<Agent, Connection>;
  }

  private finish(agent: Agent, result: TestResult): void {
    this.tests.set(agent, result);
    this.onChange();
    if (result !== 'arrived') return;
    setTimeout(() => {
      if (this.tests.get(agent) !== 'arrived') return;
      this.tests.delete(agent);
      this.onChange();
    }, PRAISE_MS).unref();
  }
}
