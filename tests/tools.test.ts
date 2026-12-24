import assert from 'node:assert/strict';
import { test } from 'node:test';
import marketplace from '../.claude-plugin/marketplace.json';
import snippet from '../claude-hooks-snippet.json';
import opencodePlugin from '../hooks/opencode.plugin.js';
import app from '../package.json';
import manifest from '../plugin/.claude-plugin/plugin.json';
import pluginHooks from '../plugin/hooks/hooks.json';
import { AgentHooks, readUsage } from '../src/main/agent-hooks';
import { CommandRunner, environment } from '../src/main/commands';
import { Echoes } from '../src/main/echoes';
import { Folders } from '../src/main/folders';
import { startHookServer } from '../src/main/hook-server';
import type { Agent, OverlayEvent } from '../src/shared/types';

/** "state" or "state:label", or null when the overlay should not change. */
function show(agent: Agent, payload: object, event?: string): string | null {
  const [result] = new AgentHooks().read(agent, event, JSON.stringify(payload));
  if (!result) return null;
  return result.label ? `${result.state}:${result.label}` : result.state;
}

async function listen() {
  const heard: OverlayEvent[] = [];
  const server = await startHookServer(0, (event) => void heard.push(event), () => {});
  return { heard, server, url: new URL('/', server.url).href.slice(0, -1) };
}

const until = async (ready: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((done) => setTimeout(done, 10));
};

test('the Agents Window says afterwards what it has done', () => {
  const hook = (hook_event_name: string, rest = {}): string | null =>
    show('cursor', { hook_event_name, conversation_id: 'c', cursor_version: '3', ...rest });
  assert.equal(hook('beforeSubmitPrompt'), 'working:Thinking...');
  assert.equal(hook('postToolUse', { tool_name: 'Shell' }), 'working:Running...');
  assert.equal(hook('postToolUse', { tool_name: 'Read' }), 'working:Reading...');
  assert.equal(hook('postToolUseFailure', { tool_name: 'Shell' }), 'error');
  assert.equal(hook('stop', { status: 'completed' }), 'done');
  assert.equal(hook('stop', { status: 'aborted' }), 'idle');
  assert.equal(hook('stop', { status: 'error' }), 'error:Turn failed');
  const [event] = new AgentHooks().read(
    'cursor',
    undefined,
    JSON.stringify({ hook_event_name: 'stop', conversation_id: 'c', workspace_roots: ['/code/shop'], cwd: '/code/shop/src' }),
  );
  assert.equal(event?.project, 'shop');
  // It runs the hooks of Claude Code as well, which would show the same session twice.
  assert.equal(show('claude', { hook_event_name: 'Stop', session_id: 'c', cursor_version: '3' }), null);
});

test('GitHub Copilot CLI names its events in the address', () => {
  const hook = (event: string, rest = {}): string | null => show('copilot', { sessionId: 's', ...rest }, event);
  assert.equal(hook('userPromptSubmitted'), 'working:Thinking...');
  assert.equal(hook('preToolUse', { toolName: 'view' }), 'working:Reading...');
  assert.equal(hook('preToolUse', { toolName: 'create' }), 'working:Editing...');
  assert.equal(hook('preToolUse', { toolName: 'ask_user' }), 'idle:Question for you');
  assert.equal(hook('notification', { notification_type: 'permission_prompt' }), 'idle:Need input!');
  assert.equal(hook('errorOccurred', { recoverable: true }), 'error');
  assert.equal(hook('errorOccurred', { recoverable: false }), 'error:Turn failed');
  assert.equal(hook('agentStop', { stopReason: 'end_turn' }), 'done');
  assert.equal(hook('sessionEnd'), 'idle');
  const [helper] = new AgentHooks().read('copilot', 'preToolUse', JSON.stringify({ sessionId: 's', agentId: 'a' }));
  assert.equal(helper?.session, 's/a');
});

// -- The plugin for OpenCode ----------------------------------------------------

interface Tool {
  tool: string;
  sessionID: string;
  status?: string;
}
interface Plugin {
  setup(ctx: object): () => void;
  server(input: { directory: string }): Promise<Record<string, (input: unknown) => Promise<void>>>;
}

/** Loads the plugin the way OpenCode would, but reporting to another port. */
async function loadPlugin(url: string): Promise<Plugin> {
  const source = opencodePlugin.replaceAll('http://127.0.0.1:4789', url);
  const loaded = (await import(`data:text/javascript,${encodeURIComponent(source)}`)) as { default: Plugin };
  return loaded.default;
}

const summary = ({ session, state, label, project }: OverlayEvent): string =>
  [session, state, label ?? '', project ?? ''].join(' ').trim();

test('OpenCode 2 reports through its plugin', async () => {
  const { heard, server, url } = await listen();
  try {
    const plugin = await loadPlugin(url);
    const queue: object[] = [
      { type: 'session.execution.started', data: { sessionID: 'a' } },
      { type: 'session.execution.started', data: { sessionID: 'x' }, location: { directory: '/code/other' } },
      { type: 'permission.asked', data: { sessionID: 'a', action: 'bash', resources: ['rm secret'] } },
      { type: 'permission.replied', data: { sessionID: 'a' } },
      { type: 'session.created', data: { sessionID: 'b', parentID: 'a' } },
      { type: 'session.execution.started', data: { sessionID: 'b' } },
      { type: 'session.execution.succeeded', data: { sessionID: 'b' } },
      { type: 'session.execution.succeeded', data: { sessionID: 'a' } },
      { type: 'something.new' },
    ];
    const tools = new Map<string, (tool: Tool) => void>();
    const stop = plugin.setup({
      location: { directory: '/code/shop' },
      tool: { hook: (name: string, run: (tool: Tool) => void) => void tools.set(name, run) },
      event: {
        async *subscribe() {
          yield* queue;
        },
      },
    });
    await until(() => heard.length >= 6);
    assert.deepEqual(heard.map(summary), [
      'a working Thinking... shop',
      'a idle Allow bash? shop',
      'a working Thinking... shop',
      'a/b working Thinking... shop',
      'a/b idle  shop',
      'a done  shop',
    ]);
    assert.ok(!JSON.stringify(heard).includes('secret'));
    heard.length = 0;
    tools.get('execute.before')?.({ tool: 'edit', sessionID: 'c' });
    tools.get('execute.after')?.({ tool: 'edit', sessionID: 'c', status: 'error' });
    await until(() => heard.length >= 2);
    assert.deepEqual(heard.map(({ state, label }) => label ?? state), ['Editing...', 'error']);
    stop();
  } finally {
    await server.close();
  }
});

test('OpenCode 1 reports through the same plugin', async () => {
  const { heard, server, url } = await listen();
  try {
    const plugin = await loadPlugin(url);
    const hooks = await plugin.server({ directory: '/code/shop' });
    const say = (type: string, properties: object): Promise<void> | undefined =>
      hooks['event']?.({ event: { type, properties } });
    await say('session.status', { sessionID: 'a', status: { type: 'busy' } });
    await say('session.status', { sessionID: 'a', status: { type: 'busy' } });
    await hooks['tool.execute.before']?.({ tool: 'webfetch', sessionID: 'a' });
    await say('session.status', { sessionID: 'a', status: { type: 'idle' } });
    await say('session.idle', { sessionID: 'a' });
    await say('session.status', { sessionID: 'a', status: { type: 'busy' } });
    await say('session.error', { sessionID: 'a', error: { name: 'MessageAbortedError' } });
    await say('session.idle', { sessionID: 'a' });
    await say('session.deleted', { info: { id: 'a' } });
    await until(() => heard.at(-1)?.gone === true);
    assert.deepEqual(heard.map(({ state, label }) => label ?? state), [
      'Thinking...',
      'Browsing...',
      'done',
      'Thinking...',
      'idle',
      'idle',
    ]);
  } finally {
    await server.close();
  }
});

// -- The plugin for Claude Code -------------------------------------------------

test('the plugin has the same hooks as the settings', () => {
  const plain = JSON.stringify(pluginHooks.hooks)
    .replaceAll(' -H \\"X-Machine: ${SSH_CONNECTION:+$(hostname)}\\" -H \\"X-Via: plugin\\"', '')
    .replaceAll('\\"http://127.0.0.1:${CLAUDE_WHIPPER_PORT:-4789}/hook/claude\\"', 'http://127.0.0.1:4789/hook/claude');
  assert.deepEqual(JSON.parse(plain), snippet.hooks);
  assert.equal(manifest.version, app.version);
  assert.equal(marketplace.plugins[0]?.name, manifest.name);
});

// -- The same news twice, and news from other computers -------------------------

test('a report that comes through the plugin and the settings counts once', async () => {
  const { heard, server, url } = await listen();
  const body = JSON.stringify({ hook_event_name: 'Stop', session_id: 's', cwd: '/code/shop' });
  const post = (headers: Record<string, string> = {}): Promise<Response> =>
    fetch(`${url}/hook/claude`, { method: 'POST', body, headers });
  try {
    await post();
    await post({ 'X-Via': 'plugin' });
    assert.equal(heard.length, 1);
    // The next turn may look just the same.
    await post({ 'X-Via': 'plugin' });
    await post();
    assert.equal(heard.length, 2);
  } finally {
    await server.close();
  }
});

test('the same report is only an echo for a while, and only another way', () => {
  let now = 0;
  const echoes = new Echoes(() => now);
  assert.equal(echoes.repeats('', 'a'), false);
  assert.equal(echoes.repeats('', 'a'), false);
  assert.equal(echoes.repeats('plugin', 'a'), true);
  assert.equal(echoes.repeats('plugin', 'a'), false);
  now += 60_000;
  assert.equal(echoes.repeats('', 'a'), false);
});

test('a session on another computer brings its name', async () => {
  const { heard, server, url } = await listen();
  const post = (machine: string): Promise<Response> =>
    fetch(`${url}/hook/claude`, {
      method: 'POST',
      body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: machine, cwd: '/code/shop' }),
      headers: { 'X-Machine': machine },
    });
  try {
    for (const machine of ['devbox.example.com', '', '$(hostname)', 'a-very-long-machine-name']) await post(machine);
    assert.deepEqual(heard.map(({ machine }) => machine), ['devbox', undefined, undefined, 'a-very-long-']);
  } finally {
    await server.close();
  }
});

// -- The status line ------------------------------------------------------------

test('the cache and the pull request come from the status line', () => {
  const read = (extra: object) => readUsage(JSON.stringify({ session_id: 's', ...extra }));
  const warm = read({ prompt_cache: { warm: true, ttl: '1h', expires_at: 1_800_000_000 } });
  assert.deepEqual(warm?.cache, { warm: true, expiresAt: 1_800_000_000_000, lasts: 3600 });
  const cold = read({ prompt_cache: { warm: false, ttl: '5m', expires_at: null } });
  assert.deepEqual(cold?.cache, { warm: false, expiresAt: null, lasts: 300 });
  assert.equal(read({ prompt_cache: null })?.cache, null);
  assert.deepEqual(read({ pr: { number: 12, review_state: 'approved', url: 'https://example.com' } })?.pr, {
    number: 12,
    review: 'approved',
  });
  assert.deepEqual(read({ pr: { number: 12, review_state: 'new' } })?.pr, { number: 12, review: null });
  assert.equal(read({ pr: { number: -1 } })?.pr, null);
});

// -- Your own commands ----------------------------------------------------------

test('your commands hear about the news, but nothing a shell could run', () => {
  const event = { project: '$(touch x) `shop` & "more"', label: 'Allow Bash?' };
  const env = environment('question', { who: 'Claude Code', event, took: null });
  assert.equal(env['WHIPPER_NEWS'], 'question');
  assert.equal(env['WHIPPER_TEXT'], 'Allow Bash?');
  assert.equal(env['WHIPPER_SECONDS'], '');
  assert.doesNotMatch(env['WHIPPER_PROJECT'] ?? '', /["'`$&|<>^%\\;(){}*]/);
});

test('a command runs, reports how it ended, and cannot stay forever', async () => {
  const node = `"${process.execPath}"`;
  const read = (name: string): string => `process.env.${name}`;
  const runner = new CommandRunner(
    () => ({
      question: `${node} -e "process.exit(${read('WHIPPER_PROJECT')} === 'shop' ? 0 : 1)"`,
      done: '',
      error: `${node} -e "setInterval(() => {}, 1000)"`,
    }),
    1500,
  );
  const details = { who: 'Claude Code', event: { project: 'shop' }, took: null };
  assert.equal(await runner.run('question', details), 0);
  assert.equal(await runner.run('question', { ...details, event: { project: 'other' } }), 1);
  assert.equal(await runner.run('done', details), null);
  assert.notEqual(await runner.run('error', details), 0);
});

// -- New sessions ---------------------------------------------------------------

test('a new session opens in a folder that is known and still there', () => {
  const opened: string[] = [];
  let schemes = ['claude://', 'claude-cli://'];
  const folders = new Folders((url) => void opened.push(url), (scheme) => schemes.includes(scheme));
  const event = (project: string, folder?: string, machine?: string): OverlayEvent => ({
    agent: 'claude',
    session: project,
    state: 'working',
    project,
    ...(folder === undefined ? {} : { folder }),
    ...(machine === undefined ? {} : { machine }),
  });
  const here = process.cwd();
  folders.remember(event('app', here), 'com.anthropic.claudefordesktop');
  folders.remember(event('remote', here, 'devbox'));
  folders.remember(event('unknown'));
  folders.remember(event('gone', `${here}-that-is-not-there`));
  folders.remember(event('shop', here));
  assert.deepEqual(folders.projects, ['shop', 'gone', 'app']);
  const folder = encodeURIComponent(here);
  assert.equal(folders.start('shop'), true);
  assert.equal(folders.start('app'), true);
  assert.equal(folders.start('gone'), false);
  assert.equal(folders.start('remote'), false);
  assert.deepEqual(opened, [`claude-cli://open?cwd=${folder}`, `claude://code/new?folder=${folder}`]);
  schemes = ['claude://'];
  folders.start('shop');
  assert.equal(opened.at(-1), `claude://code/new?folder=${folder}`);
  schemes = [];
  assert.equal(folders.available, false);
  assert.equal(folders.start('shop'), false);
});
