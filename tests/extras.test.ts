import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock, test } from 'node:test';
import { Countdown, MAX_COUNTDOWN } from '../src/main/countdown';
import { isSafeAccelerator } from '../src/shared/accelerator';
import { isQuiet, parseQuietHours } from '../src/main/quiet-hours';
import { appFrom, HostApps, showWindow } from '../src/main/host-apps';
import { Reminders } from '../src/main/reminders';
import { Stats } from '../src/main/stats';
import type { Store } from '../src/main/store';
import { UpdateWatch } from '../src/main/update-watch';
import { isNewer } from '../src/main/version';
import { AgentBoard } from '../src/renderer/agents';
import { OfficeCat } from '../src/renderer/cat';
import { Gauges } from '../src/renderer/gauges';
import { isDark, outfitFor } from '../src/renderer/seasons';
import { signOf, signPath, STATE_SIGNS, type StateSign } from '../src/renderer/state-signs';
import { Temper } from '../src/renderer/temper';
import { clockTime } from '../src/renderer/time';
import { roughTime } from '../src/shared/strings';
import type { OverlayEvent, Usage } from '../src/shared/types';

const at = (time: string): Date => new Date(`2026-06-01T${time}:00`);

test('quiet hours can run past midnight', () => {
  const night = { from: '22:00', to: '07:00' };
  for (const [time, quiet] of [
    ['21:59', false],
    ['22:00', true],
    ['03:00', true],
    ['06:59', true],
    ['07:00', false],
  ] as const) {
    assert.equal(isQuiet(night, at(time)), quiet, time);
  }
  assert.equal(isQuiet({ from: '09:00', to: '17:00' }, at('12:00')), true);
  assert.equal(isQuiet({ from: '09:00', to: '17:00' }, at('17:00')), false);
  assert.equal(isQuiet(null), false);
});

test('malformed quiet hours count as none', () => {
  for (const bad of [null, 'night', {}, { from: '25:00', to: '07:00' }, { from: '7', to: '8' }]) {
    assert.equal(parseQuietHours(bad), null);
  }
  assert.equal(parseQuietHours({ from: '08:00', to: '08:00' }), null);
});

test('an open question comes up again after 1 and 5 minutes, until it is answered', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const reminded: string[] = [];
    const reminders = new Reminders(
      (event) => reminded.push(event.session),
      () => ({ remindQuestions: true, silenceAfter: 0 }),
    );
    const event = (session: string, state: OverlayEvent['state'], label?: string): OverlayEvent => ({
      agent: 'claude',
      session,
      state,
      ...(label ? { label } : {}),
    });
    reminders.hear(event('a', 'idle', 'Need input!'));
    reminders.hear(event('b', 'idle', 'Need input!'));
    reminders.hear(event('c', 'idle'));
    mock.timers.tick(59_000);
    assert.deepEqual(reminded, []);
    reminders.hear(event('b', 'working'));
    reminders.hear(event('b', 'whip'));
    mock.timers.tick(1_000);
    assert.deepEqual(reminded, ['a']);
    mock.timers.tick(240_000);
    assert.deepEqual(reminded, ['a', 'a']);
    mock.timers.tick(3_600_000);
    assert.equal(reminded.length, 2);
  } finally {
    mock.timers.reset();
  }
});

test('stats survive a restart and unlock each achievement once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-whipper-stats-'));
  try {
    const path = join(dir, 'stats.json');
    const unlocked: string[] = [];
    const stats = new Stats(path, (title) => unlocked.push(title));
    for (let combo = 1; combo <= 6; combo++) stats.hit(combo);
    stats.finish('claude', 'shop');
    stats.finish('codex');
    stats.coffee(false);
    assert.deepEqual(unlocked, ['First Crack', 'Overclocker', 'Team Player']);
    stats.coffee(true);
    stats.flush();
    assert.ok(existsSync(path));
    const again = new Stats(path, (title) => unlocked.push(title));
    again.hit(2);
    again.flush();
    assert.deepEqual(again.totals, {
      whips: 7,
      bestCombo: 6,
      coffees: 2,
      strikesEnded: 1,
      strokes: 0,
      bestGroove: 0,
      questDays: 0,
      finished: { claude: 1, codex: 1, grok: 0, antigravity: 0, cursor: 0, copilot: 0, opencode: 0, other: 0 },
      projects: new Map([['shop', 1]]),
    });
    assert.deepEqual(unlocked.slice(3), ['Good Boss']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the bot strikes after too many whips, and coffee ends it', () => {
  const temper = new Temper();
  let last = false;
  for (let i = 0; i < 15; i++) last = temper.whipped();
  assert.ok(last && temper.onStrike);
  assert.equal(temper.whipped(), false);
  assert.equal(temper.coffee(), true);
  assert.equal(temper.onStrike, false);
  assert.equal(temper.coffee(), false);
});

test('whips now and then never lead to a strike, and a strike ends by itself', () => {
  const temper = new Temper();
  for (let i = 0; i < 100; i++) {
    temper.whipped();
    temper.update(8);
  }
  assert.equal(temper.onStrike, false);
  for (let i = 0; i < 15; i++) temper.whipped();
  temper.update(121);
  assert.equal(temper.onStrike, false);
  assert.equal(temper.whipped(), false);
});

test('outfits follow the calendar', () => {
  const day = (iso: string): string => outfitFor(new Date(`${iso}T12:00:00`));
  assert.equal(day('2026-12-24'), 'santa');
  assert.equal(day('2026-12-31'), 'plain');
  assert.equal(day('2026-07-01'), 'plain');
  // Tet falls on 17 February 2026 and 6 February 2027.
  for (const tet of ['2026-02-17', '2026-02-12', '2027-02-06', '2027-02-10']) {
    assert.equal(day(tet), 'tet', tet);
  }
  assert.equal(day('2026-03-10'), 'plain');
  assert.equal(day('2026-10-31'), 'halloween');
  assert.equal(day('2026-11-01'), 'plain');
  // The full moon of the eighth month is on 25 September 2026 and 15 September 2027.
  assert.equal(day('2026-09-25'), 'midautumn');
  assert.equal(day('2027-09-15'), 'midautumn');
  assert.equal(day('2026-10-05'), 'plain');
  assert.ok(isDark(at('23:00')) && isDark(at('05:00')) && !isDark(at('12:00')));
});

test('your birthday comes before every other holiday, and every year', () => {
  const day = (iso: string, birthday: string): string =>
    outfitFor(new Date(`${iso}T12:00:00`), birthday);
  assert.equal(day('2026-12-24', '12-24'), 'birthday');
  assert.equal(day('2026-12-25', '12-24'), 'santa');
  assert.equal(day('2027-02-28', '02-29'), 'birthday');
  assert.equal(day('2028-02-28', '02-29'), 'plain');
  assert.equal(day('2028-02-29', '02-29'), 'birthday');
  assert.equal(day('2026-07-01', ''), 'plain');
});

test('the cat sleeps on the keyboard only while nobody needs it', () => {
  const random = mock.method(Math, 'random', () => 0.2);
  try {
    const cat = new OfficeCat();
    const office = { desksFrom: 74, free: 300, keyboardFree: true };
    const run = (seconds: number, now = office): void => {
      for (let t = 0; t < seconds; t += 0.05) cat.update(0.05, now);
    };
    run(30);
    assert.ok(cat.covers(124, 75), 'it has jumped onto the keyboard');
    run(4, { ...office, keyboardFree: false });
    assert.ok(!cat.covers(124, 75), 'and leaves when somebody wants to type');
    assert.ok(cat.head && cat.head.x < 74, 'back to its place on the floor');
    run(1, { ...office, free: 20 });
    assert.equal(cat.head, null, 'there is no cat without room for one');
  } finally {
    random.mock.restore();
  }
});

test('times are written short', () => {
  assert.deepEqual([0, 42, 725, 3729].map(clockTime), ['0:00', '0:42', '12:05', '1:02:09']);
  assert.deepEqual([42, 250, 3900].map((time) => roughTime('en', time)), ['42s', '4m', '1h 5m']);
});

test('versions compare by number, not by letter', () => {
  assert.ok(isNewer('v0.10.0', '0.9.3'));
  assert.ok(isNewer('1.0.0', '0.99.99'));
  assert.ok(!isNewer('0.2.0', '0.2.0') && !isNewer('v0.1.9', '0.2.0'));
});

test('a shortcut never takes a key you type with', () => {
  for (const good of ['CommandOrControl+Shift+W', 'CommandOrControl+Alt+W', 'F8', 'Shift+Ctrl+Space', 'Alt+1']) {
    assert.ok(isSafeAccelerator(good), good);
  }
  for (const bad of ['Banana+Q', 'Q', 'Shift+Q', 'Comand+W', 'Ctrl+', 'Ctrl', 'Ctrl+QQ', 'Space', '']) {
    assert.ok(!isSafeAccelerator(bad), bad);
  }
});

test('a busy session that goes quiet is brought up once, unless a subagent is still at it', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const reminded: string[] = [];
    const reminders = new Reminders(
      (event, kind) => reminded.push(`${kind} ${event.session}`),
      () => ({ remindQuestions: false, silenceAfter: 5 }),
    );
    const working = (session: string): void =>
      reminders.hear({ agent: 'claude', session, state: 'working' });
    working('a');
    working('b');
    reminders.hear({ agent: 'claude', session: 'c', state: 'idle', label: 'Allow Bash?' });
    mock.timers.tick(4 * 60_000);
    working('b/helper');
    mock.timers.tick(60_000);
    assert.deepEqual(reminded, ['silence a']);
    mock.timers.tick(4 * 60_000);
    assert.deepEqual(reminded, ['silence a', 'silence b']);
    mock.timers.tick(3_600_000);
    assert.equal(reminded.length, 2);
  } finally {
    mock.timers.reset();
  }
});

test('only a real bundle id is remembered and opened', () => {
  const opened: string[] = [];
  const hosts = new HostApps((id) => opened.push(id), 'darwin');
  const at = (session: string) => ({ agent: 'claude', session }) as const;
  hosts.remember(at('a'), 'com.apple.Terminal');
  for (const bad of ['', '-a Calculator', '$__CFBundleIdentifier', '../x', undefined, 7]) {
    hosts.remember(at('b'), bad);
  }
  assert.equal(hosts.show(at('a')), true);
  assert.equal(hosts.has(at('b')), false);
  assert.equal(hosts.show(at('b')), false);
  assert.deepEqual(opened, ['com.apple.Terminal']);
});

test('on Windows, the hooks say which program to look for', () => {
  const tab = '0f1e2d3c-1111-2222-3333-444455556666';
  for (const [header, app] of [
    ['vscode||cli|', 'Code;'],
    ['vscode||claude-vscode|', 'Code;'],
    ['||claude-vscode|', 'Code;'],
    ['||claude-desktop|', 'claude'],
    ['WezTerm||cli|', 'wezterm-gui'],
    ['|JetBrains-JediTerm|cli|', 'idea64;'],
    [`||cli|${tab}`, 'WindowsTerminal'],
    [`vscode||cli|${tab}`, 'Code;'],
    ['||cli|', null],
    ['$TERM_PROGRAM|$TERMINAL_EMULATOR|$CLAUDE_CODE_ENTRYPOINT|$WT_SESSION', null],
    ['calc.exe|calc.exe|calc.exe|calc.exe', null],
    ['', null],
    [undefined, null],
  ] as const) {
    const found = appFrom(header, 'claude', 'win32');
    assert.ok(app === null ? found === null : found?.startsWith(app), `${header}: ${found}`);
  }
  assert.equal(appFrom(undefined, 'cursor', 'win32'), 'Cursor');
  assert.equal(appFrom('com.apple.Terminal', 'claude', 'linux'), null);

  const opened: string[][] = [];
  const hosts = new HostApps((...what) => opened.push(what), 'win32');
  hosts.remember({ agent: 'claude', session: 'a', project: 'shop' }, `||cli|${tab}`);
  assert.equal(hosts.show({ agent: 'claude', session: 'a' }), true);
  assert.deepEqual(opened, [['WindowsTerminal', 'shop']]);
});

test('on Windows, the right window comes to the front', { skip: process.platform !== 'win32' }, async () => {
  const windows = ['whipper one', 'whipper two'].map((title) =>
    spawn('powershell', [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = '${title}'; [void]$f.ShowDialog()`,
    ]),
  );
  try {
    const show = (project: string): Promise<string> =>
      new Promise((resolve) => showWindow('nothing-like-this;powershell', project, (_, title) => resolve(title)));
    let title = '';
    for (let i = 0; i < 20 && title !== 'whipper two'; i++) title = await show('Whipper Two');
    assert.equal(title, 'whipper two');
    assert.equal(await show('whipper one'), 'whipper one');
    assert.match(await show("'; exit 7 #"), /^whipper/);
  } finally {
    for (const window of windows) window.kill();
  }
});

test('asks for a new version once a week, and only if you want that', async () => {
  const day = 24 * 3_600_000;
  const values = { checkUpdates: false, updateChecked: 0 };
  const store = {
    get: (key: keyof typeof values) => values[key],
    set: (key: keyof typeof values, value: never) => void (values[key] = value),
  } as unknown as Pick<Store, 'get' | 'set'>;
  let asked = 0;
  let answer: string | null | Error = null;
  const found: string[] = [];
  const watch = new UpdateWatch(
    store,
    async () => {
      asked++;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    (version) => found.push(version),
  );
  let now = 100 * day;
  const after = async (days: number): Promise<number> => {
    await watch.check((now += days * day));
    return asked;
  };
  assert.equal(await after(0), 0);
  values.checkUpdates = true;
  assert.equal(await after(0), 1);
  assert.equal(await after(6), 1);
  assert.equal(await after(1), 2);
  // Without a connection it tries again the next day.
  const { warn } = console;
  console.warn = () => undefined;
  answer = new Error('offline');
  assert.equal(await after(7), 3);
  console.warn = warn;
  assert.equal(await after(0.9), 3);
  answer = '9.0.0';
  assert.equal(await after(0.1), 4);
  // The same version is news only once.
  assert.equal(await after(7), 5);
  assert.deepEqual(found, ['9.0.0']);
  // A clock that was set back a long way does not stop it.
  assert.equal(await after(-50), 6);
});

test('every state has a shape of its own', () => {
  const signs = Object.keys(STATE_SIGNS) as StateSign[];
  for (const sign of signs) {
    const { rows } = STATE_SIGNS[sign];
    assert.ok(rows.length === 7 && rows.every((row) => /^[.#]{7}$/.test(row)), sign);
  }
  assert.equal(new Set(signs.map(signPath)).size, signs.length);
  const states = [
    signOf({ state: 'working', label: null }),
    signOf({ state: 'idle', label: 'Allow Bash?' }),
    signOf({ state: 'done', label: null }),
    signOf({ state: 'error', label: 'Rate limit' }),
    signOf({ state: 'idle', label: null }),
  ];
  assert.deepEqual(states, ['works', 'asks', 'done', 'failed', 'rests']);
});

test('a countdown ends once, stays for a minute and is gone', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  try {
    const seen: (number | null | 'end')[] = [];
    const countdown = new Countdown(
      () => seen.push(countdown.endsAt),
      () => seen.push('end'),
    );
    countdown.start(25);
    mock.timers.tick(5 * 60_000);
    countdown.start(10);
    mock.timers.tick(10 * 60_000);
    assert.deepEqual(seen, [1000 + 25 * 60_000, 1000 + 15 * 60_000, 'end']);
    mock.timers.tick(60_000);
    assert.equal(seen.at(-1), null);

    countdown.start(5);
    countdown.stop();
    mock.timers.tick(10 * 60_000);
    assert.equal(seen.filter((one) => one === 'end').length, 1);
    countdown.start(100_000);
    assert.equal(countdown.minutes, MAX_COUNTDOWN);
  } finally {
    mock.timers.reset();
  }
});

test('the bot warns once at 80% and once at 95%', () => {
  const gauges = new Gauges(new AgentBoard());
  const context = (percent: number, session = 's'): number | null =>
    gauges.read({ session, context: percent, limits: [], cache: null, pr: null })?.percent ?? null;
  assert.deepEqual([50, 79, 80, 85, 94, 95, 99].map((percent) => context(percent)), [
    null,
    null,
    80,
    null,
    null,
    95,
    null,
  ]);
  assert.equal(context(81, 'other'), 81);
  // Compacting makes room, so the next time counts again.
  assert.equal(context(20), null);
  assert.equal(context(82), 82);
});

test('limits show until they reset', () => {
  const gauges = new Gauges(new AgentBoard());
  const now = Date.now();
  const usage: Usage = {
    session: 's',
    context: null,
    limits: [
      { window: 'five_hour', used: 83, resetsAt: now + 60_000 },
      { window: 'seven_day', used: 41, resetsAt: null },
    ],
    cache: null,
    pr: null,
  };
  assert.deepEqual(gauges.read(usage), { text: '5h limit: {0}%', percent: 83, account: true });
  assert.match(gauges.lines('en', now)[0] ?? '', /^5h limit: 83%, resets /);
  assert.match(gauges.lines('vi', now)[0] ?? '', /^Hạn mức 5h: 83%, mở lại /);
  assert.deepEqual(gauges.lines('en', now + 120_000), ['Week limit: 41%']);
  // A session without limits does not erase what another one said.
  gauges.read({ session: 'b', context: 10, limits: [], cache: null, pr: null });
  assert.equal(gauges.lines('en', now).length, 2);
});
