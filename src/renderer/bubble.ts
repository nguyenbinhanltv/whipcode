import type { Agent } from '../shared/types';
import { drawSmallText, drawText, smallTextWidth, textWidth } from './font';
import { BOT_COLORS } from './sprites';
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
  agent: Agent;
}

/** A speech bubble with its tail at `tail`, no further right than `right`. Returns its outline. */
export function drawBubble(
  ctx: Ctx,
  { text, project, agent }: Bubble,
  tail: number,
  right: number,
  time: number,
): Rect {
  const width = textWidth(text) + 8;
  const x = Math.min(right - width, Math.round(tail + 2 - width / 2));
  const y = 23 + (Math.floor(time * 2) % 2);
  box(ctx, x, y - 1, width, 14, INK);
  box(ctx, x - 1, y, width + 2, 12, INK);
  box(ctx, tail - 1, y + 13, 6, 1, INK);
  box(ctx, tail, y + 14, 4, 1, INK);
  box(ctx, tail + 1, y + 15, 2, 1, INK);
  box(ctx, x, y, width, 12, '#ffffff');
  box(ctx, tail, y + 12, 4, 2, '#ffffff');
  box(ctx, tail + 1, y + 14, 2, 1, '#ffffff');

  // The dots tick over while the bubble keeps its width.
  const [, stem = text, dots = '', rest = ''] = /^(.*?)(\.+)( [\d:]+)?$/.exec(text) ?? [];
  const shown = dots ? 1 + (Math.floor(time * 3) % dots.length) : 0;
  const line = (stem + '.'.repeat(shown)).padEnd(stem.length + dots.length) + rest;
  drawText(ctx, line, x + 4, y + 2, INK);

  const name = project?.toUpperCase() ?? '';
  const tab = smallTextWidth(name) + 6;
  if (tab > 6) {
    box(ctx, x + 2, y - 9, tab + 2, 9, INK);
    box(ctx, x + 3, y - 8, tab, 8, BOT_COLORS[agent].body);
    drawSmallText(ctx, name, x + 6, y - 7, '#ffffff');
  }
  return { x, y: y - 9, width, height: 24 };
}
