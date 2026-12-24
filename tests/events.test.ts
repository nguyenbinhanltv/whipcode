import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEvent } from '../src/main/hook-server';

const parse = (event: unknown) => parseEvent(JSON.stringify(event));

test('an event without a name still counts as Claude', () => {
  assert.deepEqual(parse({ state: 'working', label: 'Building' }), {
    agent: 'claude',
    session: '',
    state: 'working',
    label: 'Building',
  });
});

test('another program can say who it is and what it works on', () => {
  assert.deepEqual(
    parse({
      name: 'Làm bánh CI',
      project: 'whipcode',
      session: 'main/42',
      state: 'working',
      activity: 'web',
      tasks: { done: 2, total: 5 },
    }),
    {
      agent: 'other',
      name: 'Lam banh CI',
      project: 'whipcode',
      session: 'Lam banh CI:main_42',
      state: 'working',
      activity: 'web',
      tasks: { done: 2, total: 5 },
    },
  );
  assert.equal(parse({ name: 'ci', state: 'done', end: true }).gone, true);
});

test('the name of a known agent takes its looks', () => {
  const { agent, session, name } = parse({ name: 'Codex', session: 'a', state: 'idle' });
  assert.deepEqual([agent, session, name], ['codex', 'a', undefined]);
});

test('nonsense is refused with a reason', () => {
  for (const [event, reason] of [
    [{ state: 'nap' }, /state must be/],
    [{ state: 'idle', activity: 'sleep' }, /activity must be/],
    [{ state: 'idle', name: 7 }, /name must be a string/],
    [{ state: 'idle', tasks: { done: 6, total: 5 } }, /tasks must be/],
    [{ state: 'idle', tasks: 'many' }, /tasks must be/],
    [[], /state must be/],
  ] as const) {
    assert.throws(() => parse(event), reason);
  }
});
