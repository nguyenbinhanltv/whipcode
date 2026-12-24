import { spawn } from 'node:child_process';
import type { Agent } from '../shared/types';

/** The session of a test. It shows up on screen, but in no statistics. */
export const TEST_SESSION = 'claude-whipper-test';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The first hook in a list of matcher groups or plain hooks. */
function firstHook(value: unknown): Json | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = firstHook(entry);
      if (found) return found;
    }
    return null;
  }
  if (!isObject(value)) return null;
  if (typeof value['command'] === 'string' || typeof value['url'] === 'string') return value;
  return firstHook(value['hooks']);
}

/** The hooks by event, wherever the agent's file keeps them. */
function eventsIn(file: Json): Json {
  const inner = isObject(file['hooks']) ? file['hooks'] : file['claude-whipper'];
  return isObject(inner) ? inner : {};
}

/** What the agent would pass to the hook, in every spelling we know. */
const payload = (event: string): string =>
  JSON.stringify({
    hook_event_name: event,
    session_id: TEST_SESSION,
    conversationId: TEST_SESSION,
    cwd: '/Test',
    tool_name: 'Bash',
    toolCall: { name: 'run_command' },
  });

const LIMIT_MS = 5000;

/** Runs a hook in the shell the agent would use. */
function runCommand(command: string, input: string): Promise<void> {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env['GROK_HOOK_EVENT'];
    const child = spawn(command, {
      shell: true,
      env,
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: LIMIT_MS,
      windowsHide: true,
    });
    child.once('error', () => resolve());
    child.once('close', () => resolve());
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function post(url: string, body: string): Promise<void> {
  // Whether it arrived shows at the hook server.
  await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(LIMIT_MS) }).catch(() => {});
}

/**
 * Plays a short turn through the hooks of one agent: a prompt, a command, and the end. `file`
 * holds nothing but our own hooks, so nobody else's commands can run.
 */
export async function playHooks(agent: Agent, file: Json, wait: number): Promise<void> {
  const events = eventsIn(file);
  const start = agent === 'antigravity' ? 'PreInvocation' : 'UserPromptSubmit';
  for (const event of [start, 'PreToolUse', 'Stop']) {
    const hook = firstHook(events[event]);
    if (!hook) continue;
    const { command, url } = hook;
    const input = payload(event);
    if (typeof url === 'string') await post(url, input);
    else if (typeof command === 'string') await runCommand(command, input);
    if (event !== 'Stop') await new Promise((done) => setTimeout(done, wait));
  }
}
