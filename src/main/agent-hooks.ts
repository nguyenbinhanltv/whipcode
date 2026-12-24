import { homedir } from 'node:os';
import type { Agent, OverlayEvent } from '../shared/types';
import { RecentMap } from './recent';

/**
 * Turns the JSON each coding agent pipes to its hooks into an overlay state.
 *
 * Field names differ (`tool_name`, `toolName`, `toolCall.name`) and so do event spellings
 * (`PreToolUse`, `pre_tool_use`), but the events mean the same thing, so everything is
 * normalised first and mapped once. Only names, session ids, the name of the working folder
 * and error flags are read: prompts, commands and file contents in the payload are never kept
 * or logged.
 */

type Json = Record<string, unknown>;
type State = Omit<OverlayEvent, 'agent' | 'session' | 'project'>;

const THINKING: State = { state: 'working', label: 'Thinking...' };
const NEW_TURN: State = { ...THINKING, newTurn: true };
const COMPACTING: State = { state: 'working', label: 'Compacting...' };
const READING: State = { state: 'working', label: 'Reading...', activity: 'read' };
const BROWSING: State = { state: 'working', label: 'Browsing...', activity: 'web' };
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
const READ_TOOLS = new Set([
  'read',
  'readfile',
  'viewfile',
  'notebookread',
  'grep',
  'grepsearch',
  'glob',
  'ls',
  'listdir',
  'listdirectory',
  'codebasesearch',
  'findbyname',
]);
const WEB_TOOLS = new Set([
  'webfetch',
  'websearch',
  'searchweb',
  'readurlcontent',
]);
const ASK_TOOLS = new Set([
  'askuserquestion',
  'askquestion',
  'requestuserinput',
]);
const ASK_NOTIFICATIONS = new Set(['permissionprompt', 'elicitationdialog']);

/** Long enough for any real id, short enough to be a key. */
const MAX_ID = 100;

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

/** Without punctuation or case, or '' when the event is not about a tool. */
function toolName(payload: Json): string {
  return squash(
    text(payload, 'tool_name', 'toolName') || text(asObject(payload['toolCall']), 'name'),
  );
}

function beforeTool(tool: string): State {
  if (ASK_TOOLS.has(tool)) return NEEDS_INPUT;
  if (EDIT_TOOLS.has(tool)) return EDITING;
  if (READ_TOOLS.has(tool)) return READING;
  if (WEB_TOOLS.has(tool)) return BROWSING;
  return RUN_TOOLS.has(tool) ? RUNNING : THINKING;
}

function toState(agent: Agent, event: string, payload: Json): State | null {
  switch (event) {
    case 'userpromptsubmit':
      return NEW_TURN;
    case 'preinvocation':
      return THINKING;
    case 'precompact':
      return COMPACTING;
    case 'postcompact':
      // After `/compact` it is your turn again; an automatic one is in the middle of the work.
      return text(payload, 'trigger') === 'manual' ? IDLE : THINKING;
    case 'pretooluse':
      return beforeTool(toolName(payload));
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
    case 'notification': {
      const type = squash(text(payload, 'notification_type', 'notificationType'));
      if (ASK_NOTIFICATIONS.has(type)) return NEEDS_INPUT;
      // Claude sends this a minute after it stops, also when you pressed Esc and no Stop came.
      // Grok sends it right after every turn, where it would cut the celebration short.
      return type === 'idleprompt' && agent === 'claude' ? IDLE : null;
    }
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
    case 'subagentstop':
    case 'sessionend':
      return IDLE;
    default:
      return null;
  }
}

const MAX_PROJECT = 20;

/** The last part of the working folder, limited to what the pixel font can draw. */
function projectName(payload: Json): string {
  const paths = payload['workspacePaths'];
  const first: unknown = Array.isArray(paths) ? paths[0] : undefined;
  const folder =
    text(payload, 'cwd', 'workspaceRoot') || (typeof first === 'string' ? first : '');
  // The home folder is named after its owner, which nobody needs to see on screen.
  if (folder === homedir()) return '~';
  return (folder.split(/[\\/]/).filter(Boolean).at(-1) ?? '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[^ -~]/g, '')
    .trim()
    .slice(0, MAX_PROJECT);
}

/** Hooks run in parallel, so a tool report can land this long after the event that followed it. */
const LATE_MS = 1000;

interface Last {
  state: State;
  at: number;
  tool: string;
  /** The first folder seen: agents move around, but the session is still about that one. */
  project: string;
}

export class AgentHooks {
  private readonly last = new RecentMap<Last>();

  /**
   * `eventName` comes from the URL, for agents whose payload does not name its event.
   * Returns nothing for events that should leave the overlay as it is.
   */
  read(
    agent: Agent,
    eventName: string | undefined,
    body: string,
    now = Date.now(),
  ): OverlayEvent[] {
    let payload: Json;
    try {
      payload = asObject(JSON.parse(body));
    } catch {
      // The event in the URL is enough for most states.
      payload = {};
    }
    const event = squash(eventName ?? text(payload, 'hook_event_name', 'hookEventName'));
    const state = toState(agent, event, payload);
    if (!state) return [];

    // A subagent shares its parent's session id, but works and asks for permission on its own.
    const parent = text(payload, 'session_id', 'sessionId', 'conversationId').slice(0, MAX_ID);
    const subagent = text(payload, 'agent_id').slice(0, MAX_ID);
    const session = subagent === '' ? parent : `${parent}/${subagent}`;
    const key = `${agent}/${session}`;
    const last = this.last.get(key);
    const project = last?.project || projectName(payload);
    const next: Last = { state, at: now, tool: toolName(payload), project };
    const events: OverlayEvent[] = [];
    if (!last || !isOutdated(event, next, last)) {
      this.last.set(key, next);
      events.push({ agent, session, ...state, ...(project ? { project } : {}) });
    }
    if (event === 'sessionend') {
      // Subagents that were cut off never report that they stopped.
      for (const other of [...this.last.keys()]) {
        if (!other.startsWith(`${key}/`)) continue;
        this.last.delete(other);
        events.push({ agent, session: other.slice(agent.length + 1), ...IDLE });
      }
    }
    return events;
  }
}

/** Whether `next` says less about the session than what is already known. */
function isOutdated(event: string, next: Last, last: Last): boolean {
  if (next.state === NEEDS_INPUT) return false;
  // One-shot runs close right after finishing. Done clears itself, so let it play out.
  if (event === 'sessionend') return last.state === DONE;
  const late = next.at - last.at < LATE_MS;
  if (event === 'pretooluse') return late && (last.state === NEEDS_INPUT || last.state === DONE);
  if (event !== 'posttooluse' && event !== 'posttoolusefailure') return false;
  if (last.state === DONE) return late;
  // Another tool of the same turn finished; the question is still open.
  return last.state === NEEDS_INPUT && last.tool !== '' && last.tool !== next.tool;
}
