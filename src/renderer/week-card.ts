import { exactTime, roughTime, say as translate, type Text } from '../shared/strings';
import type { JournalPayload } from '../shared/types';
import { drawBotSheet } from './bot-art';
import { drawDevSheet } from './dev-art';
import { drawText, textWidth } from './font';
import { BOT_LAYOUT, DEV_LAYOUT, SpriteSheet } from './sprites';
import { box, drawShadow, type Ctx } from './stage';

const SCALE = 3;
const WIDTH = 400;
const HEIGHT = 225;
/** The size a shared picture is usually shown in. */
export const WEEK_CARD = { width: WIDTH * SCALE, height: HEIGHT * SCALE };

const BACK = '#1d1a26';
const FLOOR = '#2a2636';
const LINE = '#4a4458';
const TEXT = '#fff8f0';
const QUIET = '#aaa4b8';
const ACCENT = '#f59a6c';
const GROUND = 205;
const CHART = { left: 262, width: 122, top: 36, bottom: 96 };

/** Writes in the pixel font, `zoom` times as large. */
function write(ctx: Ctx, text: string, x: number, y: number, color: string, zoom = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(zoom, zoom);
  drawText(ctx, text, 0, 0, color);
  ctx.restore();
}

/** Cuts what does not fit. */
function fit(text: string, width: number): string {
  let short = text;
  while (short !== '' && textWidth(short === text ? text : `${short}...`) > width) short = short.slice(0, -1);
  return short === text ? text : `${short.trimEnd()}...`;
}

/** The last seven days as a pixel picture to share. Without project names unless you want them. */
export function drawWeekCard(canvas: HTMLCanvasElement, now: JournalPayload, names: boolean): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const say = (text: Text, ...values: (string | number)[]): string => translate(now.language, text, ...values);
  const days = now.days.slice(-7);
  const worked = days.map(({ projects }) => projects.reduce((sum, one) => sum + one.worked, 0));
  const total = worked.reduce((sum, one) => sum + one, 0);
  const done = days.flatMap(({ projects }) => projects).reduce((sum, one) => sum + one.done, 0);
  const sumBy = (lines: readonly (readonly [string, number])[]): string[] => {
    const sums = new Map<string, number>();
    for (const [name, value] of lines) sums.set(name, (sums.get(name) ?? 0) + value);
    return [...sums].sort(([, a], [, b]) => b - a).map(([name]) => name);
  };
  const [tool] = sumBy(days.flatMap(({ tools }) => tools.map((one) => [one.tool, one.uses] as const)));
  const projects = sumBy(days.flatMap((day) => day.projects.map((one) => [one.project, one.worked] as const)));

  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  box(ctx, 0, 0, WIDTH, HEIGHT, BACK);
  box(ctx, 0, GROUND - 8, WIDTH, HEIGHT - GROUND + 8, FLOOR);
  box(ctx, 0, GROUND - 8, WIDTH, 1, LINE);

  write(ctx, say('My week with agents'), 16, 14, ACCENT);
  const day = (at: number | undefined): string =>
    new Date(at ?? 0).toLocaleDateString(now.language, { day: 'numeric', month: 'numeric' });
  const range = `${day(days[0]?.start)} - ${day(days.at(-1)?.start)}`;
  write(ctx, range, WIDTH - 16 - textWidth(range), 14, QUIET);

  const hero = roughTime(now.language, total);
  const zoom = textWidth(hero) * 4 <= 236 ? 4 : textWidth(hero) * 3 <= 236 ? 3 : 2;
  write(ctx, hero, 16, 34 + (4 - zoom) * 4, TEXT, zoom);
  write(ctx, say('of agent work'), 16, 70, QUIET);

  const { median } = now.answers[0];
  const facts = [
    done === 1 ? say('1 turn done') : say('{0} turns done', done),
    ...(median === null ? [] : [say('I answer within {0}', exactTime(now.language, median))]),
    ...(tool ? [say('Favourite tool: {0}', tool)] : []),
    ...(names && projects.length > 0 ? [projects.slice(0, 3).join(', ')] : []),
  ];
  facts.forEach((fact, i) => {
    box(ctx, 16, 90 + i * 13, 3, 3, ACCENT);
    write(ctx, fit(fact, 224), 24, 88 + i * 13, TEXT);
  });

  // The seven days, each as a column.
  const top = Math.max(1, ...worked);
  const band = CHART.width / 7;
  box(ctx, CHART.left, CHART.bottom, CHART.width, 1, LINE);
  days.forEach(({ start }, i) => {
    const height = Math.round(((worked[i] ?? 0) / top) * (CHART.bottom - CHART.top));
    const x = Math.round(CHART.left + band * i);
    if (height > 0) box(ctx, x + 3, CHART.bottom - height, 11, height, i === 6 ? ACCENT : '#b9572f');
    const letter = new Date(start).toLocaleDateString(now.language, { weekday: 'narrow' });
    write(ctx, letter, x + 9 - Math.round(textWidth(letter) / 2), CHART.bottom + 6, QUIET);
  });

  // The office, with every agent that has finished something.
  const dev = new SpriteSheet(
    drawDevSheet({ ...now.style, outfit: 'plain', handle: false, blankBand: false }),
    DEV_LAYOUT,
  );
  const feet = (cell: number): number => GROUND + 6 - cell;
  drawShadow(ctx, 26, 34);
  dev.draw(ctx, 'idle', 0, 16, feet(DEV_LAYOUT.cellHeight) + 1);
  now.agents.forEach((worker, i) => {
    const bot = new SpriteSheet(drawBotSheet(worker, 'plain'), BOT_LAYOUT);
    // From the right, so that a single bot stands across from the dev.
    const x = WIDTH - 16 - BOT_LAYOUT.cellWidth - (now.agents.length - 1 - i) * 60;
    bot.draw(ctx, i === 0 ? 'cheer' : 'idle', 0.1, x, feet(BOT_LAYOUT.cellHeight));
  });
  const credit = 'claude-whipper';
  write(ctx, credit, 84 - Math.round(textWidth(credit) / 2) + 20, GROUND + 7, QUIET);
}
