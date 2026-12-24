/**
 * Sprite sheets. Both characters are drawn in code onto a sheet that has exactly the
 * layout an external PNG must have, so the engine plays either one the same way. The art itself is in
 * `dev-art.ts` and `bot-art.ts`.
 */

export interface Animation {
  row: number;
  frames: number;
  fps: number;
}

export interface SheetLayout<A extends string> {
  cellWidth: number;
  cellHeight: number;
  columns: number;
  animations: Record<A, Animation>;
}

export type DevAnimation = 'idle' | 'windup' | 'crack' | 'recover';
export type BotAnimation = 'idle' | 'nap' | 'type' | 'panic' | 'cheer' | 'dizzy';

export const DEV_LAYOUT: SheetLayout<DevAnimation> = {
  cellWidth: 64,
  cellHeight: 60,
  columns: 4,
  animations: {
    idle: { row: 0, frames: 4, fps: 3 },
    windup: { row: 1, frames: 2, fps: 14 },
    crack: { row: 2, frames: 2, fps: 14 },
    recover: { row: 3, frames: 2, fps: 6 },
  },
};

export const BOT_LAYOUT: SheetLayout<BotAnimation> = {
  cellWidth: 56,
  cellHeight: 52,
  columns: 4,
  animations: {
    idle: { row: 0, frames: 4, fps: 2.5 },
    nap: { row: 1, frames: 2, fps: 1.2 },
    type: { row: 2, frames: 4, fps: 14 },
    panic: { row: 3, frames: 2, fps: 14 },
    cheer: { row: 4, frames: 2, fps: 6 },
    dizzy: { row: 5, frames: 2, fps: 4 },
  },
};

/** Where the whip leaves the dev's hand, in cell pixels, for each animation. */
export const WHIP_ANCHORS: Record<DevAnimation, { x: number; y: number }> = {
  idle: { x: 42, y: 47 },
  windup: { x: 45, y: 4 },
  crack: { x: 61, y: 33 },
  recover: { x: 57, y: 43 },
};

export class SpriteSheet<A extends string> {
  private readonly tint: CanvasRenderingContext2D;

  constructor(
    private readonly image: CanvasImageSource,
    readonly layout: SheetLayout<A>,
  ) {
    this.tint = createContext(layout.cellWidth, layout.cellHeight);
  }

  /** Draws the frame that `time` seconds into `name` lands on; `flash` paints it solid. */
  draw(
    ctx: CanvasRenderingContext2D,
    name: A,
    time: number,
    x: number,
    y: number,
    flash?: string,
  ): void {
    const { cellWidth: w, cellHeight: h, animations } = this.layout;
    const { row, frames, fps } = animations[name];
    const frame = Math.floor(Math.max(0, time) * fps) % frames;
    if (!flash) {
      ctx.drawImage(this.image, frame * w, row * h, w, h, x, y, w, h);
      return;
    }
    const { tint } = this;
    tint.globalCompositeOperation = 'copy';
    tint.drawImage(this.image, frame * w, row * h, w, h, 0, 0, w, h);
    tint.globalCompositeOperation = 'source-in';
    tint.fillStyle = flash;
    tint.fillRect(0, 0, w, h);
    ctx.drawImage(tint.canvas, x, y);
  }
}

/** Uses the external PNG when it loads and has the right size, else the built-in art. */
export async function loadSheet<A extends string>(
  source: string | null,
  layout: SheetLayout<A>,
  drawFallback: () => HTMLCanvasElement,
): Promise<SpriteSheet<A>> {
  if (source) {
    const image = new Image();
    image.src = source;
    const width = layout.cellWidth * layout.columns;
    const height = layout.cellHeight * Object.keys(layout.animations).length;
    try {
      await image.decode();
      if (image.naturalWidth === width && image.naturalHeight === height) {
        return new SpriteSheet(image, layout);
      }
      console.warn(
        `[sprites] sheet is ${image.naturalWidth}x${image.naturalHeight}, ` +
          `expected ${width}x${height}; using built-in art`,
      );
    } catch {
      console.warn('[sprites] sheet could not be decoded; using built-in art');
    }
  }
  return new SpriteSheet(drawFallback(), layout);
}

// -- For art drawn in code ------------------------------------------------------

export const OUTLINE = '#1d1a26';

function createContext(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas is not available');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

export type Rect = (x: number, y: number, w: number, h: number, color: string) => void;

export function renderSheet<A extends string>(
  layout: SheetLayout<A>,
  drawFrame: (rect: Rect, name: A, frame: number) => void,
): HTMLCanvasElement {
  const { cellWidth, cellHeight, columns } = layout;
  const entries = Object.entries(layout.animations) as [A, Animation][];
  const sheet = createContext(cellWidth * columns, cellHeight * entries.length);
  for (const [name, { row, frames }] of entries) {
    for (let frame = 0; frame < frames; frame++) {
      const cell = createContext(cellWidth, cellHeight);
      drawFrame(
        (x, y, w, h, color) => {
          cell.fillStyle = color;
          cell.fillRect(x, y, w, h);
        },
        name,
        frame,
      );
      addOutline(cell);
      sheet.drawImage(cell.canvas, frame * cellWidth, row * cellHeight);
    }
  }
  return sheet.canvas;
}

/** Rings the drawn shape with a dark pixel so it reads on light and dark wallpapers. */
function addOutline(ctx: CanvasRenderingContext2D): void {
  const { width, height } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const solid = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && (data[(y * width + x) * 4 + 3] ?? 0) > 0;
  ctx.fillStyle = OUTLINE;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (solid(x, y)) continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
}

/** Plots an ASCII bitmap: every character found in `palette` becomes one pixel. */
export function plot(
  rect: Rect,
  x: number,
  y: number,
  rows: readonly string[],
  palette: Record<string, string>,
): void {
  rows.forEach((row, dy) => {
    [...row].forEach((key, dx) => {
      const color = palette[key];
      if (color) rect(x + dx, y + dy, 1, 1, color);
    });
  });
}
