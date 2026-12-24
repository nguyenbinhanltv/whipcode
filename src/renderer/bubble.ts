import type { Worker } from '../shared/types';
import { drawShape, drawSmallText, drawText, smallTextWidth, textRise, textWidth } from './font';
import { BOT_COLORS } from './bot-art';
import { INK, box, type Ctx } from './stage';
import { STATE_SIGNS, type StateSign } from './state-signs';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bubble {
  text: string;
  /** In front of the text, if you want one. */
  sign: StateSign | null;
  /** On a tab sticking out of the bubble. */
  project: string | null;
  /** The worktree, on a tab of its own. */
  branch: string | null;
  /** The computer, on a tab in front of the project. */
  machine: string | null;
  agent: Worker;
  /** Of the project's tab, instead of the agent's colour. */
  color: string | null;
  /** How full the context is in percent, on a second tab. */
  context: number | null;
  /** How wide all tabs may get together. The names of the computer and the worktree are cut to fit. */
  tabRoom: number;
}

/** The room for a sign in front of the text. */
const SIGN_WIDTH = 10;

/** A name with fewer letters than this says nothing, so its tab is wider than it should be. */
const MIN_LETTERS = 5;

/** From the first colour to the last, the context gets full. */
const levelColor = (percent: number): string =>
  percent >= 80 ? '#e02b3c' : percent >= 60 ? '#c07a1a' : '#5a6078';

/** A speech bubble whose tail ends above row 0, no further right than `right`. Returns its outline. */
export function drawBubble(
  ctx: Ctx,
  { text, sign, project, branch, machine, agent, color, context, tabRoom }: Bubble,
  tail: number,
  right: number,
  time: number,
): Rect {
  const width = textWidth(text) + 8 + (sign ? SIGN_WIDTH : 0);
  const x = Math.min(right - width, Math.round(tail + 2 - width / 2));
  const y = -16 + (Math.floor(time * 2) % 2);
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
  // In a mirrored picture, the first thing to read is at the other end.
  const mirrored = ctx.getTransform().a < 0;
  if (sign) {
    const { rows, color: shade } = STATE_SIGNS[sign];
    drawShape(ctx, rows, mirrored ? x + width - 11 : x + 4, y + 2, shade);
  }
  drawText(ctx, line, sign && !mirrored ? x + 4 + SIGN_WIDTH : x + 4, y + 2, INK);

  const tab = (title: string, shade: string) => ({
    title,
    shade,
    width: smallTextWidth(title) + 6,
  });
  const names = project ? [tab(project.toUpperCase(), color ?? BOT_COLORS[agent].body)] : [];
  const levels = context === null ? [] : [tab(`${context}%`, levelColor(context))];
  /** As much of a name as there is room for next to the other tabs. */
  const cut = (name: string, shade: string) => {
    const free = tabRoom - [...names, ...levels].reduce((sum, { width }) => sum + width + 1, 0);
    let title = name.toUpperCase();
    while (title.length > MIN_LETTERS && smallTextWidth(title) + 7 > free) title = title.slice(0, -1);
    return tab(title, shade);
  };
  if (machine) names.unshift(cut(machine, '#2f3547'));
  if (branch) names.push(cut(branch, '#5a6078'));
  const tabs = mirrored ? [...levels, ...names.reverse()] : [...names, ...levels];
  const top = y - 9 - rise;
  const room = tabs.reduce((sum, { width: wide }) => sum + wide + 1, 1);
  let left = Math.min(mirrored ? Math.max(x + 2, x + width - 2 - room) : x + 2, right - room);
  for (const { title, shade, width: wide } of tabs) {
    box(ctx, left, top, wide + 2, 9, INK);
    box(ctx, left + 1, top + 1, wide, 8, shade);
    drawSmallText(ctx, title, left + 4, top + 2, '#ffffff');
    left += wide + 1;
  }
  return { x, y: y - 9, width, height: 24 };
}
