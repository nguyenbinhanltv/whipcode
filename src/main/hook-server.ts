import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  AGENTS,
  MAX_LABEL_LENGTH,
  MAX_NAME_LENGTH,
  WHIPPER_STATES,
  ACTIVITIES,
  type Activity,
  type Agent,
  type OverlayEvent,
  type TaskCount,
  type Usage,
  type WhipperState,
} from '../shared/types';
import { drawable } from '../shared/letters';
import { AgentHooks, readUsage } from './agent-hooks';
import { Echoes } from './echoes';

const HOST = '127.0.0.1';
const MAX_EVENT_BYTES = 4096;
/** Agents send whole tool results to their hooks, and those can be large files. */
const MAX_HOOK_BYTES = 16 * 1024 * 1024;

/** `hostApp` is what the hook says about the app its session runs in. */
export type OnEvent = (event: OverlayEvent, hostApp?: string) => void;
export type OnUsage = (usage: Usage) => void;

export interface HookServer {
  readonly url: string;
  close(): Promise<void>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const MAX_SESSION = 100;
const MAX_PROJECT = 20;
const MAX_TASKS = 9999;

/** Without accents, for the small capitals on plates and tabs. */
const plain = (text: string): string =>
  text.replace(/[đĐ]/g, (char) => (char === 'đ' ? 'd' : 'D')).normalize('NFD').replace(/\p{M}/gu, '');

/** An optional string field, limited to what the pixel font can draw. */
function field(data: Record<string, unknown>, key: string, limit: number): string {
  const value = data[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, `${key} must be a string`);
  return drawable(value, limit);
}

function parseTasks(value: unknown): TaskCount | null {
  if (value === undefined || value === null) return null;
  const { done, total } = Object(value) as Record<string, unknown>;
  const valid = (count: unknown): count is number =>
    Number.isInteger(count) && (count as number) >= 0 && (count as number) <= MAX_TASKS;
  if (!valid(done) || !valid(total) || total === 0 || done > total) {
    throw new HttpError(400, 'tasks must be like { "done": 3, "total": 7 }');
  }
  return { done, total };
}

/** What any program can report about itself. Without a name it counts as Claude. */
export function parseEvent(body: string): OverlayEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new HttpError(400, 'body must be valid JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new HttpError(400, 'body must be an object');
  const data = raw as Record<string, unknown>;
  const { state, activity, end } = data;
  if (!WHIPPER_STATES.includes(state as WhipperState)) {
    throw new HttpError(400, `state must be one of: ${WHIPPER_STATES.join(', ')}`);
  }
  if (activity !== undefined && !ACTIVITIES.includes(activity as Activity)) {
    throw new HttpError(400, `activity must be one of: ${ACTIVITIES.join(', ')}`);
  }
  const label = field(data, 'label', MAX_LABEL_LENGTH);
  const name = plain(field(data, 'name', MAX_NAME_LENGTH));
  const project = plain(field(data, 'project', MAX_PROJECT));
  // A slash would make it a subagent of another session.
  const session = field(data, 'session', MAX_SESSION).replaceAll('/', '_');
  const machine = plain(field(data, 'machine', MAX_NAME_LENGTH));
  const tasks = parseTasks(data['tasks']);
  const agent = name === '' ? 'claude' : (AGENTS.find((one) => one === name.toLowerCase()) ?? 'other');
  return {
    agent,
    session: agent === 'other' ? `${name.replaceAll('/', '_')}:${session}` : session,
    state: state as WhipperState,
    ...(agent === 'other' ? { name } : {}),
    ...(label ? { label } : {}),
    ...(project ? { project } : {}),
    ...(machine ? { machine } : {}),
    ...(activity ? { activity: activity as Activity } : {}),
    ...(tasks ? { tasks } : {}),
    ...(end === true ? { gone: true } : {}),
  };
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Read to the end even when it is too much: hanging up early makes curl fail.
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) throw new HttpError(413, 'body too large');
  return Buffer.concat(chunks).toString('utf8');
}

/** A name without its domain, or '' for anything else: some shells pass on `$(hostname)` as it is. */
function machineName(header: unknown): string {
  const [name = ''] = typeof header === 'string' ? header.trim().split('.') : [];
  return /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name) ? name.slice(0, MAX_NAME_LENGTH) : '';
}

/** `/hook/<tool>`, or `/hook/<tool>/<event>` when the payload does not name the event. */
const HOOK_PATH = /^\/hook\/([a-z]+)(?:\/([A-Za-z]+))?$/;

function send(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function route(
  req: IncomingMessage,
  res: ServerResponse,
  hooks: AgentHooks,
  echoes: Echoes,
  onEvent: OnEvent,
  onUsage: OnUsage,
): Promise<void> {
  // Browsers always send Origin on cross-site POSTs; curl and hooks never do.
  // Refusing it stops any web page you visit from driving the overlay.
  if (req.headers.origin !== undefined) throw new HttpError(403, 'browser requests not allowed');

  const path = (req.url ?? '/').split('?')[0];
  if (path === '/health') {
    if (req.method !== 'GET') throw new HttpError(405, 'use GET');
    return send(res, 200, { ok: true });
  }
  if (path === '/event') {
    if (req.method !== 'POST') throw new HttpError(405, 'use POST');
    onEvent(parseEvent(await readBody(req, MAX_EVENT_BYTES)));
    return send(res, 200, { ok: true });
  }
  const [, agent, eventName] = HOOK_PATH.exec(path ?? '') ?? [];
  if (agent !== undefined) {
    if (!AGENTS.includes(agent as Agent)) throw new HttpError(404, 'unknown tool');
    if (req.method !== 'POST') throw new HttpError(405, 'use POST');
    const { 'x-host-app': header, 'x-grok-hook-event': grok, 'x-via': via } = req.headers;
    const machine = machineName(req.headers['x-machine']);
    // An app on another computer is none that a click could open here.
    const hostApp = typeof header === 'string' && machine === '' ? header : undefined;
    const body = await readBody(req, MAX_HOOK_BYTES);
    // Grok runs Claude's hooks as well as its own.
    if (agent === 'claude' && grok) return send(res, 200, {});
    if (agent === 'claude' && eventName === 'StatusLine') {
      const usage = readUsage(body);
      if (usage) onUsage(usage);
      return send(res, 200, {});
    }
    if (agent === 'claude' && echoes.repeats(String(via), body)) return send(res, 200, {});
    for (const event of hooks.read(agent as Agent, eventName, body)) {
      onEvent(machine === '' ? event : { ...event, machine }, hostApp);
    }
    return send(res, 200, {});
  }
  throw new HttpError(404, 'not found');
}

/** Listens on loopback only. Rejects if the port cannot be bound. */
export function startHookServer(
  port: number,
  onEvent: OnEvent,
  onUsage: OnUsage,
): Promise<HookServer> {
  const hooks = new AgentHooks();
  const echoes = new Echoes();
  const server = createServer((req, res) => {
    route(req, res, hooks, echoes, onEvent, onUsage).catch((error: unknown) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const known = error instanceof HttpError;
      if (!known) console.error('[hooks]', error);
      // The body may be unread (413, 403), so do not keep the socket for another request.
      res.setHeader('Connection', 'close');
      const status = known ? error.status : 500;
      // The agent reads this reply as its hook's answer, and `{}` always means "carry on".
      if (req.url?.startsWith('/hook/')) return send(res, status, {});
      send(res, status, { ok: false, error: known ? error.message : 'internal error' });
    });
  });
  server.requestTimeout = 5000;

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      server.on('error', (error) => console.error('[hooks]', error));
      resolve({
        // Port 0 means any free one.
        url: `http://${HOST}:${(server.address() as AddressInfo).port}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
