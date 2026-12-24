import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentBoard } from '../src/renderer/agents';
import type { Agent } from '../src/shared/types';

/** A board with a hand-driven clock. */
function setup(desks = 1) {
  let now = 1000;
  const board = new AgentBoard(() => now);
  board.resize(desks);
  const wait = (seconds: number): void => {
    now += seconds;
    board.update();
  };
  return { board, wait };
}

const only = (agent: Agent): { agent: Agent; session: string } => ({ agent, session: '' });
const claude = (session: string): { agent: Agent; session: string } => ({ agent: 'claude', session });
const seats = (board: AgentBoard): string =>
  board.seated.map((status) => (status ? status.session || '-' : '.')).join(' ');
const view = (board: AgentBoard): string => `${board.current.agent}:${board.current.state}`;

test('a finished agent does not hide one that is still working', () => {
  const { board } = setup();
  board.report(only('claude'), 'working', null);
  board.report(only('codex'), 'done', null);
  assert.equal(view(board), 'claude:working');
  board.report(only('claude'), 'idle', null);
  assert.equal(view(board), 'codex:done');
});

test('an agent that needs you comes first', () => {
  const { board } = setup();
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
  const { board, wait } = setup();
  board.report(only('grok'), 'idle', 'Need input!');
  wait(121);
  board.report(only('claude'), 'working', null);
  assert.equal(view(board), 'claude:working');
  board.report(only('claude'), 'idle', null);
  assert.equal(view(board), 'grok:idle');
});

test('two busy agents take turns without flickering', () => {
  const { board, wait } = setup();
  board.report(only('claude'), 'working', null);
  board.report(only('codex'), 'working', null);
  assert.equal(view(board), 'claude:working');
  wait(4);
  assert.equal(view(board), 'codex:working');
  board.report(only('claude'), 'working', null);
  wait(1);
  assert.equal(view(board), 'codex:working');
});

test('done and error clear by themselves', () => {
  const { board, wait } = setup();
  board.report(only('codex'), 'working', null);
  board.report(only('codex'), 'error', null);
  wait(4.1);
  assert.equal(view(board), 'codex:working');
  board.report(only('codex'), 'done', null);
  wait(5.1);
  // Everyone rests: the bot keeps the last costume.
  assert.equal(view(board), 'codex:idle');
});

test('a silent agent stops counting as working', () => {
  const { board, wait } = setup();
  board.report(only('claude'), 'working', null);
  wait(15 * 60 + 1);
  assert.equal(view(board), 'claude:idle');
});

test('a question in one session survives the work of others', () => {
  const { board, wait } = setup();
  board.report(claude('a'), 'working', null);
  board.report(claude('b'), 'idle', 'Need input!');
  for (let i = 0; i < 20; i++) {
    assert.equal(board.report(claude('a'), 'working', 'Editing...'), false);
    assert.equal(board.report(claude('b/helper'), 'working', 'Running...'), false);
    wait(1);
    assert.equal(board.current.label, 'Need input!');
  }
  board.report(claude('b'), 'working', 'Thinking...');
  assert.equal(view(board), 'claude:working');
});

test('only the session on screen counts as shown', () => {
  const { board } = setup();
  assert.equal(board.report(claude('a'), 'working', null), true);
  assert.equal(board.report(claude('b'), 'done', null), false);
  assert.equal(board.report(claude('a'), 'done', null), true);
});

test('a question nobody can answer any more is forgotten', () => {
  const { board, wait } = setup();
  board.report(claude('gone'), 'idle', 'Need input!');
  wait(60 * 60 + 1);
  assert.equal(board.current.label, null);
});

test('a turn is timed from the prompt to the end, questions included', () => {
  const { board, wait } = setup();
  board.report({ ...claude('a'), project: 'shop', newTurn: true }, 'working', 'Thinking...');
  wait(60);
  board.report(claude('a'), 'idle', 'Need input!');
  wait(30);
  board.report(claude('a'), 'working', 'Running...');
  assert.equal(board.since(board.current.turnSince ?? 0), 90);
  wait(10);
  board.report(claude('a'), 'done', null);
  assert.equal(board.current.took, 100);
  assert.equal(board.current.project, 'shop');
});

test('a new prompt restarts the clock even when the last turn never ended', () => {
  const { board, wait } = setup();
  board.report(claude('a'), 'working', null);
  wait(50);
  board.report({ ...claude('a'), newTurn: true }, 'working', null);
  wait(5);
  assert.equal(board.since(board.current.turnSince ?? 0), 5);
});

test('the list of sessions leaves out the ones at rest', () => {
  const { board, wait } = setup();
  board.report(claude('a'), 'working', null);
  board.report(claude('b'), 'idle', 'Need input!');
  board.report(only('codex'), 'done', null);
  assert.deepEqual(board.active.map((s) => s.state), ['working', 'idle', 'done']);
  wait(6);
  assert.deepEqual(board.active.map((s) => s.state), ['working', 'idle']);
});

test('a problem only you can fix stays on screen, others pass', () => {
  const { board, wait } = setup();
  board.report(claude('a'), 'working', null);
  board.report({ ...claude('a'), turnOver: true, problem: 'limit' }, 'error', 'Limit reached');
  wait(5);
  assert.deepEqual([board.current.state, board.current.label], ['idle', 'Limit reached']);
  assert.equal(board.current.problem, 'limit');
  board.report({ ...claude('a'), turnOver: true, problem: 'server' }, 'error', 'Server error');
  wait(5);
  // The turn is over, so it does not go back to work.
  assert.deepEqual([board.current.state, board.current.label], ['idle', null]);
});

test('news from a subagent counts for the session that waits for it', () => {
  const { board, wait } = setup();
  board.report(claude('a'), 'working', null);
  wait(100);
  board.report(claude('a/helper'), 'working', null);
  wait(1);
  const parent = board.active.find((status) => status.session === 'a');
  assert.equal(board.since(parent?.heard ?? 0), 1);
  assert.equal(board.since(parent?.since ?? 0), 101);
});

test('every session gets a desk and keeps it', () => {
  const { board, wait } = setup(3);
  assert.equal(seats(board), '- . .');
  for (const session of ['a', 'b', 'c']) board.report(claude(session), 'working', null);
  assert.equal(seats(board), 'a b c');
  for (let i = 0; i < 10; i++) {
    board.report(claude('bca'[i % 3] ?? ''), 'working', null);
    wait(3);
    assert.equal(seats(board), 'a b c');
  }
  // One too many has to stand, unless it needs you.
  board.report(claude('d'), 'working', null);
  wait(30);
  assert.deepEqual([seats(board), board.standing], ['a b c', 1]);
  assert.equal(board.report(claude('d'), 'idle', 'Allow Bash?'), true);
  assert.equal(seats(board), 'd b c');
  assert.equal(board.current.session, 'd');
});

test('the last desk moves up when the first one falls asleep', () => {
  const { board, wait } = setup(3);
  for (const session of ['a', 'b', 'c']) board.report(claude(session), 'working', null);
  board.report(claude('a'), 'done', null);
  wait(4);
  assert.equal(seats(board), 'a b c');
  wait(2);
  assert.equal(seats(board), 'c b .');
  board.report(claude('b'), 'idle', null);
  assert.equal(seats(board), 'c . .');
  board.report(claude('c'), 'idle', null);
  // Someone always sits at the first desk.
  assert.equal(seats(board), 'c . .');
});

test('fewer desks leave the others standing', () => {
  const { board } = setup(3);
  for (const session of ['a', 'b', 'c']) board.report(claude(session), 'working', null);
  board.resize(1);
  assert.deepEqual([seats(board), board.standing], ['a', 2]);
  board.resize(2);
  assert.deepEqual([seats(board), board.standing], ['a c', 1]);
});

test('a pinned session keeps its desk, even at rest, until it is closed', () => {
  const { board, wait } = setup();
  board.report(claude('a'), 'working', null);
  board.mark('claude', 'a', 'pinned');
  board.report({ ...claude('a'), mark: 'pinned' }, 'idle', null);
  board.report(claude('b'), 'idle', 'Allow Bash?');
  wait(5000);
  assert.equal(seats(board), 'a');
  assert.deepEqual(board.active.map((status) => status.session), ['a']);
  board.report(claude('b'), 'working', null);
  board.report({ ...claude('a'), mark: 'pinned', gone: true }, 'idle', null);
  assert.equal(seats(board), 'b');
});

test('a muted session gives way to everyone', () => {
  const { board } = setup();
  board.report({ ...claude('a'), mark: 'muted' }, 'idle', 'Allow Bash?');
  assert.equal(seats(board), 'a');
  board.report(claude('b'), 'working', null);
  assert.equal(seats(board), 'b');
});

test('subagents help at the desk of their session', () => {
  const { board, wait } = setup(3);
  board.report({ ...claude('a'), project: 'shop' }, 'working', null);
  board.report(claude('a/x'), 'working', null);
  board.report(claude('a/y'), 'working', null);
  assert.equal(seats(board), 'a . .');
  assert.equal(board.current.helpers.length, 2);
  // They can go on after the turn has ended.
  board.report(claude('a'), 'done', null);
  wait(6);
  assert.deepEqual([board.current.state, board.current.helpers.length], ['idle', 2]);
  assert.equal(board.active.length, 1);
  // What one of them asks, the session asks.
  board.report(claude('a/x'), 'idle', 'Allow Bash?');
  assert.equal(board.current.label, 'Allow Bash?');
  board.report(claude('a/x'), 'idle', null);
  board.report(claude('a/y'), 'idle', null);
  assert.deepEqual([board.current.label, board.current.helpers.length], [null, 0]);
  assert.equal(board.active.length, 0);
});

test('closing a session does not cut its celebration short', () => {
  const { board, wait } = setup();
  board.report(claude('a'), 'done', null);
  board.report({ ...claude('a'), gone: true }, 'idle', null);
  assert.equal(view(board), 'claude:done');
  wait(6);
  assert.equal(view(board), 'claude:idle');
});

test('after the cheer, a server in the background still shows', () => {
  const { board, wait } = setup();
  board.report({ ...claude('a'), background: 1, took: 90 }, 'done', null);
  assert.equal(board.current.took, 90);
  wait(6);
  assert.equal(view(board), 'claude:idle');
  assert.equal(board.current.background, 1);
  board.report(claude('a'), 'working', null);
  assert.equal(board.current.background, 0);
});
