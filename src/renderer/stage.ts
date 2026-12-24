/** Where everything stands, shared by all the files that draw. Units are art pixels. */

export interface Point {
  x: number;
  y: number;
}

export const INK = '#1d1a26';
export const GROUND = 96;

// The dev is placed from the left edge of the screen. Everything on the bot's side is placed as
// if the scene had its minimum width, then shifted to the right edge by the scene's gap.
export const DEV_POS: Point = { x: 4, y: GROUND - 57 };
export const BOT_X = 124;
export const DESK_TOP = 79;
export const BOT_POS: Point = { x: BOT_X - 28, y: DESK_TOP - 40 };
/** Where a weapon hits the bot. */
export const STRIKE: Point = { x: 101, y: 62 };

export type Ctx = CanvasRenderingContext2D;

export function box(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/** What is drawn so far, with the lights out. Everything around it stays clear. */
export function darken(ctx: Ctx, width: number, height: number): void {
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  box(ctx, 0, 0, width, height, 'rgba(10, 10, 32, 0.68)');
  ctx.restore();
}

export function drawShadow(ctx: Ctx, x: number, width: number): void {
  const inset = Math.round(width / 9);
  ctx.fillStyle = 'rgba(20, 16, 30, 0.28)';
  ctx.fillRect(x, GROUND, width, 2);
  ctx.fillRect(x + inset, GROUND + 2, width - inset * 2, 1);
}
