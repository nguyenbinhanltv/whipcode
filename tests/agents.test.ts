import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentBoard } from '../src/renderer/agents';

const view = (board: AgentBoard): string => `${board.current.agent}:${board.current.state}`;

test('a finished agent does not hide one that is still working', () => {
  const board = new AgentBoard();
  board.report('claude', 'working', null);
  board.report('codex', 'done', null);
  assert.equal(view(board), 'claude:working');
  board.report('claude', 'idle', null);
  assert.equal(view(board), 'codex:done');
});

test('an agent that needs you comes first', () => {
  const board = new AgentBoard();
  board.report('claude', 'working', null);
  board.report('grok', 'idle', 'Need input!');
  assert.equal(view(board), 'grok:idle');
  board.report('claude', 'working', null);
  assert.equal(view(board), 'grok:idle');
  board.report('grok', 'working', null);
  board.report('grok', 'done', null);
  assert.equal(view(board), 'claude:working');
});

test('a forgotten question gives way to working agents, then comes back', () => {
  const board = new AgentBoard();
  board.report('grok', 'idle', 'Need input!');
  board.update(121);
  board.report('claude', 'working', null);
  assert.equal(view(board), 'claude:working');
  board.report('claude', 'idle', null);
  assert.equal(view(board), 'grok:idle');
});

test('two busy agents take turns without flickering', () => {
  const board = new AgentBoard();
  board.report('claude', 'working', null);
  board.report('codex', 'working', null);
  assert.equal(view(board), 'claude:working');
  board.update(4);
  assert.equal(view(board), 'codex:working');
  board.report('claude', 'working', null);
  board.update(1);
  assert.equal(view(board), 'codex:working');
});

test('done and error clear by themselves', () => {
  const board = new AgentBoard();
  board.report('codex', 'working', null);
  board.report('codex', 'error', null);
  board.update(4.1);
  assert.equal(view(board), 'codex:working');
  board.report('codex', 'done', null);
  board.update(5.1);
  // Everyone rests: the bot keeps the last costume.
  assert.equal(view(board), 'codex:idle');
});

test('a silent agent stops counting as working', () => {
  const board = new AgentBoard();
  board.report('claude', 'working', null);
  board.update(15 * 60 + 1);
  assert.equal(view(board), 'claude:idle');
});
