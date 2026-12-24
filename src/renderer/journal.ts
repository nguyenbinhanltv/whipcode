import { exactTime, roughTime, say as translate, timeOfDay, type Text } from '../shared/strings';
import { PROJECT_COLORS, ruleFor } from '../shared/projects';
import type { DayTimes, JournalApi, JournalPayload, Span, ToolTime } from '../shared/types';
import { barList, columnChart, hideTooltip, lane, reading, type Bar, type Reading } from './charts';
import { checkbox, el, select } from './settings-kit';
import { drawWeekCard, WEEK_CARD } from './week-card';

declare global {
  interface Window {
    journal: JournalApi;
  }
}

const api = window.journal;
const page = document.getElementById('page') as HTMLElement;
let now: JournalPayload;
let period = 7;
/** Names of projects are nobody's business until you say so. */
let namesOnCard = false;
let copied = '';

const PERIODS = [7, 14, 30] as const;
const ROWS = 8;
const HOUR = 3_600_000;

const say = (text: Text, ...values: (string | number)[]): string => translate(now.language, text, ...values);
const time = (seconds: number): string =>
  seconds > 0 && seconds < 60 ? say('under 1m') : roughTime(now.language, seconds);
const date = (at: number, form: Intl.DateTimeFormatOptions): string =>
  new Date(at).toLocaleDateString(now.language, form);
const colorOf = (project: string): string | null => {
  const { color } = ruleFor(now.projects, project);
  return color ? PROJECT_COLORS[color] : null;
};
const section = (title: Text, ...children: HTMLElement[]): HTMLElement =>
  el('section', {}, el('h2', {}, say(title)), ...children);
const chartCard = (...children: (Node | string)[]): HTMLElement =>
  el('div', { className: 'card chart-card' }, ...children);

const times = ({ worked, waited, done }: DayTimes): Reading[] => [
  { kind: 'worked', value: time(worked), name: say('agents worked') },
  { kind: 'waited', value: time(waited), name: say('waited for you') },
  { value: String(done), name: say('turns done') },
];

const legend = (): HTMLElement =>
  el(
    'p',
    { className: 'legend' },
    el('span', {}, el('i', { className: 'worked' }), say('agents worked')),
    el('span', {}, el('i', { className: 'waited' }), say('waited for you')),
  );

const add = (sum: DayTimes, more: DayTimes): DayTimes => ({
  worked: sum.worked + more.worked,
  waited: sum.waited + more.waited,
  done: sum.done + more.done,
});
const NOTHING: DayTimes = { worked: 0, waited: 0, done: 0 };

/** Adds up lines with the same name, the largest first. */
function collect<T>(lines: readonly T[], nameOf: (line: T) => string, join: (a: T, b: T) => T, size: (line: T) => number): T[] {
  const sums = new Map<string, T>();
  for (const line of lines) {
    const known = sums.get(nameOf(line));
    sums.set(nameOf(line), known ? join(known, line) : line);
  }
  return [...sums.values()].sort((a, b) => size(b) - size(a));
}

// -- Today ----------------------------------------------------------------------

/** Joins stretches that touch, so that an hour of work is one mark. */
function merged(spans: readonly Span[]): Span[] {
  const result: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const last = result.findLast(({ doing }) => doing === span.doing);
    if (last && span.from - last.to < 60_000) last.to = Math.max(last.to, span.to);
    else result.push({ ...span });
  }
  // Waiting is drawn on top: that is what you want to see.
  return result.sort((a, b) => Number(a.doing === 'waited') - Number(b.doing === 'waited'));
}

function todaySection(width: number): HTMLElement {
  const start = now.days.at(-1)?.start ?? 0;
  const spans = now.today.map((span) => ({ ...span, from: Math.max(span.from, start) }));
  if (spans.length === 0) {
    return section('Today', el('div', { className: 'card empty' }, say('Nothing yet today.')));
  }
  const first = new Date(Math.min(...spans.map(({ from }) => from))).setMinutes(0, 0, 0);
  const last = Math.max(...spans.map(({ to }) => to));
  const range = { from: first, to: Math.max(last, first + 3 * HOUR) };
  const count = (range.to - range.from) / HOUR;
  const step = count <= 6 ? 1 : count <= 12 ? 2 : 4;
  const hours: number[] = [];
  for (let at = first; at <= range.to; at += step * HOUR) hours.push(at);

  const projects = now.days.at(-1)?.projects ?? [];
  const timeOf = (project: string): number => projects.find((one) => one.project === project)?.worked ?? 0;
  const names = [...new Set(spans.map(({ project }) => project))].sort((a, b) => timeOf(b) - timeOf(a));
  const track = width - 28 - 110 - 74 - 20;
  const rows = names.slice(0, ROWS).map((project) => {
    const stretches = merged(spans.filter((span) => span.project === project)).map(({ doing, from, to }) => ({
      kind: doing,
      from,
      to,
      title: `${project}, ${timeOfDay(from)} - ${timeOfDay(to)}`,
      readings: [
        {
          kind: doing,
          value: time((to - from) / 1000),
          name: say(doing === 'worked' ? 'agents worked' : 'waited for you'),
        },
      ],
    }));
    const color = colorOf(project);
    const dot = el('i', { className: 'dot' });
    if (color) dot.style.background = color;
    return el(
      'div',
      { className: 'lane-row' },
      el('span', { className: 'name', title: project }, ...(color ? [dot] : []), project),
      lane(stretches, range, track, hours) as unknown as HTMLElement,
      el('span', { className: 'value' }, time(timeOf(project))),
    );
  });
  const scale = el(
    'div',
    { className: 'hours' },
    ...hours.map((at) => {
      const label = el('span', {}, timeOfDay(at));
      label.style.left = `${((at - range.from) / (range.to - range.from)) * 100}%`;
      return label;
    }),
  );
  rows.push(el('div', { className: 'lane-row' }, el('span'), scale, el('span')));
  const more = names.length - ROWS;
  const rest = more > 0 ? [el('p', {}, say('and {0} more', more))] : [];
  return section('Today', chartCard(legend(), ...rows, ...rest));
}

// -- The last days --------------------------------------------------------------

/** Round steps for an axis of time, in seconds. */
const STEPS = [300, 600, 900, 1800, 3600, 7200, 10_800, 14_400, 21_600, 43_200, 86_400];

function ticksFor(top: number): { at: number; label: string }[] {
  const step = STEPS.find((one) => top / one <= 4) ?? 172_800;
  const label = (at: number): string => {
    if (at === 0) return '0';
    return at % 3600 === 0 ? say('{0}h', at / 3600) : roughTime(now.language, at);
  };
  const count = Math.max(1, Math.ceil(top / step));
  return Array.from({ length: count + 1 }, (_, i) => ({ at: i * step, label: label(i * step) }));
}

function periodSection(width: number): HTMLElement {
  const days = now.days.slice(-period);
  const sums = days.map(({ projects }) => projects.reduce(add, NOTHING));
  const total = sums.reduce(add, NOTHING);
  const every = Math.ceil(period / 8);
  const columns = days.map(({ start }, i) => {
    const sum = sums[i] ?? NOTHING;
    const short = period === 7 ? date(start, { weekday: 'short' }) : date(start, { day: 'numeric', month: 'numeric' });
    return {
      label: (days.length - 1 - i) % every === 0 ? short : '',
      title: date(start, { weekday: 'long', day: 'numeric', month: 'long' }),
      parts: [
        { kind: 'worked', value: sum.worked },
        { kind: 'waited', value: sum.waited },
      ],
      readings: times(sum),
    };
  });
  const top = Math.max(300, ...sums.map(({ worked, waited }) => worked + waited));

  const projects = collect(
    days.flatMap((day) => day.projects),
    ({ project }) => project,
    (a, b) => ({ project: a.project, ...add(a, b) }),
    ({ worked }) => worked,
  );
  const tools = collect(
    days.flatMap((day) => day.tools),
    ({ tool }) => tool,
    (a, b): ToolTime => ({ tool: a.tool, uses: a.uses + b.uses, time: a.time + b.time }),
    (tool) => tool.time,
  );
  const toolBars = tools.map(({ tool, uses, time: used }): Bar => {
    const average = used / uses;
    return {
      name: tool,
      value: used,
      text: time(used),
      readings: [
        { kind: 'worked', value: time(used), name: say('in total') },
        { value: String(uses), name: say('uses') },
        { value: average < 10 ? say('{0}s', average.toFixed(1)) : time(average), name: say('on average') },
      ],
    };
  });
  const projectBars = projects.map((sum): Bar => ({
    name: sum.project,
    color: colorOf(sum.project),
    value: sum.worked,
    text: time(sum.worked),
    readings: times(sum),
  }));
  const list = (title: Text, bars: Bar[], none: Text): HTMLElement => {
    const more = bars.length - ROWS;
    const rest = more > 0 ? [el('p', {}, say('and {0} more', more))] : [];
    const body = bars.length > 0 ? barList(bars.slice(0, ROWS), 'worked') : el('p', {}, say(none));
    return chartCard(el('h3', {}, say(title)), body, ...rest);
  };

  const picker = select(
    PERIODS.map((count) => [count, say('Last {0} Days', count)] as const),
    period,
    (next) => {
      period = next;
      render();
    },
  );
  picker.id = 'period';
  picker.ariaLabel = say('Period');
  const tile = (title: Text, value: string): HTMLElement =>
    el('div', { className: 'tile' }, el('span', {}, say(title)), el('strong', {}, value));
  return el(
    'section',
    {},
    el(
      'div',
      { className: 'toolbar' },
      el('h2', {}, say('The Last Days')),
      picker,
      el('button', { type: 'button', id: 'export', onclick: () => api.exportCsv() }, say('Export as CSV...')),
    ),
    el(
      'div',
      { className: 'tiles' },
      tile('Agents worked', time(total.worked)),
      tile('Waited for you', time(total.waited)),
      tile('Turns done', String(total.done)),
    ),
    chartCard(
      el('h3', {}, say('Time per day')),
      legend(),
      columnChart(columns, { width: width - 30, height: 190 }, ticksFor(top)),
    ),
    el(
      'div',
      { className: 'columns' },
      list('Projects', projectBars, 'Nothing noted down yet.'),
      list('Time in tools', toolBars, 'Claude Code reports these times.'),
    ),
    tables(days, sums, projects, tools),
  );
}

/** The same numbers to read, for whoever cannot use the charts. */
function tables(
  days: JournalPayload['days'],
  sums: readonly DayTimes[],
  projects: JournalPayload['days'][number]['projects'],
  tools: readonly ToolTime[],
): HTMLElement {
  const table = (head: Text[], rows: (string | number)[][]): HTMLElement =>
    el(
      'table',
      {},
      el('thead', {}, el('tr', {}, ...head.map((title) => el('th', {}, say(title))))),
      el('tbody', {}, ...rows.map((row) => el('tr', {}, ...row.map((value) => el('td', {}, String(value)))))),
    );
  const some = (seconds: number): string => (seconds > 0 ? time(seconds) : '-');
  const cells = (sum: DayTimes): (string | number)[] => [some(sum.worked), some(sum.waited), sum.done || '-'];
  const byDay = days.flatMap(({ start, projects: any }, i) =>
    any.length === 0 ? [] : [[date(start, { day: 'numeric', month: 'long' }), ...cells(sums[i] ?? NOTHING)]],
  );
  const box = el(
    'details',
    { id: 'tables' },
    el('summary', {}, say('Show as Tables')),
    chartCard(
      table(['Day', 'Agents worked', 'Waited for you', 'Turns done'], byDay.reverse()),
      table(
        ['Project', 'Agents worked', 'Waited for you', 'Turns done'],
        projects.map((sum) => [sum.project, ...cells(sum)]),
      ),
      table(['Tool', 'Time', 'Uses'], tools.map(({ tool, uses, time: used }) => [tool, time(used), uses])),
    ),
  );
  return box;
}

// -- Answers, summary and card --------------------------------------------------

function answersSection(): HTMLElement {
  const [week, before] = now.answers;
  const tile = (title: Text, { median, count }: typeof week, note: string): HTMLElement =>
    el(
      'div',
      { className: 'tile' },
      el('span', {}, say(title)),
      el('strong', {}, median === null ? '-' : exactTime(now.language, median)),
      el('small', {}, note || say('{0} questions', count)),
    );
  let change = '';
  if (week.median !== null && before.median !== null) {
    const faster = before.median - week.median;
    if (Math.abs(faster) < 1) change = say('as fast as before');
    else change = say(faster > 0 ? '{0} faster than before' : '{0} slower than before', exactTime(now.language, Math.abs(faster)));
    change = `${say('{0} questions', week.count)}, ${change}`;
  }
  return section(
    'How Fast You Answer',
    el('p', {}, say('Half of your answers came within this time.')),
    el(
      'div',
      { className: 'tiles two' },
      tile('Last 7 days', week, change),
      tile('The 7 days before', before, ''),
    ),
  );
}

/** Says for a moment that something was copied. */
function copy(what: string, action: () => void): void {
  action();
  copied = what;
  render();
  window.setTimeout(() => {
    copied = '';
    render();
  }, 2000);
}

function noteSection(): HTMLElement {
  const { note } = now;
  if (note === null) {
    return section('Last Working Day', el('div', { className: 'card empty' }, say('Nothing noted down yet.')));
  }
  return section(
    'Last Working Day',
    el(
      'div',
      { className: 'card' },
      el('pre', { className: 'note' }, note),
      el(
        'div',
        { className: 'actions' },
        el(
          'button',
          { type: 'button', id: 'copy-note', onclick: () => copy('note', () => api.copyNote()) },
          say('Copy'),
        ),
        el('output', {}, copied === 'note' ? say('Copied') : ''),
      ),
    ),
  );
}

function cardSection(): HTMLElement {
  const canvas = el('canvas', { id: 'card', width: WEEK_CARD.width, height: WEEK_CARD.height });
  drawWeekCard(canvas, now, namesOnCard);
  const png = async (): Promise<Uint8Array> => {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array();
  };
  const names = checkbox(namesOnCard, (on) => {
    namesOnCard = on;
    render();
  });
  names.id = 'names-on-card';
  return section(
    'Your Week as a Picture',
    el(
      'div',
      { className: 'card' },
      canvas,
      el(
        'div',
        { className: 'actions' },
        names,
        el('label', { htmlFor: names.id }, say('Show the names of projects')),
        el('output', {}, copied === 'card' ? say('Copied') : ''),
        el(
          'button',
          {
            type: 'button',
            id: 'copy-card',
            onclick: () => void png().then((data) => copy('card', () => api.copyCard(data))),
          },
          say('Copy'),
        ),
        el(
          'button',
          { type: 'button', id: 'save-card', onclick: () => void png().then((data) => api.saveCard(data)) },
          say('Save...'),
        ),
      ),
    ),
  );
}

// -- Page -----------------------------------------------------------------------

function render(): void {
  document.documentElement.lang = now.language;
  document.title = say('Journal');
  const focused = document.activeElement?.id;
  const open = document.querySelector<HTMLDetailsElement>('#tables')?.open ?? false;
  const width = page.clientWidth - 40;
  hideTooltip();
  const off = el('div', { className: 'card empty', id: 'off' }, say('The journal is off. Turn it on in the settings.'));
  page.replaceChildren(
    ...(now.enabled ? [] : [off]),
    todaySection(width),
    periodSection(width),
    answersSection(),
    noteSection(),
    cardSection(),
  );
  const tablesNow = document.querySelector<HTMLDetailsElement>('#tables');
  if (tablesNow) tablesNow.open = open;
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

void api.load().then((payload) => {
  now = payload;
  render();
  let width = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth !== width) render();
    width = window.innerWidth;
  });
  api.onUpdate((next) => {
    now = next;
    // Whoever reads a tooltip gets the news a little later.
    if (!reading()) render();
  });
});
