// Starts the built app with a throwaway profile and checks that it really comes up:
// the hook server answers, every state is accepted, no errors are logged, and it quits when asked.
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electronPath from 'electron';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const port = await new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port: free } = probe.address();
    probe.close(() => resolve(free));
  });
});
const profile = await mkdtemp(join(tmpdir(), 'claude-whipper-smoke-'));
await writeFile(join(profile, 'config.json'), JSON.stringify({ muted: true }));

const child = spawn(electronPath, ['.', `--user-data-dir=${profile}`, '--enable-logging'], {
  env: { ...process.env, CLAUDE_WHIPPER_PORT: String(port) },
});
let log = '';
child.stdout.on('data', (data) => (log += data));
child.stderr.on('data', (data) => (log += data));
const exited = new Promise((resolve) => child.once('exit', resolve));

const base = `http://127.0.0.1:${port}`;
const post = (body) => fetch(`${base}/event`, { method: 'POST', body });
const failures = [];
const check = (name, ok) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failures.push(name);
};

try {
  let health = null;
  for (let i = 0; i < 100 && !health && child.exitCode === null; i++) {
    health = await fetch(`${base}/health`).then((r) => r.json(), () => null);
    if (!health) await sleep(100);
  }
  check('GET /health', health?.ok === true);
  if (health) {
    await sleep(500);
    for (const state of ['working', 'whip', 'done', 'error', 'idle']) {
      const response = await post(JSON.stringify({ state, label: 'smoke' }));
      check(`POST /event ${state}`, response.status === 200);
      await sleep(250);
    }
    for (const agent of ['claude', 'codex', 'grok', 'antigravity', 'cursor', 'copilot', 'opencode']) {
      const response = await fetch(`${base}/hook/${agent}/PreToolUse`, {
        method: 'POST',
        body: '{"tool_name":"Bash"}',
      });
      check(`POST /hook/${agent}`, response.status === 200 && (await response.text()) === '{}');
      await sleep(250);
    }
    check('rejects an unknown state', (await post('{"state":"nap"}')).status === 400);
    check('rejects broken JSON', (await post('{')).status === 400);
  }
  check('still running', child.exitCode === null);
  child.kill();
  // An error on the way out opens a dialog, and then it never ends. Windows ends it without asking.
  check('quits', await Promise.race([exited.then(() => true), sleep(60_000).then(() => false)]));
  check('no errors logged', !/startup failed|Uncaught|Refused to|Content Security/i.test(log));
} finally {
  child.kill('SIGKILL');
  await Promise.race([exited, sleep(3000)]);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed. App log:\n${log}`);
  process.exit(1);
}
