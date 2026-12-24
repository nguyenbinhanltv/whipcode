/** The few marks the journal needs. They know nothing about journals. */
import { el } from './settings-kit';

const SVG = 'http://www.w3.org/2000/svg';

export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  set: Record<string, string | number> = {},
  ...children: (Node | string)[]
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(set)) element.setAttribute(name, String(value));
  element.append(...children);
  return element;
}

// -- Tooltip --------------------------------------------------------------------

/** A line of a tooltip: the value first, then what it is, with the class of its colour. */
export interface Reading {
  value: string;
  name: string;
  kind?: string;
}

const tooltip = (): HTMLElement => document.getElementById('tooltip') as HTMLElement;

export const reading = (): boolean => !tooltip().hidden;

export function hideTooltip(): void {
  tooltip().hidden = true;
}

/** Shows a tooltip above a point, inside the window. */
export function showTooltip(title: string, readings: readonly Reading[], x: number, y: number): void {
  const box = tooltip();
  box.replaceChildren(
    el('b', {}, title),
    ...readings.map(({ value, name, kind }) =>
      el('div', {}, el('i', { className: `key ${kind ?? 'none'}` }), el('strong', {}, value), ` ${name}`),
    ),
  );
  box.hidden = false;
  const { width, height } = box.getBoundingClientRect();
  const left = Math.min(Math.max(8, x - width / 2), document.documentElement.clientWidth - width - 8);
  box.style.left = `${left}px`;
  box.style.top = `${y - height - 10 < 8 ? y + 18 : y - height - 10}px`;
}

/** Shows the tooltip of a mark while the pointer or the focus is on it. */
export function explain(mark: HTMLElement | SVGElement, title: string, readings: readonly Reading[]): void {
  const show = (): void => {
    const { left, top, width } = mark.getBoundingClientRect();
    showTooltip(title, readings, left + width / 2, top);
  };
  mark.setAttribute('tabindex', '0');
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', [title, ...readings.map(({ value, name }) => `${name}: ${value}`)].join(', '));
  mark.addEventListener('pointerenter', show);
  mark.addEventListener('focus', show);
  mark.addEventListener('pointerleave', hideTooltip);
  mark.addEventListener('blur', hideTooltip);
}

// -- Columns --------------------------------------------------------------------

export interface Column {
  /** Below the axis, or nothing where there is no room for one. */
  label: string;
  title: string;
  /** From the bottom to the top. */
  parts: { kind: string; value: number }[];
  readings: Reading[];
}

const MARGIN = { left: 44, right: 4, top: 8, bottom: 22 };
const GAP = 2;
/** Half the width of a label like `12/24`. */
const LABEL_ROOM = 17;

/** A bar that stands on the axis, with round corners at its end. */
const column = (x: number, y: number, width: number, height: number): string => {
  const r = Math.min(4, height, width / 2);
  return `M${x} ${y + height}V${y + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y + height}Z`;
};

export function columnChart(
  columns: readonly Column[],
  size: { width: number; height: number },
  ticks: readonly { at: number; label: string }[],
): SVGSVGElement {
  const { width, height } = size;
  const top = ticks.at(-1)?.at ?? 1;
  const floor = height - MARGIN.bottom;
  const yOf = (value: number): number => floor - (value / top) * (floor - MARGIN.top);
  const band = (width - MARGIN.left - MARGIN.right) / columns.length;
  const thick = Math.min(24, band * 0.62);
  const chart = svg('svg', { width, height, class: 'chart' });
  for (const { at, label } of ticks) {
    const y = Math.round(yOf(at)) + 0.5;
    chart.append(
      svg('line', { x1: MARGIN.left, x2: width - MARGIN.right, y1: y, y2: y, class: at === 0 ? 'axis' : 'grid' }),
      svg('text', { x: MARGIN.left - 8, y: y + 4, 'text-anchor': 'end' }, label),
    );
  }
  columns.forEach(({ label, title, parts, readings }, i) => {
    const x = MARGIN.left + band * i;
    const group = svg('g', { class: 'column' });
    group.append(svg('rect', { x, y: MARGIN.top, width: band, height: floor - MARGIN.top, class: 'hit' }));
    let below = 0;
    const seen = parts.filter(({ value }) => value > 0);
    seen.forEach(({ kind, value }, part) => {
      const bottom = yOf(below) - (part > 0 ? GAP : 0);
      below += value;
      const end = Math.min(yOf(below), bottom - 1);
      const left = x + (band - thick) / 2;
      const d =
        part === seen.length - 1
          ? column(left, end, thick, bottom - end)
          : `M${left} ${bottom}V${end}h${thick}V${bottom}Z`;
      group.append(svg('path', { d, class: `mark ${kind}` }));
    });
    if (label) {
      // The last one may be wider than its column.
      const edge = x + band / 2 > width - LABEL_ROOM;
      const place = edge ? { x: width, 'text-anchor': 'end' } : { x: x + band / 2, 'text-anchor': 'middle' };
      group.append(svg('text', { ...place, y: height - 6 }, label));
    }
    explain(group, title, readings);
    chart.append(group);
  });
  return chart;
}

// -- Bars -----------------------------------------------------------------------

export interface Bar {
  name: string;
  /** A colour beside the name. */
  color?: string | null;
  value: number;
  text: string;
  readings: Reading[];
}

export function barList(bars: readonly Bar[], kind: string): HTMLElement {
  const top = Math.max(1, ...bars.map(({ value }) => value));
  return el(
    'div',
    { className: 'bars' },
    ...bars.map(({ name, color, value, text, readings }) => {
      const dot = el('i', { className: 'dot' });
      if (color) dot.style.background = color;
      const mark = el('i', { className: `mark ${kind}` });
      mark.style.width = `${(value / top) * 100}%`;
      const row = el(
        'div',
        { className: 'bar' },
        el('span', { className: 'name', title: name }, ...(color ? [dot] : []), name),
        el('span', { className: 'track' }, mark),
        el('span', { className: 'value' }, text),
      );
      explain(row, name, readings);
      return row;
    }),
  );
}

// -- Lanes ----------------------------------------------------------------------

export interface Stretch {
  kind: string;
  from: number;
  to: number;
  readings: Reading[];
  title: string;
}

/** How far from a stretch the pointer may be, in pixels. Most stretches are hard to hit. */
const REACH = 12;

/** A line of time with coloured stretches. */
export function lane(
  stretches: readonly Stretch[],
  range: { from: number; to: number },
  width: number,
  hours: readonly number[],
): SVGSVGElement {
  const height = 22;
  const xOf = (time: number): number => ((time - range.from) / (range.to - range.from)) * width;
  const line = svg('svg', { width, height, class: 'lane' });
  for (const hour of hours) {
    const x = Math.round(xOf(hour)) + 0.5;
    line.append(svg('line', { x1: x, x2: x, y1: 0, y2: height, class: 'grid' }));
  }
  for (const { kind, from, to } of stretches) {
    // Neighbours keep a gap between them.
    const x = xOf(from) + GAP / 2;
    const wide = Math.max(2, xOf(to) - xOf(from) - GAP);
    line.append(svg('rect', { x, y: 4, width: wide, height: height - 8, rx: Math.min(3, wide / 2), class: `mark ${kind}` }));
  }
  line.addEventListener('pointermove', ({ clientX }) => {
    const { left, top } = line.getBoundingClientRect();
    const x = clientX - left;
    const away = ({ from, to }: Stretch): number => Math.max(xOf(from) - x, x - xOf(to), 0);
    // What was drawn last is on top.
    const nearest = stretches.toReversed().sort((a, b) => away(a) - away(b))[0];
    if (!nearest || away(nearest) > REACH) return hideTooltip();
    showTooltip(nearest.title, nearest.readings, left + Math.min(Math.max(x, xOf(nearest.from)), xOf(nearest.to)), top);
  });
  line.addEventListener('pointerleave', hideTooltip);
  return line;
}
