import { spawn } from 'node:child_process';
import type { Agent } from '../shared/types';

/** The session of a test. It shows up on screen, but in no statistics. */
export const TEST_SESSION = 'claude-whipper-test';

type Json = Record<string, unknown>;

const WINDOWS = process.platform === 'win32';

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What a hook runs on this computer. Copilot has one command for each shell. */
function commandOf(hook: Json): string | null {
  const command = hook['command'] ?? hook[WINDOWS ? 'powershell' : 'bash'];
  return typeof command === 'string' ? command : null;
}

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
  if (commandOf(value) !== null || typeof value['url'] === 'string') return value;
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
    sessionId: TEST_SESSION,
    conversationId: TEST_SESSION,
    cwd: '/Test',
    tool_name: 'Bash',
    toolCall: { name: 'run_command' },
  });

const LIMIT_MS = 5000;

/** The first event of a turn, a tool, and the end, where the agent has names of its own for them. */
const TURNS: Partial<Record<Agent, readonly string[]>> = {
  antigravity: ['PreInvocation', 'PreToolUse', 'Stop'],
  cursor: ['beforeSubmitPrompt', 'postToolUse', 'stop'],
  copilot: ['userPromptSubmitted', 'preToolUse', 'agentStop'],
};
const USUAL_TURN = ['UserPromptSubmit', 'PreToolUse', 'Stop'] as const;

/** These two write their Windows commands for PowerShell. */
const usesPowerShell = (agent: Agent): boolean => WINDOWS && (agent === 'cursor' || agent === 'copilot');

/** Runs a hook in the shell the agent would use. */
function runCommand(agent: Agent, command: string, input: string): Promise<void> {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env['GROK_HOOK_EVENT'];
    const child = spawn(command, {
      shell: usesPowerShell(agent) ? 'powershell.exe' : true,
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
  const turn = TURNS[agent] ?? USUAL_TURN;
  for (const event of turn) {
    const hook = firstHook(events[event]);
    if (!hook) continue;
    const { url } = hook;
    const command = commandOf(hook);
    const input = payload(event);
    if (typeof url === 'string') await post(url, input);
    else if (command !== null) await runCommand(agent, command, input);
    if (event !== turn.at(-1)) await new Promise((done) => setTimeout(done, wait));
  }
}
