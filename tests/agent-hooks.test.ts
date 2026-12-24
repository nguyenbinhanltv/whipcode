import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { test } from 'node:test';
import { AgentHooks, readUsage } from '../src/main/agent-hooks';
import type { Agent, OverlayEvent } from '../src/shared/types';

/** "state" or "state:label", or null when the overlay should not change. */
function show(agent: Agent, payload: object | string, event?: string): string | null {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const [result] = new AgentHooks().read(agent, event, body);
  if (!result) return null;
  assert.equal(result.agent, agent);
  return result.label ? `${result.state}:${result.label}` : result.state;
}

test('codex', () => {
  const hook = (hook_event_name: string, rest = {}): string | null =>
    show('codex', { hook_event_name, session_id: 's', ...rest });
  assert.equal(hook('UserPromptSubmit', { prompt: 'hi' }), 'working:Thinking...');
  assert.equal(hook('PreToolUse', { tool_name: 'Bash' }), 'working:Running...');
  assert.equal(hook('PreToolUse', { tool_name: 'apply_patch' }), 'working:Editing...');
  assert.equal(hook('PreToolUse', { tool_name: 'mcp__docs__read' }), 'working:Thinking...');
  assert.equal(hook('PreToolUse', { tool_name: 'request_user_input' }), 'idle:Question for you');
  assert.equal(hook('PermissionRequest', { tool_name: 'Bash' }), 'idle:Allow Bash?');
  assert.equal(hook('PostToolUse', { tool_response: 'output text' }), 'working:Thinking...');
  assert.equal(hook('PostToolUse', { tool_response: { isError: true } }), 'error');
  assert.equal(hook('Stop', { stop_hook_active: false }), 'done');
  assert.equal(hook('Interrupt'), 'idle');
  assert.equal(hook('SessionEnd', { reason: 'other' }), 'idle');
  assert.equal(hook('PreCompact'), 'working:Compacting...');
});

test('claude', () => {
  const hook = (hook_event_name: string, rest = {}): string | null =>
    show('claude', { hook_event_name, session_id: 's', ...rest });
  assert.equal(hook('PreToolUse', { tool_name: 'Edit' }), 'working:Editing...');
  assert.equal(hook('PreToolUse', { tool_name: 'Bash' }), 'working:Running...');
  assert.equal(hook('PreToolUse', { tool_name: 'BashOutput' }), 'working:Thinking...');
  assert.equal(hook('PreToolUse', { tool_name: 'AskUserQuestion' }), 'idle:Question for you');
  assert.equal(hook('PermissionRequest', { tool_name: 'Bash' }), 'idle:Allow Bash?');
  assert.equal(hook('PostToolUse', { tool_response: {} }), 'working:Thinking...');
  assert.equal(hook('PostToolUseFailure', { error: 'boom' }), 'error');
  const notify = (notification_type: string): string | null =>
    hook('Notification', { notification_type });
  assert.equal(notify('elicitation_dialog'), 'idle:Question for you');
  assert.equal(notify('idle_prompt'), 'idle');
  assert.equal(notify('auth_success'), null);
  assert.equal(hook('Stop', { stop_hook_active: false }), 'done');
  assert.equal(hook('SubagentStop', { agent_id: 'x' }), 'idle');
  assert.equal(hook('SessionEnd', { reason: 'other' }), 'idle');
});

test('sessions and subagents are told apart', () => {
  const session = (agent: Agent, payload: object): string | undefined =>
    new AgentHooks().read(agent, 'Stop', JSON.stringify(payload))[0]?.session;
  assert.equal(session('claude', { session_id: 'a' }), 'a');
  assert.equal(session('claude', { session_id: 'a', agent_id: 'b' }), 'a/b');
  assert.equal(session('codex', { session_id: 'c' }), 'c');
  assert.equal(session('grok', { sessionId: 'd' }), 'd');
  assert.equal(session('antigravity', { conversationId: 'e' }), 'e');
  assert.equal(session('claude', { session_id: 5 }), '');
});

test('a question stays open while other tools of the turn finish', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, tool_name: string, now: number): string | undefined =>
    hooks.read('claude', undefined, JSON.stringify({ hook_event_name, tool_name }), now)[0]?.label;
  assert.equal(send('PermissionRequest', 'Bash', 1000), 'Allow Bash?');
  assert.equal(send('PostToolUse', 'Read', 5000), undefined);
  assert.equal(send('PostToolUse', 'Bash', 6000), 'Thinking...');
  // A question from an MCP server does not say which tool asked.
  const ask = { hook_event_name: 'Notification', notification_type: 'elicitation_dialog' };
  assert.equal(hooks.read('claude', undefined, JSON.stringify(ask), 7000).length, 1);
  assert.equal(send('PostToolUse', 'mcp__x__y', 9000), 'Thinking...');
});

test('closing a session also clears the subagents it cut off', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, session_id: string, agent_id?: string): string[] =>
    hooks
      .read('claude', undefined, JSON.stringify({ hook_event_name, session_id, agent_id }))
      .map(({ session, state }) => `${session}:${state}`);
  send('PreToolUse', 'a', 'helper');
  send('PreToolUse', 'ab', 'helper');
  assert.deepEqual(send('Stop', 'a'), ['a:done']);
  assert.deepEqual(send('SessionEnd', 'a'), ['a:idle', 'a/helper:idle']);
  assert.deepEqual(send('SessionEnd', 'ab'), ['ab:idle', 'ab/helper:idle']);
});

test('grok sends both spellings of the event name', () => {
  const hook = (hookEventName: string, hook_event_name: string, rest = {}): string | null =>
    show('grok', { hookEventName, hook_event_name, ...rest });
  const shell = { toolName: 'run_terminal_command', tool_name: 'run_terminal_command' };
  assert.equal(hook('pre_tool_use', 'PreToolUse', shell), 'working:Running...');
  assert.equal(show('grok', { hookEventName: 'pre_tool_use', ...shell }), 'working:Running...');
  assert.equal(
    hook('pre_tool_use', 'PreToolUse', { toolName: 'search_replace' }),
    'working:Editing...',
  );
  assert.equal(hook('post_tool_use_failure', 'PostToolUseFailure', { error: 'boom' }), 'error');
  assert.equal(
    hook('notification', 'Notification', { notificationType: 'permission_prompt' }),
    'idle:Need input!',
  );
  assert.equal(hook('notification', 'Notification', { notificationType: 'idle_prompt' }), null);
  assert.equal(hook('stop', 'Stop', { reason: 'end_turn' }), 'done');
  assert.equal(hook('stop', 'Stop', { reason: 'session_end' }), null);
  assert.equal(hook('stop_failure', 'StopFailure', { error: 'rate_limit' }), 'error:Limit reached');
  assert.equal(hook('stop_cancelled', 'StopCancelled', { reason: 'user_interrupt' }), 'idle');
});

test('antigravity takes the event from the URL', () => {
  const hook = (event: string, payload = {}): string | null => show('antigravity', payload, event);
  assert.equal(hook('PreInvocation', { invocationNum: 1 }), 'working:Thinking...');
  assert.equal(hook('PreToolUse', { toolCall: { name: 'run_command' } }), 'working:Running...');
  assert.equal(hook('PreToolUse', { toolCall: { name: 'write_file' } }), 'working:Editing...');
  assert.equal(hook('PreToolUse', { toolCall: { name: 'ask_question' } }), 'idle:Question for you');
  assert.equal(hook('PostToolUse', { result: 'ok', error: '' }), 'working:Thinking...');
  assert.equal(hook('PostToolUse', { error: 'exit status 1' }), 'error');
  assert.equal(hook('Stop', { terminationReason: 'NO_TOOL_CALL', error: '' }), 'done');
  assert.equal(hook('Stop', { terminationReason: 'ERROR' }), 'error');
  assert.equal(hook('Stop', { terminationReason: 'USER_CANCELED' }), 'idle');
});

test('an approval request is not hidden by a late tool start', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, now: number): string | undefined =>
    hooks.read('codex', undefined, JSON.stringify({ hook_event_name, tool_name: 'Bash' }), now)[0]
      ?.label;
  assert.equal(send('PermissionRequest', 1000), 'Allow Bash?');
  assert.equal(send('PreToolUse', 1100), undefined);
  assert.equal(send('PostToolUse', 1200), 'Thinking...');
  assert.equal(send('PreToolUse', 2500), 'Running...');
});

test('a late tool report does not undo a finished turn', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, now: number): string | undefined =>
    hooks.read('codex', undefined, JSON.stringify({ hook_event_name }), now)[0]?.state;
  assert.equal(send('Stop', 1000), 'done');
  assert.equal(send('PostToolUse', 1100), undefined);
  assert.equal(send('UserPromptSubmit', 1200), 'working');
  assert.equal(send('PreToolUse', 1300), 'working');
});

test('only closing the session makes it gone', () => {
  const hooks = new AgentHooks();
  const gone = (hook_event_name: string): boolean | undefined =>
    hooks.read('codex', undefined, JSON.stringify({ hook_event_name }))[0]?.gone;
  assert.equal(gone('Stop'), undefined);
  assert.equal(gone('SessionEnd'), true);
  assert.equal(gone('UserPromptSubmit'), undefined);
});

test('odd payloads never throw', () => {
  assert.equal(show('codex', 'not json'), null);
  assert.equal(show('codex', 'null'), null);
  assert.equal(show('codex', '[]'), null);
  assert.equal(show('antigravity', '', 'Stop'), 'done');
  assert.equal(show('antigravity', { toolCall: null }, 'PreToolUse'), 'working:Thinking...');
  assert.equal(show('claude', { hook_event_name: 7 }), null);
  // Sessions that never say goodbye must not pile up.
  const hooks = new AgentHooks();
  for (let i = 0; i < 1000; i++) hooks.read('claude', 'PreToolUse', `{"session_id":"${i}"}`);
  assert.equal(hooks.read('claude', 'SessionEnd', '{"session_id":"999"}').length, 1);
});

test('reading and browsing are told apart from other work', () => {
  const read = (tool_name: string) =>
    new AgentHooks().read('claude', 'PreToolUse', JSON.stringify({ session_id: 's', tool_name }))[0];
  assert.equal(read('Read')?.activity, 'read');
  assert.equal(read('Grep')?.label, 'Reading...');
  assert.equal(read('WebSearch')?.activity, 'web');
  assert.equal(read('Bash')?.activity, undefined);
});

test('compacting by hand ends in a rest, an automatic one in more work', () => {
  assert.equal(show('claude', { hook_event_name: 'PostCompact', trigger: 'manual' }), 'idle');
  assert.equal(show('claude', { hook_event_name: 'PostCompact', trigger: 'auto' }), 'working:Thinking...');
  assert.equal(show('claude', { hook_event_name: 'StopFailure', error: 'rate_limit' }), 'error:Limit reached');
});

test('a session is named after the first folder it was seen in', () => {
  const hooks = new AgentHooks();
  const project = (payload: object): string | undefined =>
    hooks.read('claude', 'PreToolUse', JSON.stringify({ tool_name: 'Bash', ...payload }))[0]?.project;
  assert.equal(project({ session_id: 'a', cwd: '/Users/x/dev/shop' }), 'shop');
  assert.equal(project({ session_id: 'a', cwd: '/Users/x/dev/shop/src' }), 'shop');
  assert.equal(project({ session_id: 'a' }), 'shop');
  assert.equal(project({ session_id: 'b', cwd: 'C:\\work\\api\\' }), 'api');
  assert.equal(project({ session_id: 'c', cwd: '/x/Dự án đầu tiên' }), 'Du an dau tien');
  assert.equal(project({ session_id: 'd', cwd: homedir() }), '~');
  assert.equal(project({ session_id: 'e' }), undefined);
  assert.equal(project({ session_id: 'f', workspacePaths: ['/x/site'] }), 'site');
});

test('a question says what it is about', () => {
  const ask = (tool_name?: string): string | null =>
    show('claude', { hook_event_name: 'PermissionRequest', ...(tool_name ? { tool_name } : {}) });
  assert.equal(ask('WebFetch'), 'idle:Allow WebFetch?');
  assert.equal(ask('mcp__github__create_issue'), 'idle:Allow github?');
  assert.equal(ask('ExitPlanMode'), 'idle:Approve the plan?');
  assert.equal(ask('AskUserQuestion'), 'idle:Question for you');
  assert.equal(ask('AVeryLongToolNameIndeed'), 'idle:Allow AVeryLongTool?');
  assert.equal(ask(), 'idle:Need input!');
});

test('the notification after a permission request does not blur the question', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, rest: object, at: number): (string | undefined)[] =>
    hooks
      .read('claude', undefined, JSON.stringify({ hook_event_name, session_id: 's', ...rest }), at)
      .map((event) => event.label);
  assert.deepEqual(send('PermissionRequest', { tool_name: 'Bash' }, 0), ['Allow Bash?']);
  const generic = { notification_type: 'permission_prompt' };
  assert.deepEqual(send('Notification', generic, 6000), []);
  assert.deepEqual(send('PostToolUse', { tool_name: 'Bash' }, 9000), ['Thinking...']);
  assert.deepEqual(send('Notification', generic, 12000), ['Need input!']);
});

test('an answered MCP question lets the work go on', () => {
  const answered = { hook_event_name: 'Notification', notification_type: 'elicitation_response' };
  assert.equal(show('claude', answered), 'working:Thinking...');
});

test('a failed turn says why, and is over', () => {
  const fail = (error?: string) =>
    new AgentHooks().read('claude', 'StopFailure', JSON.stringify({ session_id: 's', error }))[0];
  assert.deepEqual(
    ['rate_limit', 'authentication_failed', 'server_error', 'unknown', undefined].map((error) => {
      const event = fail(error);
      assert.equal(event?.turnOver, true);
      return [event?.label, event?.problem];
    }),
    [
      ['Limit reached', 'limit'],
      ['Please sign in', 'account'],
      ['Server error', 'server'],
      ['Turn failed', undefined],
      ['Turn failed', undefined],
    ],
  );
});

test('the tasks of a session are counted, not read', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, rest: object = {}, session_id = 's') =>
    hooks.read('claude', undefined, JSON.stringify({ hook_event_name, session_id, ...rest }))[0];
  const create = (task_id: string): void => {
    assert.equal(send('TaskCreated', { task_id, task_subject: 'secret' }), undefined);
  };
  const tasks = (): unknown => send('PostToolUse', { tool_name: 'Bash' })?.tasks;
  const update = (taskId: string, status: string): unknown =>
    send('PostToolUse', { tool_name: 'TaskUpdate', tool_input: { taskId, status } })?.tasks;

  assert.equal(tasks(), undefined);
  ['1', '2', '3'].forEach(create);
  assert.deepEqual(tasks(), { done: 0, total: 3 });
  send('TaskCompleted', { task_id: '1' });
  assert.deepEqual(update('1', 'completed'), { done: 1, total: 3 });
  assert.deepEqual(send('PreToolUse', { agent_id: 'helper' })?.tasks, { done: 1, total: 3 });
  assert.equal(send('PreToolUse', {}, 'other')?.tasks, undefined);
  assert.deepEqual(update('2', 'deleted'), { done: 1, total: 2 });
  send('TaskCompleted', { task_id: '3' });
  assert.deepEqual(tasks(), { done: 2, total: 2 });
  // The next list starts from zero.
  create('4');
  assert.deepEqual(tasks(), { done: 0, total: 1 });
  assert.ok(!JSON.stringify(send('Stop')).includes('secret'));
});

test('context and limits come from the status line', () => {
  const body = {
    session_id: 'abc',
    context_window: { used_percentage: 43.6, context_window_size: 200000 },
    rate_limits: {
      five_hour: { used_percentage: 81, resets_at: 1_800_000_000 },
      seven_day: { used_percentage: 'a lot' },
    },
    workspace: { current_dir: '/secret' },
  };
  assert.deepEqual(readUsage(JSON.stringify(body)), {
    session: 'abc',
    context: 44,
    limits: [{ window: 'five_hour', used: 81, resetsAt: 1_800_000_000_000 }],
    cache: null,
    pr: null,
  });
});

test('a status line without numbers says nothing', () => {
  const none = { session: '', context: null, limits: [], cache: null, pr: null };
  for (const body of ['{}', '[]', '{"context_window":null}', '{"context_window":{"used_percentage":null}}']) {
    assert.deepEqual(readUsage(body), none, body);
  }
  assert.equal(readUsage('not json'), null);
});

test('commands that go on in the background are neither a cheer nor a question', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, now: number, rest = {}): OverlayEvent | undefined =>
    hooks.read('claude', undefined, JSON.stringify({ hook_event_name, session_id: 's', ...rest }), now)[0];
  const shell = { id: 'b1', type: 'shell', status: 'running', description: 'x', command: 'secret' };
  const stopped = send('Stop', 1000, { background_tasks: [shell, { ...shell, id: 'b2' }] });
  assert.equal(stopped?.state, 'idle');
  assert.equal(stopped?.label, undefined);
  assert.equal(stopped?.background, 2);
  assert.ok(!JSON.stringify(stopped).includes('secret'));
  // The tool that started it reports late, and a minute later Claude says that it is idle.
  assert.equal(send('PostToolUse', 1200, { tool_name: 'Bash' }), undefined);
  assert.equal(send('Notification', 61_000, { notification_type: 'idle_prompt' }), undefined);
  // When the command is over, Claude goes on by itself, and then it is really done.
  assert.equal(send('UserPromptSubmit', 90_000)?.background, undefined);
  assert.equal(send('Stop', 95_000, { background_tasks: [] })?.state, 'done');
});

test('a server that has been running since an earlier turn does not hold up the cheer', () => {
  const hooks = new AgentHooks();
  const stop = (...ids: string[]): string => {
    const background_tasks = ids.map((id) => ({ id, type: 'shell', status: 'running' }));
    const body = JSON.stringify({ hook_event_name: 'Stop', session_id: 's', background_tasks });
    const [event] = hooks.read('claude', undefined, body);
    return `${event?.state} ${event?.background ?? 0}`;
  };
  assert.equal(stop('server'), 'idle 1');
  assert.equal(stop('server'), 'done 1');
  assert.equal(stop('server', 'build'), 'idle 2');
  assert.equal(stop('server'), 'done 1');
  assert.equal(stop(), 'done 0');
});

test('subagents and finished tasks do not count as background commands', () => {
  const stop = (...background_tasks: object[]): string | null =>
    show('claude', { hook_event_name: 'Stop', session_id: 's', background_tasks });
  assert.equal(stop({ type: 'subagent', status: 'running' }), 'done');
  assert.equal(stop({ type: 'shell', status: 'completed' }), 'done');
  assert.equal(stop({ type: 'monitor' }), 'idle');
  assert.equal(show('claude', { hook_event_name: 'Stop', background_tasks: 'many' }), 'done');
});

test('a worktree is shown as a part of its project', () => {
  const place = (cwd: string): string => {
    const [event] = new AgentHooks().read('claude', 'PreToolUse', JSON.stringify({ cwd }));
    return [event?.project, event?.branch].filter(Boolean).join(' @ ');
  };
  assert.equal(place('/Users/x/dev/shop/.claude/worktrees/fix-login'), 'shop @ fix-login');
  assert.equal(place('/Users/x/dev/shop/.claude/worktrees/fix-login/src/ui'), 'shop @ fix-login');
  assert.equal(place('C:\\dev\\shop\\.claude\\worktrees\\fix-login'), 'shop @ fix-login');
  assert.equal(place('/Users/x/.cursor/worktrees/shop/k3x'), 'shop @ k3x');
  assert.equal(place('/Users/x/.codex/worktrees/4f1a/shop'), 'shop');
  // Folders that only look like one.
  assert.equal(place('/Users/x/worktrees/shop'), 'shop');
  assert.equal(place('/Users/x/dev/.claude'), '.claude');
  assert.equal(place('/.claude/worktrees'), 'worktrees');
});

test('the title and the mode of a session stay until they change', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, rest = {}): string => {
    const body = JSON.stringify({ hook_event_name, session_id: 's', ...rest });
    const [event] = hooks.read('claude', undefined, body);
    return `${event?.title ?? '-'} ${event?.mode ?? '-'}`;
  };
  assert.equal(send('UserPromptSubmit', { permission_mode: 'default' }), '- -');
  assert.equal(send('UserPromptSubmit', { session_title: 'Sửa lỗi', permission_mode: 'plan' }), 'Sua loi plan');
  assert.equal(send('PreToolUse', { tool_name: 'Read' }), 'Sua loi plan');
  assert.equal(send('PreToolUse', { agent_id: 'a', permission_mode: 'bypassPermissions' }), 'Sua loi plan');
  assert.equal(send('PreToolUse', { permission_mode: 'acceptEdits' }), 'Sua loi edits');
  assert.equal(send('Stop', { permission_mode: 'dontAsk' }), 'Sua loi -');
  send('SessionEnd');
  assert.equal(send('UserPromptSubmit'), '- -');
});

test('a refused command is said, and the turn goes on', () => {
  const [event] = new AgentHooks().read(
    'claude',
    undefined,
    JSON.stringify({ hook_event_name: 'PermissionDenied', tool_name: 'Bash', reason: 'secret' }),
  );
  assert.deepEqual([event?.state, event?.label, event?.problem], ['error', 'Denied: Bash', 'blocked']);
  assert.equal(event?.turnOver, undefined);
  assert.ok(!JSON.stringify(event).includes('secret'));
});

test('after a usage limit, a session goes on by itself or asks for you', () => {
  const notify = (notification_type: string): string | null =>
    show('claude', { hook_event_name: 'Notification', notification_type });
  assert.equal(notify('quota_auto_resume_fired'), 'working:Thinking...');
  assert.equal(notify('quota_auto_resume_stale'), 'idle:Limit is over');
  assert.equal(notify('quota_auto_resume_disabled'), null);
  assert.equal(notify('agent_needs_input'), 'idle:Need input!');
  assert.equal(notify('agent_completed'), null);
});

test('the time a tool ran is passed on, but not the time you were asked something', () => {
  const hooks = new AgentHooks();
  const after = (tool_name: string, duration_ms: unknown, event = 'PostToolUse') => {
    const body = { hook_event_name: event, session_id: 's', cwd: '/x/shop', tool_name, duration_ms };
    return hooks.read('claude', undefined, JSON.stringify(body))[0]?.used;
  };
  assert.deepEqual(after('Bash', 2500), { tool: 'Bash', time: 2.5 });
  assert.deepEqual(after('mcp__github__create_issue', 40), { tool: 'github', time: 0.04 });
  assert.deepEqual(after('Bash', 100, 'PostToolUseFailure'), { tool: 'Bash', time: 0.1 });
  for (const tool of ['AskUserQuestion', 'ExitPlanMode', 'Agent']) assert.equal(after(tool, 9000), undefined);
  for (const odd of [undefined, '5', -1, null]) assert.equal(after('Bash', odd), undefined);
  assert.equal(after('Bash', 5, 'PreToolUse'), undefined);
});
