import type { Worker } from '../shared/types';
import type { Outfit } from './seasons';

/**
 * Sprite sheets. Both characters are drawn in code onto a sheet that has exactly the
 * layout an external PNG must have, so the engine plays either one the same way.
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

// ---------------------------------------------------------------------------
// Built-in art
// ---------------------------------------------------------------------------

const OUTLINE = '#1d1a26';

function createContext(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas is not available');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

type Rect = (x: number, y: number, w: number, h: number, color: string) => void;

function renderSheet<A extends string>(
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
function plot(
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

const DEADLINE = [
  '##. ### .#. ##. #.. # #..# ###',
  '#.# #.. #.# #.# #.. # ##.# #..',
  '#.# ##. ### #.# #.. # #.## ##.',
  '#.# #.. #.# #.# #.. # #..# #..',
  '##. ### #.# ##. ### # #..# ###',
];

const DEV = {
  hair: '#4a3128',
  hairLight: '#6e4a38',
  band: '#e02b3c',
  bandLight: '#ff5a5f',
  bandDark: '#a81930',
  skin: '#f4c39a',
  skinShade: '#d99a72',
  hoodie: '#3d5a80',
  hoodieLight: '#5379a6',
  hoodieDark: '#2b4060',
  jeans: '#30364d',
  shoe: '#e8e8ee',
  shoeSole: '#9aa0b0',
  leather: '#7a4a24',
  leatherLight: '#a86c38',
  mouth: '#6b1f2a',
  white: '#ffffff',
};

/** Red silk with white trousers for Tet. */
const DEV_TET: typeof DEV = {
  ...DEV,
  hoodie: '#c8202f',
  hoodieLight: '#e2434a',
  hoodieDark: '#95121f',
  jeans: '#f4ead2',
  white: '#ffd166',
};

export interface DevLook {
  outfit: Outfit;
  /** Whether the hand holds the handle of the whip. */
  handle: boolean;
}

function drawDevFrame(look: DevLook, rect: Rect, name: DevAnimation, frame: number): void {
  const tet = look.outfit === 'tet';
  const cloth = tet ? DEV_TET : DEV;
  const breath = name === 'idle' && (frame === 1 || frame === 2) ? 1 : 0;
  const lean = { idle: 0, windup: -1, crack: 2, recover: 1 }[name];
  const flutter = frame % 2;

  // Legs and shoes stay planted while the rest of the body moves.
  rect(18, 45, 7, 9, cloth.jeans);
  rect(28, 45, 7, 9, cloth.jeans);
  rect(16, 53, 9, 3, DEV.shoe);
  rect(28, 53, 10, 3, DEV.shoe);
  rect(16, 56, 9, 1, DEV.shoeSole);
  rect(28, 56, 10, 1, DEV.shoeSole);

  const body: Rect = (x, y, w, h, c) => rect(x + lean, y + breath, w, h, c);

  // Mug arm (viewer's left). The mug survives every whip.
  body(12, 31, 6, 6, cloth.hoodieDark);
  body(10, 36, 5, 4, cloth.hoodieDark);
  body(7, 38, 4, 3, DEV.skin);
  body(4, 33, 6, 7, DEV.white);
  body(4, 38, 6, 2, '#d5d8e2');
  body(5, 33, 4, 1, '#5b3a22');
  body(6, 35, 2, 2, DEV.band);

  // Torso.
  body(17, 30, 19, 15, cloth.hoodie);
  body(17, 30, 3, 15, cloth.hoodieDark);
  body(17, 43, 19, 2, cloth.hoodieDark);
  body(33, 31, 3, 11, cloth.hoodieLight);
  body(21, 38, 12, 5, cloth.hoodieDark);
  body(22, 38, 10, 4, cloth.hoodie);
  body(23, 31, 1, 4, cloth.white);
  body(29, 31, 1, 3, cloth.white);
  if (tet) {
    // The long front panel of the ao dai, with gold flowers.
    body(19, 45, 15, 7, cloth.hoodie);
    body(19, 45, 2, 7, cloth.hoodieDark);
    for (const [x, y] of [[21, 36], [30, 35], [25, 41], [31, 45], [23, 48]] as const) {
      body(x, y, 2, 2, cloth.white);
    }
  }

  // Whip arm (viewer's right).
  if (name === 'idle') {
    body(36, 31, 5, 10, cloth.hoodieLight);
    body(37, 41, 4, 3, DEV.skin);
    if (look.handle) rect(38, 44 + breath, 3, 2, DEV.leatherLight);
    if (look.handle) rect(40, 46, 3, 2, DEV.leather);
  } else if (name === 'crack') {
    body(36, 31, 13, 5, cloth.hoodieLight);
    body(36, 35, 13, 1, cloth.hoodie);
    body(49, 31, 4, 5, DEV.skin);
    if (look.handle) body(53, 32, 6, 2, DEV.leather);
    if (look.handle) body(53, 32, 2, 2, DEV.leatherLight);
  } else if (name === 'recover') {
    body(36, 31, 7, 5, cloth.hoodieLight);
    body(41, 34, 6, 5, cloth.hoodieLight);
    body(47, 37, 4, 4, DEV.skin);
    if (look.handle) body(51, 39, 3, 2, DEV.leatherLight);
    if (look.handle) body(53, 41, 3, 2, DEV.leather);
  }

  // Head.
  const head: Rect = (x, y, w, h, c) => rect(x + lean, y + breath, w, h, c);
  head(10, 18, 33, 9, DEV.skin);
  head(11, 27, 31, 2, DEV.skin);
  head(13, 29, 27, 1, DEV.skinShade);
  head(8, 20, 2, 4, DEV.skinShade);
  head(43, 20, 2, 4, DEV.skin);
  // Messy hair, then the headband over it.
  head(14, 5, 25, 1, DEV.hair);
  head(12, 6, 29, 2, DEV.hair);
  head(10, 8, 33, 3, DEV.hair);
  for (const [x, y, h] of [
    [13, 3, 3],
    [17, 2, 4],
    [22, 3, 3],
    [26, 1, 5],
    [31, 3, 3],
    [35, 2, 4],
    [39, 4, 3],
  ] as const) {
    if (look.outfit === 'santa') break; // tucked under the hat
    head(x, y, 2, h, DEV.hair);
    head(x + 1, y + 2, 1, 3, DEV.hairLight);
  }
  head(10, 18, 2, 4, DEV.hair);
  head(41, 18, 2, 4, DEV.hair);

  head(9, 11, 35, 7, DEV.band);
  head(9, 10, 35, 1, DEV.bandLight);
  head(9, 17, 35, 1, DEV.bandDark);
  plot(head, 11, 12, DEADLINE, { '#': DEV.white });
  // Knot and tails flapping behind the head.
  head(7, 12, 2, 4, DEV.bandDark);
  head(4, 13 + flutter, 3, 2, DEV.band);
  head(2, 14 + flutter * 2, 3, 2, DEV.band);
  head(5, 16 - flutter, 2, 3, DEV.bandDark);
  head(3, 18 - flutter, 2, 3, DEV.bandDark);

  if (look.outfit === 'santa') {
    head(10, 7, 33, 3, DEV.white);
    head(13, 3, 27, 4, DEV.band);
    head(17, 1, 16, 2, DEV.band);
    head(10, 2, 7, 3, DEV.bandDark);
    head(6, 4, 5, 5, DEV.white);
  }

  // Face, looking toward Claude.
  const shout = name === 'crack';
  const blink = name === 'idle' && frame === 3;
  for (const x of [19, 31]) {
    if (blink) {
      head(x, 23, 5, 1, OUTLINE);
    } else {
      head(x, 21, 5, 4, DEV.white);
      head(x + 3, 21, 2, 4, OUTLINE);
    }
    head(x, 25, 5, 1, DEV.skinShade); // tired eyes
  }
  head(18, 19, 3, 1, DEV.hair);
  head(20, 20, 4, 1, DEV.hair);
  head(31, 20, 4, 1, DEV.hair);
  head(34, 19, 3, 1, DEV.hair);
  head(27, 23, 1, 2, DEV.skinShade);
  if (shout) {
    head(24, 26, 8, 3, DEV.mouth);
    head(25, 26, 6, 1, DEV.white);
  } else if (name === 'windup') {
    head(24, 27, 7, 1, DEV.white);
    head(24, 28, 7, 1, DEV.mouth);
  } else {
    head(26, 27, 5, 1, DEV.mouth);
  }

  // The raised arm goes in front of the head.
  if (name === 'windup') {
    body(36, 31, 9, 5, cloth.hoodieLight);
    body(46, 16, 5, 18, cloth.hoodieLight);
    body(44, 32, 6, 4, cloth.hoodieLight);
    body(46, 11, 5, 5, DEV.skin);
    if (look.handle) body(46, 8, 3, 3, DEV.leatherLight);
    if (look.handle) body(45, 5, 2, 3, DEV.leather);
  }
}

/** Body colours per agent. `body` also paints the name plate. */
export const BOT_COLORS: Record<Worker, { body: string; light: string; dark: string }> = {
  claude: { body: '#e07a4b', light: '#f59a6c', dark: '#b9572f' },
  codex: { body: '#2f9e86', light: '#57c4a9', dark: '#1e7261' },
  grok: { body: '#5a6072', light: '#7f869b', dark: '#3e4354' },
  antigravity: { body: '#4b7bec', light: '#7ca2ff', dark: '#2f56b5' },
  other: { body: '#8a5cc2', light: '#b48ae6', dark: '#653f96' },
};

const BOT = {
  white: '#fff8f0',
  shade: '#e9d8c8',
  eye: '#2b2130',
  blush: '#ffb3a0',
  mouth: '#8e2f2f',
  spark: '#ffd166',
};

function drawBotFrame(
  agent: Worker,
  outfit: Outfit,
  rect: Rect,
  name: BotAnimation,
  frame: number,
): void {
  const paint = BOT_COLORS[agent];
  const bob = {
    idle: frame === 1 || frame === 2 ? 1 : 0,
    nap: 2 + frame,
    type: frame % 2,
    panic: 0,
    cheer: frame,
    dizzy: 1,
  }[name];
  const sway = name === 'dizzy' ? frame * 2 - 1 : 0;
  const body: Rect = (x, y, w, h, c) => rect(x + sway, y + bob, w, h, c);
  const armsUp = name === 'panic' || name === 'cheer';

  // Little feet: only visible when the bot leaves the chair.
  if (armsUp) {
    rect(17, 39, 7, 4, paint.dark);
    rect(32, 39, 7, 4, paint.dark);
  }

  if (outfit === 'plain') {
    // Antenna with a four-point spark.
    body(27, 8, 2, 5, paint.dark);
    body(27, 2, 2, 6, BOT.spark);
    body(25, 4, 6, 2, BOT.spark);
    body(27, 4, 2, 2, BOT.white);
  }

  // Rounded body. Squashed rows are clipped at the desk line below.
  const bottom = 40 - bob;
  body(16, 12, 24, 1, paint.light);
  body(14, 13, 28, 1, paint.light);
  body(13, 14, 30, 2, paint.body);
  body(12, 16, 32, bottom - 16, paint.body);
  body(40, 16, 4, bottom - 16, paint.dark);
  body(41, 14, 2, 2, paint.dark);
  body(12, 36, 32, bottom - 36, paint.dark);
  if (outfit === 'santa') {
    body(14, 11, 28, 4, BOT.white);
    body(17, 7, 22, 4, DEV.band);
    body(21, 4, 15, 3, DEV.band);
    body(27, 2, 9, 2, DEV.band);
    body(35, 3, 5, 4, DEV.bandDark);
    body(38, 6, 5, 5, BOT.white);
  } else if (outfit === 'tet') {
    // Non la, the conical palm hat.
    for (let row = 0; row < 12; row++) {
      const half = 2 + Math.round(row * 1.75);
      body(28 - half, 3 + row, half * 2, 1, row % 3 === 2 ? '#cfae72' : '#ecd6a0');
    }
  }
  // Ear caps, which raised arms would cover.
  if (!armsUp) {
    body(9, 20, 3, 8, BOT.white);
    body(9, 26, 3, 2, BOT.shade);
    body(44, 20, 3, 8, BOT.shade);
  }

  // White face plate.
  body(17, 17, 22, 1, BOT.white);
  body(16, 18, 24, 12, BOT.white);
  body(17, 30, 22, 1, BOT.shade);
  // Chest light.
  body(26, 33, 4, 2, name === 'dizzy' ? '#ff4d4d' : BOT.spark);

  drawBotFace(body, name, frame);

  // Arms and white mitts.
  if (armsUp) {
    const wave = name === 'panic' ? (frame === 0 ? [0, 3] : [3, 0]) : [frame, frame];
    const [left = 0, right = 0] = wave;
    rect(7, 12 + left, 4, 18 - left, paint.body);
    rect(9, 27, 4, 5, paint.body);
    rect(45, 12 + right, 4, 18 - right, paint.dark);
    rect(43, 27, 4, 5, paint.dark);
    rect(5, 6 + left, 7, 6, BOT.white);
    rect(44, 6 + right, 7, 6, BOT.white);
    rect(5, 11 + left, 7, 1, BOT.shade);
    rect(44, 11 + right, 7, 1, BOT.shade);
  } else {
    // Typing: the hands take turns and wander over the keys.
    const typing = name === 'type';
    const leftUp = typing && frame % 2 === 0 ? 3 : 0;
    const rightUp = typing && frame % 2 === 1 ? 3 : 0;
    const drift = typing && frame >= 2 ? 3 : 0;
    rect(11 + drift, 34 - leftUp, 5, 7, paint.light);
    rect(40 - drift, 34 - rightUp, 5, 7, paint.body);
    rect(11 + drift, 40 - leftUp, 7, 5, BOT.white);
    rect(38 - drift, 40 - rightUp, 7, 5, BOT.white);
    rect(11 + drift, 44 - leftUp, 7, 1, BOT.shade);
    rect(38 - drift, 44 - rightUp, 7, 1, BOT.shade);
  }
}

function drawBotFace(body: Rect, name: BotAnimation, frame: number): void {
  const eyes = [20, 32] as const;
  switch (name) {
    case 'idle':
    case 'type': {
      const blink = name === 'idle' && frame === 3;
      for (const x of eyes) {
        if (blink) {
          body(x, 23, 4, 1, BOT.eye);
        } else {
          // While typing, the eyes drop to the keyboard.
          const down = name === 'type' ? 1 : 0;
          body(x, 20 + down, 4, 6, BOT.eye);
          body(x + 1, 21 + down, 1, 2, BOT.white);
        }
      }
      if (name === 'type') {
        body(26, 27, 4, 1, BOT.mouth);
      } else {
        body(25, 26, 1, 1, BOT.mouth);
        body(26, 27, 4, 1, BOT.mouth);
        body(30, 26, 1, 1, BOT.mouth);
      }
      break;
    }
    case 'nap':
      for (const x of eyes) {
        body(x - 1, 23, 1, 1, BOT.eye);
        body(x, 24, 4, 1, BOT.eye);
        body(x + 4, 23, 1, 1, BOT.eye);
      }
      body(27, 27, 2, 1 + frame, BOT.mouth);
      break;
    case 'panic':
      for (const x of eyes) {
        body(x - 1, 19, 6, 7, BOT.eye);
        body(x, 20, 4, 5, '#ffffff');
        body(x + 1 + frame, 22, 2, 2, BOT.eye);
      }
      body(25, 26, 6, 4, BOT.mouth);
      body(26, 28, 4, 2, '#ff7b7b');
      break;
    case 'cheer':
      for (const x of eyes) {
        body(x, 21, 4, 1, BOT.eye);
        body(x - 1, 22, 2, 2, BOT.eye);
        body(x + 3, 22, 2, 2, BOT.eye);
      }
      body(24, 25, 8, 2, BOT.mouth);
      body(25, 27, 6, 2, '#ff7b7b');
      break;
    case 'dizzy':
      for (const x of eyes) {
        plot(body, x - 1, 20, ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], { '#': BOT.eye });
      }
      plot(body, 24, 27, ['.##..##.', '#..##..#'], { '#': BOT.mouth });
      // Soot smudges.
      body(17, 19, 2, 1, '#8b8089');
      body(36, 28, 3, 1, '#8b8089');
      body(14, 33, 3, 2, '#4b4048');
      break;
  }
  if (name !== 'dizzy' && name !== 'panic') {
    body(17, 26, 3, 2, BOT.blush);
    body(36, 26, 3, 2, BOT.blush);
  }
}

export function drawDevSheet(look: DevLook): HTMLCanvasElement {
  return renderSheet(DEV_LAYOUT, (rect, name, frame) => drawDevFrame(look, rect, name, frame));
}

export function drawBotSheet(agent: Worker, outfit: Outfit): HTMLCanvasElement {
  return renderSheet(BOT_LAYOUT, (rect, name, frame) =>
    drawBotFrame(agent, outfit, rect, name, frame),
  );
}
