import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  AGENTS,
  MAX_LABEL_LENGTH,
  WHIPPER_STATES,
  type Agent,
  type OverlayEvent,
  type WhipperState,
} from '../shared/types';
import { AgentHooks } from './agent-hooks';

const HOST = '127.0.0.1';
const MAX_EVENT_BYTES = 4096;
/** Agents send whole tool results to their hooks, and those can be large files. */
const MAX_HOOK_BYTES = 16 * 1024 * 1024;

/** `hostApp` is what the hook says about the app its session runs in. */
export type OnEvent = (event: OverlayEvent, hostApp?: string) => void;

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

/** Reduces a label to what the pixel font can draw: printable ASCII, no accents. */
export function cleanLabel(label: string): string {
  return label
    .replace(/[đĐ]/g, (c) => (c === 'đ' ? 'd' : 'D'))
    .replace(/…/g, '...')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7e]/gu, '?')
    .trim()
    .slice(0, MAX_LABEL_LENGTH);
}

export function parseEvent(body: string): OverlayEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new HttpError(400, 'body must be valid JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new HttpError(400, 'body must be an object');
  const { state, label } = raw as Record<string, unknown>;
  if (!WHIPPER_STATES.includes(state as WhipperState)) {
    throw new HttpError(400, `state must be one of: ${WHIPPER_STATES.join(', ')}`);
  }
  if (label !== undefined && typeof label !== 'string') {
    throw new HttpError(400, 'label must be a string');
  }
  const cleaned = label === undefined ? '' : cleanLabel(label);
  const event = { agent: 'claude', session: '', state: state as WhipperState } as const;
  return cleaned ? { ...event, label: cleaned } : event;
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
  onEvent: OnEvent,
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
    const { 'x-host-app': header } = req.headers;
    const hostApp = typeof header === 'string' ? header : undefined;
    const body = await readBody(req, MAX_HOOK_BYTES);
    for (const event of hooks.read(agent as Agent, eventName, body)) onEvent(event, hostApp);
    return send(res, 200, {});
  }
  throw new HttpError(404, 'not found');
}

/** Listens on loopback only. Rejects if the port cannot be bound. */
export function startHookServer(
  port: number,
  onEvent: OnEvent,
): Promise<HookServer> {
  const hooks = new AgentHooks();
  const server = createServer((req, res) => {
    route(req, res, hooks, onEvent).catch((error: unknown) => {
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
        url: `http://${HOST}:${port}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
