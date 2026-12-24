import type { Worker } from '../shared/types';
import { drawSmallText, drawText, smallTextWidth, textRise, textWidth } from './font';
import { BOT_COLORS } from './bot-art';
import { INK, box, type Ctx } from './stage';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bubble {
  text: string;
  /** On a tab sticking out of the bubble. */
  project: string | null;
  agent: Worker;
  /** How full the context is in percent, on a second tab. */
  context: number | null;
}

/** From the first colour to the last, the context gets full. */
const levelColor = (percent: number): string =>
  percent >= 80 ? '#e02b3c' : percent >= 60 ? '#c07a1a' : '#5a6078';

/** A speech bubble with its tail at `tail`, no further right than `right`. Returns its outline. */
export function drawBubble(
  ctx: Ctx,
  { text, project, agent, context }: Bubble,
  tail: number,
  right: number,
  time: number,
): Rect {
  const width = textWidth(text) + 8;
  const x = Math.min(right - width, Math.round(tail + 2 - width / 2));
  const y = 23 + (Math.floor(time * 2) % 2);
  // Accents on top of each other need more room.
  const rise = Math.max(0, textRise(text) - 1);
  box(ctx, x, y - 1 - rise, width, 14 + rise, INK);
  box(ctx, x - 1, y - rise, width + 2, 12 + rise, INK);
  box(ctx, tail - 1, y + 13, 6, 1, INK);
  box(ctx, tail, y + 14, 4, 1, INK);
  box(ctx, tail + 1, y + 15, 2, 1, INK);
  box(ctx, x, y - rise, width, 12 + rise, '#ffffff');
  box(ctx, tail, y + 12, 4, 2, '#ffffff');
  box(ctx, tail + 1, y + 14, 2, 1, '#ffffff');

  // The dots tick over while the bubble keeps its width.
  const [, stem = text, dots = '', rest = ''] = /^(.*?)(\.+)( [\d:]+)?$/.exec(text) ?? [];
  const shown = dots ? 1 + (Math.floor(time * 3) % dots.length) : 0;
  const line = (stem + '.'.repeat(shown)).padEnd(stem.length + dots.length) + rest;
  drawText(ctx, line, x + 4, y + 2, INK);

  const tabs = [
    ...(project ? [{ title: project.toUpperCase(), color: BOT_COLORS[agent].body }] : []),
    ...(context === null ? [] : [{ title: `${context}%`, color: levelColor(context) }]),
  ].map((tab) => ({ ...tab, width: smallTextWidth(tab.title) + 6 }));
  const top = y - 9 - rise;
  let left = Math.min(x + 2, right - tabs.reduce((sum, tab) => sum + tab.width + 2, 0));
  for (const tab of tabs) {
    box(ctx, left, top, tab.width + 2, 9, INK);
    box(ctx, left + 1, top + 1, tab.width, 8, tab.color);
    drawSmallText(ctx, tab.title, left + 4, top + 2, '#ffffff');
    left += tab.width + 1;
  }
  return { x, y: y - 9, width, height: 24 };
}
