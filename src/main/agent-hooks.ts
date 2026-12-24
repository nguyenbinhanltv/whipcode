import type { Agent, OverlayEvent } from '../shared/types';

/**
 * Turns the JSON each coding agent pipes to its hooks into an overlay state.
 *
 * Field names differ (`tool_name`, `toolName`, `toolCall.name`) and so do event spellings
 * (`PreToolUse`, `pre_tool_use`), but the events mean the same thing, so everything is
 * normalised first and mapped once. Only names and error flags are read: prompts, commands and
 * file contents in the payload are never kept or logged.
 */

type Json = Record<string, unknown>;
type State = Omit<OverlayEvent, 'agent'>;

const THINKING: State = { state: 'working', label: 'Thinking...' };
const EDITING: State = { state: 'working', label: 'Editing...' };
const RUNNING: State = { state: 'working', label: 'Running...' };
const NEEDS_INPUT: State = { state: 'idle', label: 'Need input!' };
const IDLE: State = { state: 'idle' };
const DONE: State = { state: 'done' };
const ERROR: State = { state: 'error' };

// Tool names with case and punctuation removed, across all agents.
const EDIT_TOOLS = new Set([
  'edit',
  'write',
  'multiedit',
  'notebookedit',
  'applypatch',
  'searchreplace',
  'editfile',
  'writefile',
  'writetofile',
  'replacefilecontent',
  'multireplacefilecontent',
]);
const RUN_TOOLS = new Set([
  'bash',
  'powershell',
  'execcommand',
  'runcommand',
  'runterminalcommand',
]);
const ASK_TOOLS = new Set([
  'askuserquestion',
  'askquestion',
  'requestuserinput',
]);
const ASK_NOTIFICATIONS = new Set(['permissionprompt', 'elicitationdialog']);

const squash = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

function asObject(value: unknown): Json {
  return typeof value === 'object' && value !== null ? (value as Json) : {};
}

/** The first of `keys` that holds a non-empty string. */
function text(source: Json, ...keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return '';
}

function beforeTool(tool: string): State {
  if (ASK_TOOLS.has(tool)) return NEEDS_INPUT;
  if (EDIT_TOOLS.has(tool)) return EDITING;
  return RUN_TOOLS.has(tool) ? RUNNING : THINKING;
}

function toState(event: string, payload: Json): State | null {
  switch (event) {
    case 'userpromptsubmit':
    case 'preinvocation':
      return THINKING;
    case 'pretooluse':
      return beforeTool(
        squash(text(payload, 'tool_name', 'toolName') || text(asObject(payload['toolCall']), 'name')),
      );
    case 'posttooluse': {
      // Antigravity reports a failed tool in `error`, MCP tools in Codex as `isError`.
      const failed =
        text(payload, 'error') !== '' || asObject(payload['tool_response'])['isError'] === true;
      return failed ? ERROR : THINKING;
    }
    case 'posttoolusefailure':
    case 'stopfailure':
      return ERROR;
    case 'permissionrequest':
      return NEEDS_INPUT;
    case 'notification':
      return ASK_NOTIFICATIONS.has(squash(text(payload, 'notification_type', 'notificationType')))
        ? NEEDS_INPUT
        : null;
    case 'stop': {
      // Grok sends one more Stop while the session closes; only a finished turn is a win.
      const reason = text(payload, 'reason');
      if (reason !== '' && reason !== 'end_turn') return null;
      const ending = text(payload, 'terminationReason');
      if (ending === 'USER_CANCELED') return IDLE;
      return ending === 'ERROR' || text(payload, 'error') !== '' ? ERROR : DONE;
    }
    case 'interrupt':
    case 'stopcancelled':
    case 'sessionend':
      return IDLE;
    default:
      return null;
  }
}

/** Hooks run in parallel, so a tool report can land this long after the event that followed it. */
const LATE_MS = 1000;

export class AgentHooks {
  private readonly last = new Map<Agent, { state: State; at: number }>();

  /**
   * `eventName` comes from the URL, for agents whose payload does not name its event.
   * Returns null for events that should leave the overlay as it is.
   */
  read(
    agent: Agent,
    eventName: string | undefined,
    body: string,
    now = Date.now(),
  ): OverlayEvent | null {
    let payload: Json;
    try {
      payload = asObject(JSON.parse(body));
    } catch {
      // The event in the URL is enough for most states.
      payload = {};
    }
    const event = squash(eventName ?? text(payload, 'hook_event_name', 'hookEventName'));
    const state = toState(event, payload);
    if (!state) return null;
    const last = this.last.get(agent);
    if (last && state !== NEEDS_INPUT && isOutdated(event, last.state, now - last.at)) return null;
    this.last.set(agent, { state, at: now });
    return { agent, ...state };
  }
}

function isOutdated(event: string, last: State, elapsed: number): boolean {
  // One-shot runs close right after finishing. Done clears itself, so let it play out.
  if (event === 'sessionend') return last === DONE;
  if (elapsed >= LATE_MS) return false;
  if (event === 'pretooluse') return last === NEEDS_INPUT || last === DONE;
  return event === 'posttooluse' && last === DONE;
}
