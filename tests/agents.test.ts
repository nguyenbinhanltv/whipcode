import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentBoard } from '../src/renderer/agents';
import type { Agent } from '../src/shared/types';

const only = (agent: Agent): { agent: Agent; session: string } => ({ agent, session: '' });
const claude = (session: string): { agent: Agent; session: string } => ({ agent: 'claude', session });
const view = (board: AgentBoard): string => `${board.current.agent}:${board.current.state}`;

test('a finished agent does not hide one that is still working', () => {
  const board = new AgentBoard();
  board.report(only('claude'), 'working', null);
  board.report(only('codex'), 'done', null);
  assert.equal(view(board), 'claude:working');
  board.report(only('claude'), 'idle', null);
  assert.equal(view(board), 'codex:done');
});

test('an agent that needs you comes first', () => {
  const board = new AgentBoard();
  board.report(only('claude'), 'working', null);
  board.report(only('grok'), 'idle', 'Need input!');
  assert.equal(view(board), 'grok:idle');
  board.report(only('claude'), 'working', null);
  assert.equal(view(board), 'grok:idle');
  board.report(only('grok'), 'working', null);
  board.report(only('grok'), 'done', null);
  assert.equal(view(board), 'claude:working');
});

test('a forgotten question gives way to working agents, then comes back', () => {
  const board = new AgentBoard();
  board.report(only('grok'), 'idle', 'Need input!');
  board.update(121);
  board.report(only('claude'), 'working', null);
  assert.equal(view(board), 'claude:working');
  board.report(only('claude'), 'idle', null);
  assert.equal(view(board), 'grok:idle');
});

test('two busy agents take turns without flickering', () => {
  const board = new AgentBoard();
  board.report(only('claude'), 'working', null);
  board.report(only('codex'), 'working', null);
  assert.equal(view(board), 'claude:working');
  board.update(4);
  assert.equal(view(board), 'codex:working');
  board.report(only('claude'), 'working', null);
  board.update(1);
  assert.equal(view(board), 'codex:working');
});

test('done and error clear by themselves', () => {
  const board = new AgentBoard();
  board.report(only('codex'), 'working', null);
  board.report(only('codex'), 'error', null);
  board.update(4.1);
  assert.equal(view(board), 'codex:working');
  board.report(only('codex'), 'done', null);
  board.update(5.1);
  // Everyone rests: the bot keeps the last costume.
  assert.equal(view(board), 'codex:idle');
});

test('a silent agent stops counting as working', () => {
  const board = new AgentBoard();
  board.report(only('claude'), 'working', null);
  board.update(15 * 60 + 1);
  assert.equal(view(board), 'claude:idle');
});

test('a question in one session survives the work of others', () => {
  const board = new AgentBoard();
  board.report(claude('a'), 'working', null);
  board.report(claude('b'), 'idle', 'Need input!');
  for (let i = 0; i < 20; i++) {
    assert.equal(board.report(claude('a'), 'working', 'Editing...'), false);
    assert.equal(board.report(claude('b/helper'), 'working', 'Running...'), false);
    board.update(1);
    assert.equal(board.current.label, 'Need input!');
  }
  board.report(claude('b'), 'working', 'Thinking...');
  assert.equal(view(board), 'claude:working');
});

test('only the session on screen counts as shown', () => {
  const board = new AgentBoard();
  assert.equal(board.report(claude('a'), 'working', null), true);
  assert.equal(board.report(claude('b'), 'done', null), false);
  assert.equal(board.report(claude('a'), 'done', null), true);
});

test('a question nobody can answer any more is forgotten', () => {
  const board = new AgentBoard();
  board.report(claude('gone'), 'idle', 'Need input!');
  board.update(60 * 60 + 1);
  assert.equal(board.current.label, null);
});
