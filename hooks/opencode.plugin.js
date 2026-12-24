// Shows OpenCode's sessions in Claude Whipper. It passes on the ids of the sessions, the folder,
// and the names of tools: no prompts, commands or files. It never waits for an answer, so it cannot
// slow OpenCode down, and it does nothing while Claude Whipper is closed.

import { hostname } from 'node:os';

const SERVER = 'http://127.0.0.1:4789/hook/opencode';
/** Reports that may wait at the same time. */
const MAX_WAITING = 50;

function createReporter(folder) {
  /** The session that started a subagent's session. */
  const parents = new Map();
  /** Sessions in the middle of a turn. */
  const busy = new Set();
  let waiting = 0;
  let last = Promise.resolve();

  /** Sends one event after the other, so that they arrive in order. */
  const tell = (event, session, more = {}) => {
    if (!session || waiting >= MAX_WAITING) return;
    let owner = session;
    for (let i = 0; i < 10 && parents.has(owner); i++) owner = parents.get(owner);
    const helper = owner === session ? {} : { agent_id: session };
    const body = JSON.stringify({ session_id: owner, ...helper, cwd: folder, ...more });
    const machine = process.env.SSH_CONNECTION ? { 'X-Machine': hostname() } : {};
    waiting += 1;
    last = last
      .then(() =>
        fetch(`${SERVER}/${event}`, {
          method: 'POST',
          headers: { 'X-Host-App': process.env.__CFBundleIdentifier ?? '', ...machine },
          body,
          signal: AbortSignal.timeout(1000),
        }),
      )
      .catch(() => {})
      .then(() => void (waiting -= 1));
  };

  return {
    tell,
    adopt: (session, parent) => void (session && parent && parents.set(session, parent)),
    start(session) {
      if (busy.has(session)) return;
      busy.add(session);
      tell('UserPromptSubmit', session);
    },
    /** `event` says how the turn ended. Whatever is said about the same turn later is ignored. */
    stop(event, session, more) {
      if (!busy.delete(session)) return;
      tell(parents.has(session) ? 'SubagentStop' : event, session, more);
    },
    ask: (session, tool) => tell('PermissionRequest', session, { tool_name: tool }),
    goOn: (session) => tell('PreInvocation', session),
    close(session) {
      busy.delete(session);
      tell(parents.has(session) ? 'SubagentStop' : 'SessionEnd', session);
      parents.delete(session);
    },
  };
}

/** OpenCode 2 */
function setup(ctx) {
  const folder = ctx.location.directory;
  const { tell, adopt, start, stop, ask, goOn, close } = createReporter(folder);
  const on = {
    'session.created': (data) => adopt(data.sessionID, data.parentID),
    'session.execution.started': (data) => start(data.sessionID),
    'session.execution.succeeded': (data) => stop('Stop', data.sessionID),
    'session.execution.failed': (data) => stop('StopFailure', data.sessionID),
    'session.execution.interrupted': (data) => stop('Interrupt', data.sessionID),
    'session.compaction.started': (data) => tell('PreCompact', data.sessionID),
    'session.compaction.ended': (data) => goOn(data.sessionID),
    'session.deleted': (data) => close(data.sessionID),
    'permission.asked': (data) => ask(data.sessionID, data.action),
    'permission.replied': (data) => goOn(data.sessionID),
    'form.created': (data) => ask(data.form?.sessionID, 'AskUserQuestion'),
    'form.replied': (data) => goOn(data.sessionID),
    'form.cancelled': (data) => goOn(data.sessionID),
  };
  const closing = new AbortController();
  const listen = async () => {
    for await (const { type, data, location } of ctx.event.subscribe({ signal: closing.signal })) {
      // Another copy of this plugin looks after the other folders.
      if (location && location.directory !== folder) continue;
      on[type]?.(data ?? {});
    }
  };
  listen().catch(() => {});
  ctx.tool.hook('execute.before', ({ tool, sessionID }) => tell('PreToolUse', sessionID, { tool_name: tool }));
  ctx.tool.hook('execute.after', ({ tool, sessionID, status }) =>
    tell(status === 'error' ? 'PostToolUseFailure' : 'PostToolUse', sessionID, { tool_name: tool }),
  );
  return () => closing.abort();
}

/** OpenCode 1, from 1.18.29 */
async function server({ directory }) {
  const { tell, adopt, start, stop, ask, goOn, close } = createReporter(directory);
  const failed = (error) =>
    error?.name === 'ProviderAuthError' ? { error: 'authentication_failed' } : {};
  const on = {
    'session.created': ({ info }) => adopt(info?.id, info?.parentID),
    'session.updated': ({ info }) => adopt(info?.id, info?.parentID),
    'session.status': ({ sessionID, status }) => {
      if (status?.type === 'busy') start(sessionID);
      else if (status?.type === 'idle') stop('Stop', sessionID);
    },
    'session.idle': ({ sessionID }) => stop('Stop', sessionID),
    'session.error': ({ sessionID, error }) =>
      error?.name === 'MessageAbortedError'
        ? stop('Interrupt', sessionID)
        : stop('StopFailure', sessionID, failed(error)),
    'session.deleted': ({ info }) => close(info?.id),
    'permission.asked': ({ sessionID, permission }) => ask(sessionID, permission),
    'permission.replied': ({ sessionID }) => goOn(sessionID),
    'question.asked': ({ sessionID }) => ask(sessionID, 'AskUserQuestion'),
    'question.replied': ({ sessionID }) => goOn(sessionID),
    'question.rejected': ({ sessionID }) => goOn(sessionID),
  };
  return {
    event: async ({ event }) => on[event.type]?.(event.properties ?? {}),
    'tool.execute.before': async ({ tool, sessionID }) => tell('PreToolUse', sessionID, { tool_name: tool }),
    'tool.execute.after': async ({ tool, sessionID }) => tell('PostToolUse', sessionID, { tool_name: tool }),
  };
}

export default { id: 'claude-whipper', setup, server };
