import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  MAX_LABEL_LENGTH,
  WHIPPER_STATES,
  type OverlayEvent,
  type WhipperState,
} from '../shared/types';

const HOST = '127.0.0.1';
const MAX_BODY_BYTES = 4096;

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
  return cleaned
    ? { state: state as WhipperState, label: cleaned }
    : { state: state as WhipperState };
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function route(
  req: IncomingMessage,
  res: ServerResponse,
  onEvent: (event: OverlayEvent) => void,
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
    onEvent(parseEvent(await readBody(req)));
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, 'not found');
}

/** Listens on loopback only. Rejects if the port cannot be bound. */
export function startHookServer(
  port: number,
  onEvent: (event: OverlayEvent) => void,
): Promise<HookServer> {
  const server = createServer((req, res) => {
    route(req, res, onEvent).catch((error: unknown) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const known = error instanceof HttpError;
      if (!known) console.error('[hooks]', error);
      // The body may be unread (413, 403), so do not keep the socket for another request.
      res.setHeader('Connection', 'close');
      send(res, known ? error.status : 500, {
        ok: false,
        error: known ? error.message : 'internal error',
      });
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
