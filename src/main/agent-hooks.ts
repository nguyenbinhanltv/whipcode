import { homedir } from 'node:os';
import {
  MAX_LABEL_LENGTH,
  type Agent,
  type Limit,
  type OverlayEvent,
  type Problem,
  type TaskCount,
  type Usage,
} from '../shared/types';
import { RecentMap } from './recent';

/**
 * Turns the JSON each coding agent pipes to its hooks into an overlay state.
 *
 * Field names differ (`tool_name`, `toolName`, `toolCall.name`) and so do event spellings
 * (`PreToolUse`, `pre_tool_use`), but the events mean the same thing, so everything is
 * normalised first and mapped once. Only names, ids, the name of the working folder and flags
 * are read: prompts, commands, tasks and file contents in the payload are never kept or logged.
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
const question = (label: string): State => ({ state: 'idle', label });
const NEEDS_INPUT = question('Need input!');
const HAS_QUESTION = question('Question for you');
const IDLE: State = { state: 'idle' };
const DONE: State = { state: 'done' };
const ERROR: State = { state: 'error' };

/** Why a turn ended early, by the `error` of Claude Code's `StopFailure`. */
const failure = (label: string, problem?: Problem): State => ({
  ...ERROR,
  label,
  turnOver: true,
  ...(problem ? { problem } : {}),
});
const FAILURES: Record<string, State> = {
  ratelimit: failure('Limit reached', 'limit'),
  billingerror: failure('Check billing', 'account'),
  accountonhold: failure('Account on hold', 'account'),
  authenticationfailed: failure('Please sign in', 'account'),
  oauthorgnotallowed: failure('Please sign in', 'account'),
  cloudcredentialerror: failure('Please sign in', 'account'),
  servererror: failure('Server error', 'server'),
  modelnotfound: failure('Unknown model'),
  maxoutputtokens: failure('Answer too long'),
  invalidrequest: failure('Request refused'),
};
const TURN_FAILED = failure('Turn failed');

const asks = ({ state, label }: State): boolean => state === 'idle' && label !== undefined;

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
  if (ASK_TOOLS.has(tool)) return HAS_QUESTION;
  if (EDIT_TOOLS.has(tool)) return EDITING;
  if (READ_TOOLS.has(tool)) return READING;
  if (WEB_TOOLS.has(tool)) return BROWSING;
  return RUN_TOOLS.has(tool) ? RUNNING : THINKING;
}

/** Says what you are asked to allow: `Allow Bash?`, or the server's name for an MCP tool. */
function permission(payload: Json): State {
  const name =
    text(payload, 'tool_name', 'toolName') || text(asObject(payload['toolCall']), 'name');
  const tool = squash(name);
  if (ASK_TOOLS.has(tool)) return HAS_QUESTION;
  if (tool === 'exitplanmode') return question('Approve the plan?');
  const short = (/^mcp__(.+?)__/.exec(name)?.[1] ?? name).replace(/[^!-~]/g, '');
  if (short === '') return NEEDS_INPUT;
  return question(`Allow ${short.slice(0, MAX_LABEL_LENGTH - 'Allow ?'.length)}?`);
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
      return ERROR;
    case 'stopfailure':
      return FAILURES[squash(text(payload, 'error'))] ?? TURN_FAILED;
    case 'permissionrequest':
      return permission(payload);
    case 'notification': {
      const type = squash(text(payload, 'notification_type', 'notificationType'));
      if (type === 'permissionprompt') return NEEDS_INPUT;
      if (type === 'elicitationdialog' || type === 'elicitationurldialog') return HAS_QUESTION;
      if (type === 'elicitationcomplete' || type === 'elicitationresponse') return THINKING;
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

/** The ids on a session's own list of tasks. */
interface TaskList {
  open: Set<string>;
  done: Set<string>;
}

const LIMITS = ['five_hour', 'seven_day'] as const;

function percentage(source: Json): number | null {
  const value = source['used_percentage'];
  return typeof value === 'number' && value >= 0 ? Math.min(100, Math.round(value)) : null;
}

/** Context and limits, from what Claude Code passes to its status line. */
export function readUsage(body: string): Usage | null {
  let payload: Json;
  try {
    payload = asObject(JSON.parse(body));
  } catch {
    return null;
  }
  const limits = LIMITS.flatMap((window): Limit[] => {
    const limit = asObject(asObject(payload['rate_limits'])[window]);
    const used = percentage(limit);
    const resets = limit['resets_at'];
    const resetsAt = typeof resets === 'number' ? resets * 1000 : null;
    return used === null ? [] : [{ window, used, resetsAt }];
  });
  return {
    session: text(payload, 'session_id').slice(0, MAX_ID),
    context: percentage(asObject(payload['context_window'])),
    limits,
  };
}

export class AgentHooks {
  private readonly last = new RecentMap<Last>();
  private readonly tasks = new RecentMap<TaskList>();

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
    // A subagent shares its parent's session id, but works and asks for permission on its own.
    const parent = text(payload, 'session_id', 'sessionId', 'conversationId').slice(0, MAX_ID);
    this.countTasks(`${agent}/${parent}`, event, payload);
    const state = toState(agent, event, payload);
    if (!state) return [];

    const subagent = text(payload, 'agent_id').slice(0, MAX_ID);
    const session = subagent === '' ? parent : `${parent}/${subagent}`;
    const key = `${agent}/${session}`;
    const last = this.last.get(key);
    const project = last?.project || projectName(payload);
    const next: Last = { state, at: now, tool: toolName(payload), project };
    const events: OverlayEvent[] = [];
    if (!last || !isOutdated(event, next, last)) {
      this.last.set(key, next);
      const tasks = this.taskCount(`${agent}/${parent}`);
      events.push({
        agent,
        session,
        ...state,
        ...(project ? { project } : {}),
        ...(tasks ? { tasks } : {}),
        ...(event === 'sessionend' ? { gone: true } : {}),
      });
    }
    if (event === 'sessionend') {
      this.tasks.delete(key);
      // Subagents that were cut off never report that they stopped.
      for (const other of [...this.last.keys()]) {
        if (!other.startsWith(`${key}/`)) continue;
        this.last.delete(other);
        events.push({ agent, session: other.slice(agent.length + 1), ...IDLE });
      }
    }
    return events;
  }

  private countTasks(key: string, event: string, payload: Json): void {
    let id = text(payload, 'task_id').slice(0, MAX_ID);
    let change = { taskcreated: 'open', taskcompleted: 'done' }[event];
    if (event === 'posttooluse' && toolName(payload) === 'taskupdate') {
      // Dropped tasks have no event of their own.
      const input = asObject(payload['tool_input']);
      id = text(input, 'taskId').slice(0, MAX_ID);
      if (text(input, 'status') === 'deleted') change = 'deleted';
    }
    if (!change || id === '') return;
    const list = this.tasks.get(key) ?? { open: new Set(), done: new Set() };
    // A finished list makes way for the next one.
    if (change === 'open' && list.open.size === 0) list.done.clear();
    list.open.delete(id);
    list.done.delete(id);
    if (change === 'open') list.open.add(id);
    if (change === 'done') list.done.add(id);
    this.tasks.set(key, list);
  }

  private taskCount(key: string): TaskCount | null {
    const list = this.tasks.get(key);
    const total = list ? list.open.size + list.done.size : 0;
    return list && total > 0 ? { done: list.done.size, total } : null;
  }
}

/** Whether `next` says less about the session than what is already known. */
function isOutdated(event: string, next: Last, last: Last): boolean {
  // `Allow Bash?` says more than the notification that follows it.
  if (next.state === NEEDS_INPUT) return event === 'notification' && asks(last.state);
  if (asks(next.state)) return false;
  const late = next.at - last.at < LATE_MS;
  if (event === 'pretooluse') return late && (asks(last.state) || last.state === DONE);
  if (event !== 'posttooluse' && event !== 'posttoolusefailure') return false;
  if (last.state === DONE) return late;
  // Another tool of the same turn finished; the question is still open.
  return asks(last.state) && last.tool !== '' && last.tool !== next.tool;
}
