import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentHooks } from '../src/main/agent-hooks';
import type { Agent } from '../src/shared/types';

/** "state" or "state:label", or null when the overlay should not change. */
function show(agent: Agent, payload: object | string, event?: string): string | null {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const result = new AgentHooks().read(agent, event, body);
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
  assert.equal(hook('PreToolUse', { tool_name: 'request_user_input' }), 'idle:Need input!');
  assert.equal(hook('PermissionRequest', { tool_name: 'Bash' }), 'idle:Need input!');
  assert.equal(hook('PostToolUse', { tool_response: 'output text' }), 'working:Thinking...');
  assert.equal(hook('PostToolUse', { tool_response: { isError: true } }), 'error');
  assert.equal(hook('Stop', { stop_hook_active: false }), 'done');
  assert.equal(hook('Interrupt'), 'idle');
  assert.equal(hook('SessionEnd', { reason: 'other' }), 'idle');
  assert.equal(hook('PreCompact'), null);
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
  assert.equal(hook('stop_failure', 'StopFailure', { error: 'rate_limit' }), 'error');
  assert.equal(hook('stop_cancelled', 'StopCancelled', { reason: 'user_interrupt' }), 'idle');
});

test('antigravity takes the event from the URL', () => {
  const hook = (event: string, payload = {}): string | null => show('antigravity', payload, event);
  assert.equal(hook('PreInvocation', { invocationNum: 1 }), 'working:Thinking...');
  assert.equal(hook('PreToolUse', { toolCall: { name: 'run_command' } }), 'working:Running...');
  assert.equal(hook('PreToolUse', { toolCall: { name: 'write_file' } }), 'working:Editing...');
  assert.equal(hook('PreToolUse', { toolCall: { name: 'ask_question' } }), 'idle:Need input!');
  assert.equal(hook('PostToolUse', { result: 'ok', error: '' }), 'working:Thinking...');
  assert.equal(hook('PostToolUse', { error: 'exit status 1' }), 'error');
  assert.equal(hook('Stop', { terminationReason: 'NO_TOOL_CALL', error: '' }), 'done');
  assert.equal(hook('Stop', { terminationReason: 'ERROR' }), 'error');
  assert.equal(hook('Stop', { terminationReason: 'USER_CANCELED' }), 'idle');
});

test('an approval request is not hidden by a late tool start', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, now: number): string | undefined =>
    hooks.read('codex', undefined, JSON.stringify({ hook_event_name, tool_name: 'Bash' }), now)
      ?.label;
  assert.equal(send('PermissionRequest', 1000), 'Need input!');
  assert.equal(send('PreToolUse', 1100), undefined);
  assert.equal(send('PostToolUse', 1200), 'Thinking...');
  assert.equal(send('PreToolUse', 2500), 'Running...');
});

test('a late tool report does not undo a finished turn', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string, now: number): string | undefined =>
    hooks.read('codex', undefined, JSON.stringify({ hook_event_name }), now)?.state;
  assert.equal(send('Stop', 1000), 'done');
  assert.equal(send('PostToolUse', 1100), undefined);
  assert.equal(send('UserPromptSubmit', 1200), 'working');
  assert.equal(send('PreToolUse', 1300), 'working');
});

test('closing the session does not cut a celebration short', () => {
  const hooks = new AgentHooks();
  const send = (hook_event_name: string): string | undefined =>
    hooks.read('codex', undefined, JSON.stringify({ hook_event_name }))?.state;
  assert.equal(send('Stop'), 'done');
  assert.equal(send('SessionEnd'), undefined);
  assert.equal(send('UserPromptSubmit'), 'working');
  assert.equal(send('SessionEnd'), 'idle');
});

test('odd payloads never throw', () => {
  assert.equal(show('codex', 'not json'), null);
  assert.equal(show('codex', 'null'), null);
  assert.equal(show('codex', '[]'), null);
  assert.equal(show('antigravity', '', 'Stop'), 'done');
  assert.equal(show('antigravity', { toolCall: null }, 'PreToolUse'), 'working:Thinking...');
  assert.equal(show('claude', { hook_event_name: 7 }), null);
});
