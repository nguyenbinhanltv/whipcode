import { homedir } from 'node:os';
import {
  MAX_LABEL_LENGTH,
  REVIEWS,
  type Agent,
  type Cache,
  type Limit,
  type Mode,
  type OverlayEvent,
  type Problem,
  type PullRequest,
  type TaskCount,
  type Usage,
} from '../shared/types';
import { RecentMap } from './recent';

/**
 * Turns the JSON each coding agent pipes to its hooks into an overlay state.
 *
 * Field names differ (`tool_name`, `toolName`, `toolCall.name`) and so do event spellings
 * (`PreToolUse`, `pre_tool_use`), but the events mean the same thing, so everything is
 * normalised first and mapped once. Only names, ids, the working folder, the title you gave the
 * session and flags are read: prompts, commands, tasks and file contents in the payload are
 * never kept or logged.
 */

type Json = Record<string, unknown>;
type State = Omit<
  OverlayEvent,
  'agent' | 'session' | 'project' | 'folder' | 'branch' | 'title' | 'mode'
>;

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
  'patch',
  'create',
  'delete',
]);
const RUN_TOOLS = new Set([
  'bash',
  'powershell',
  'execcommand',
  'runcommand',
  'runterminalcommand',
  'shell',
  'runprogram',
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
  'view',
  'list',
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
  'askuser',
]);

/** Tools that wait for you, or for subagents that report their own tools. */
const UNTIMED_TOOLS = new Set([...ASK_TOOLS, 'exitplanmode', 'agent', 'task', 'taskoutput']);

/** Long enough for any real id, short enough to be a key. */
const MAX_ID = 100;

/** Of the journal, where there is more room than in a bubble. */
const MAX_TOOL = 30;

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

/** The tool as you know it: `Bash`, or the server's name for an MCP tool. */
function readableTool(payload: Json, limit: number): string {
  const name =
    text(payload, 'tool_name', 'toolName') || text(asObject(payload['toolCall']), 'name');
  return (/^mcp__(.+?)__/.exec(name)?.[1] ?? name).replace(/[^!-~]/g, '').slice(0, limit);
}

/** Says what you are asked to allow: `Allow Bash?` */
function permission(payload: Json): State {
  const tool = toolName(payload);
  if (ASK_TOOLS.has(tool)) return HAS_QUESTION;
  if (tool === 'exitplanmode') return question('Approve the plan?');
  const short = readableTool(payload, MAX_LABEL_LENGTH - 'Allow ?'.length);
  return short === '' ? NEEDS_INPUT : question(`Allow ${short}?`);
}

/** Auto mode has refused a tool. The agent looks for another way, so the turn goes on. */
function blocked(payload: Json): State {
  const short = readableTool(payload, MAX_LABEL_LENGTH - 'Denied: '.length);
  return { ...ERROR, label: short === '' ? 'Denied' : `Denied: ${short}`, problem: 'blocked' };
}

/** Ids of commands and the like that go on after the turn. Subagents report for themselves. */
function backgroundJobs(payload: Json): string[] {
  const tasks = payload['background_tasks'];
  if (!Array.isArray(tasks)) return [];
  return tasks.map(asObject).flatMap((task) => {
    const over = /^(completed|failed|killed|stopped)$/.test(text(task, 'status'));
    return over || task['type'] === 'subagent' ? [] : [text(task, 'id').slice(0, MAX_ID)];
  });
}

/** How long a tool ran, for the journal. Claude Code leaves out the time it waited for your OK. */
function toolUse(event: string, payload: Json): OverlayEvent['used'] {
  const time = payload['duration_ms'];
  if (event !== 'posttooluse' && event !== 'posttoolusefailure') return undefined;
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) return undefined;
  const tool = readableTool(payload, MAX_TOOL);
  return tool === '' || UNTIMED_TOOLS.has(toolName(payload)) ? undefined : { tool, time: time / 1000 };
}

function toState(agent: Agent, event: string, payload: Json): State | null {
  switch (event) {
    case 'userpromptsubmit':
    case 'userpromptsubmitted':
    case 'beforesubmitprompt':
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
      if (failed) return ERROR;
      // The Agents Window only tells us afterwards, so show what it has just done.
      return agent === 'cursor' ? beforeTool(toolName(payload)) : THINKING;
    }
    case 'posttoolusefailure':
      return ERROR;
    case 'erroroccurred':
      return payload['recoverable'] === false ? TURN_FAILED : ERROR;
    case 'stopfailure':
      return FAILURES[squash(text(payload, 'error'))] ?? TURN_FAILED;
    case 'permissionrequest':
      return permission(payload);
    case 'permissiondenied':
      return blocked(payload);
    case 'notification': {
      const type = squash(text(payload, 'notification_type', 'notificationType'));
      if (type === 'permissionprompt') return NEEDS_INPUT;
      if (type === 'elicitationdialog' || type === 'elicitationurldialog') return HAS_QUESTION;
      if (type === 'elicitationcomplete' || type === 'elicitationresponse') return THINKING;
      if (type === 'agentneedsinput') return NEEDS_INPUT;
      // It went to sleep when the usage limit was reached, and wakes up by itself or needs you.
      if (type === 'quotaautoresumefired') return NEW_TURN;
      if (type === 'quotaautoresumestale') return question('Limit is over');
      // Claude sends this a minute after it stops, also when you pressed Esc and no Stop came.
      // Grok sends it right after every turn, where it would cut the celebration short.
      return type === 'idleprompt' && agent === 'claude' ? IDLE : null;
    }
    case 'agentstop':
    case 'stop': {
      if (agent === 'cursor') {
        const status = text(payload, 'status');
        return status === 'aborted' ? IDLE : status === 'error' ? TURN_FAILED : DONE;
      }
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

/** Limited to what the pixel font can draw in small capitals. */
const plainName = (name: string): string =>
  name
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[^ -~]/g, '')
    .trim()
    .slice(0, MAX_PROJECT);

interface Place {
  project: string;
  branch: string;
  /** The path of the project itself, or '' when only its copy is known. */
  folder: string;
}

/** Where agents keep second copies of a project, and which folders name the project and the copy. */
const WORKTREES: readonly { home: string; project: number; branch: number | null }[] = [
  { home: '.claude', project: -1, branch: 2 }, // <project>/.claude/worktrees/<name>
  { home: '.cursor', project: 2, branch: 3 }, // ~/.cursor/worktrees/<project>/<name>
  { home: '.codex', project: 3, branch: null }, // ~/.codex/worktrees/<number>/<project>
];

const firstText = (list: unknown): string => {
  const first: unknown = Array.isArray(list) ? list[0] : undefined;
  return typeof first === 'string' ? first : '';
};

/** The project a working folder belongs to: its last part, unless it is a worktree. */
function placeOf(payload: Json): Place {
  // A shell can be anywhere inside the project, so the folders of the window come first.
  const folder =
    firstText(payload['workspace_roots']) ||
    text(payload, 'cwd', 'workspaceRoot') ||
    firstText(payload['workspacePaths']);
  // The home folder is named after its owner, which nobody needs to see on screen.
  if (folder === homedir()) return { project: '~', branch: '', folder: '' };
  const parts = folder.split(/[\\/]/).filter(Boolean);
  const at = parts.lastIndexOf('worktrees') - 1;
  const known = at >= 0 ? WORKTREES.find(({ home }) => home === parts[at]) : undefined;
  const project = known && parts[at + known.project];
  if (!project) return { project: plainName(parts.at(-1) ?? ''), branch: '', folder };
  const branch = known.branch === null ? '' : (parts[at + known.branch] ?? '');
  const root = /^(.+)[\\/]\.claude[\\/]worktrees[\\/]/.exec(folder)?.[1] ?? '';
  return { project: plainName(project), branch: plainName(branch), folder: root };
}

const MODES: Record<string, Mode> = {
  plan: 'plan',
  acceptEdits: 'edits',
  auto: 'auto',
  bypassPermissions: 'bypass',
};

/** Hooks run in parallel, so a tool report can land this long after the event that followed it. */
const LATE_MS = 1000;

interface Last {
  state: State;
  at: number;
  tool: string;
  /** The first folder seen: agents move around, but the session is still about that one. */
  place: Place;
}

/** What holds for a whole session, and is not in every message. */
interface Traits {
  title: string;
  mode: Mode | null;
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

const LASTS: Record<string, number> = { '5m': 5 * 60, '1h': 60 * 60 };

function readCache(payload: Json): Cache | null {
  const { warm, ttl, expires_at: expires } = asObject(payload['prompt_cache']);
  if (typeof warm !== 'boolean') return null;
  return {
    warm,
    expiresAt: typeof expires === 'number' ? expires * 1000 : null,
    lasts: LASTS[String(ttl)] ?? 5 * 60,
  };
}

function readPullRequest(payload: Json): PullRequest | null {
  const { number, review_state: state } = asObject(payload['pr']);
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) return null;
  return { number, review: REVIEWS.find((review) => review === state) ?? null };
}

/** Context, limits, cache and pull request, from what Claude Code passes to its status line. */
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
    cache: readCache(payload),
    pr: readPullRequest(payload),
  };
}

export class AgentHooks {
  private readonly last = new RecentMap<Last>();
  private readonly tasks = new RecentMap<TaskList>();
  private readonly traits = new RecentMap<Traits>();
  /** What was still running in the background when a session last stopped. */
  private readonly jobs = new RecentMap<string[]>();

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
    // The Agents Window runs Claude's hooks as well as its own.
    if (agent === 'claude' && text(payload, 'cursor_version') !== '') return [];
    const event = squash(eventName ?? text(payload, 'hook_event_name', 'hookEventName'));
    // A subagent shares its parent's session id, but works and asks for permission on its own.
    const ids = ['conversation_id', 'session_id', 'sessionId', 'conversationId'];
    const parent = text(payload, ...ids).slice(0, MAX_ID);
    this.countTasks(`${agent}/${parent}`, event, payload);
    const subagent = text(payload, agent === 'copilot' ? 'agentId' : 'agent_id').slice(0, MAX_ID);
    const { title, mode } = this.traitsOf(`${agent}/${parent}`, payload, subagent !== '');
    let state = toState(agent, event, payload);
    if (!state) return [];
    if (state === DONE && subagent === '') state = this.afterTurn(`${agent}/${parent}`, payload);

    const session = subagent === '' ? parent : `${parent}/${subagent}`;
    const key = `${agent}/${session}`;
    const last = this.last.get(key);
    const place = last?.place.project ? last.place : placeOf(payload);
    const next: Last = { state, at: now, tool: toolName(payload), place };
    const events: OverlayEvent[] = [];
    if (!last || !isOutdated(event, next, last)) {
      this.last.set(key, next);
      const tasks = this.taskCount(`${agent}/${parent}`);
      const used = toolUse(event, payload);
      events.push({
        agent,
        session,
        ...state,
        ...(place.project ? { project: place.project } : {}),
        ...(place.folder ? { folder: place.folder } : {}),
        ...(place.branch ? { branch: place.branch } : {}),
        ...(title ? { title } : {}),
        ...(mode ? { mode } : {}),
        ...(tasks ? { tasks } : {}),
        ...(used ? { used } : {}),
        ...(event === 'sessionend' ? { gone: true } : {}),
      });
    }
    if (event === 'sessionend') {
      this.tasks.delete(key);
      this.traits.delete(key);
      this.jobs.delete(key);
      // Subagents that were cut off never report that they stopped.
      for (const other of [...this.last.keys()]) {
        if (!other.startsWith(`${key}/`)) continue;
        this.last.delete(other);
        events.push({ agent, session: other.slice(agent.length + 1), ...IDLE });
      }
    }
    return events;
  }

  /**
   * A turn that left something running is not done yet. But a server that has been running since
   * an earlier turn is no reason to wait.
   */
  private afterTurn(key: string, payload: Json): State {
    const running = backgroundJobs(payload);
    const before = this.jobs.get(key) ?? [];
    this.jobs.set(key, running);
    if (running.length === 0) return DONE;
    const news = running.some((id) => id === '' || !before.includes(id));
    return { ...(news ? IDLE : DONE), background: running.length };
  }

  private traitsOf(key: string, payload: Json, subagent: boolean): Traits {
    const known = this.traits.get(key) ?? { title: '', mode: null };
    const mode = text(payload, 'permission_mode');
    const traits = {
      title: plainName(text(payload, 'session_title')) || known.title,
      // A subagent can have a mode of its own, which says nothing about the session.
      mode: mode === '' || subagent ? known.mode : (MODES[mode] ?? null),
    };
    this.traits.set(key, traits);
    return traits;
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
  const over = last.state.state === 'done' || last.state.background !== undefined;
  // Claude says that it is idle a minute after it stopped, whatever goes on in the background.
  if (event === 'notification' && next.state === IDLE) return last.state.background !== undefined;
  // `Allow Bash?` says more than the notification that follows it.
  if (next.state === NEEDS_INPUT) return event === 'notification' && asks(last.state);
  if (asks(next.state)) return false;
  const late = next.at - last.at < LATE_MS;
  if (event === 'pretooluse') return late && (asks(last.state) || over);
  if (event !== 'posttooluse' && event !== 'posttoolusefailure') return false;
  if (over) return late;
  // Another tool of the same turn finished; the question is still open.
  return asks(last.state) && last.tool !== '' && last.tool !== next.tool;
}
