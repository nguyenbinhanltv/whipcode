import { MIN_SCENE_WIDTH, SCENE_HEIGHT, type Backdrop } from '../shared/types';
import type { Scene } from './scene';
import { INK, box, darken, type Ctx } from './stage';

/** Top of the wall behind the characters. Bubbles and tabs may stick out above it. */
const TOP = 12;
const FLOOR = 88;
/** How far the wall behind the dev reaches from the left edge of the screen. */
const DEV_WALL = 98;
/** How far the wall reaches past the last desk, and past the cat. */
const MARGIN = 10;
const CAT_ROOM = 60;
/** Lights blink and waves roll at this many pictures per second. */
const PACE = 2;

/** Paints a wall from `x` to `x + width`. `step` counts pictures. */
type Painter = (ctx: Ctx, x: number, width: number, step: number, dark: boolean) => void;

/** The same "random" numbers for the same place, so that nothing jumps about. */
const scatter = (n: number): number => {
  const value = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const cafe: Painter = (ctx, x, width, _step, dark) => {
  const wall = dark ? '#4c3a33' : '#a98468';
  const panel = dark ? '#3a2b26' : '#8a6850';
  box(ctx, x, TOP, width, FLOOR - TOP, wall);
  box(ctx, x, 62, width, FLOOR - 62, panel);
  box(ctx, x, 61, width, 1, dark ? '#5d483f' : '#c09a7c');
  for (let at = x + 5; at < x + width; at += 9) box(ctx, at, 63, 1, FLOOR - 63, dark ? '#32241f' : '#7a5a45');
  box(ctx, x, FLOOR, width, SCENE_HEIGHT - FLOOR, dark ? '#2c211d' : '#5f463a');
  for (let at = x; at < x + width; at += 14) box(ctx, at, FLOOR + 4, 9, 1, dark ? '#372a25' : '#6d5244');
  for (let at = x + 8; at < x + width - 20; at += 56) {
    // A shelf with cups, jars and a plant.
    const shelf = Math.min(40, x + width - at - 4);
    box(ctx, at, 40, shelf, 2, dark ? '#251a16' : '#5b3f30');
    for (let i = 0; i * 9 + 7 < shelf; i++) {
      const kind = Math.floor(scatter(at - x + i) * 3);
      const left = at + 2 + i * 9;
      if (kind === 0) {
        box(ctx, left, 35, 5, 5, '#e9dccb');
        box(ctx, left + 5, 36, 1, 3, '#e9dccb');
      } else if (kind === 1) {
        box(ctx, left, 32, 5, 8, '#c7a27a');
        box(ctx, left, 31, 5, 1, '#5b3f30');
        box(ctx, left + 1, 35, 3, 4, '#6b4326');
      } else {
        box(ctx, left + 1, 36, 4, 4, '#b5563c');
        box(ctx, left, 32, 2, 4, '#5f9a5a');
        box(ctx, left + 2, 30, 2, 6, '#78b56e');
        box(ctx, left + 4, 33, 2, 3, '#5f9a5a');
      }
    }
    // A lamp on a cord. It is warm under it.
    const lamp = at + 46;
    if (lamp + 6 > x + width) continue;
    box(ctx, lamp, TOP, 1, 9, INK);
    box(ctx, lamp - 3, 21, 7, 2, '#2f2a35');
    box(ctx, lamp - 4, 23, 9, 2, '#2f2a35');
    box(ctx, lamp - 2, 25, 5, 1, '#ffe9a8');
    for (let row = 0; row < 14; row++) {
      const half = 3 + Math.floor(row / 2);
      box(ctx, lamp - half, 26 + row, half * 2 + 1, 1, `rgba(255, 224, 138, ${dark ? 0.16 : 0.12})`);
    }
  }
};

const servers: Painter = (ctx, x, width, step, dark) => {
  box(ctx, x, TOP, width, FLOOR - TOP, dark ? '#171b28' : '#2b3247');
  // Cables along the ceiling.
  box(ctx, x, TOP + 3, width, 3, dark ? '#0f121b' : '#1e2434');
  for (let at = x + 6; at < x + width; at += 17) box(ctx, at, TOP + 2, 2, 5, '#4a5470');
  for (let at = x + 3; at + 18 <= x + width; at += 21) {
    box(ctx, at, 23, 18, FLOOR - 23, dark ? '#0c0f17' : '#161b29');
    box(ctx, at + 1, 24, 16, FLOOR - 25, dark ? '#20263a' : '#3a4461');
    for (let row = 0; row < 12; row++) {
      const y = 26 + row * 5;
      box(ctx, at + 2, y, 14, 4, dark ? '#141927' : '#262d42');
      for (let light = 0; light < 3; light++) {
        const seed = at - x + row * 31 + light * 7;
        const on = scatter(seed + Math.floor(step / (2 + (seed % 3))) * 13) > 0.35;
        const color = scatter(seed) > 0.9 ? '#ff8a3d' : scatter(seed) > 0.45 ? '#5ad19a' : '#4da3ff';
        box(ctx, at + 3 + light * 2, y + 1, 1, 1, on ? color : '#3a4461');
      }
      box(ctx, at + 10, y + 1, 5, 1, dark ? '#2a3146' : '#46506e');
      box(ctx, at + 10, y + 3, 5, 1, dark ? '#2a3146' : '#46506e');
    }
  }
  box(ctx, x, FLOOR, width, SCENE_HEIGHT - FLOOR, dark ? '#222839' : '#4a5470');
  for (let at = x; at < x + width; at += 16) box(ctx, at, FLOOR, 1, SCENE_HEIGHT - FLOOR, dark ? '#1a1f2d' : '#3d4660');
  box(ctx, x, FLOOR + 5, width, 1, dark ? '#1a1f2d' : '#3d4660');
};

const beach: Painter = (ctx, x, width, step, dark) => {
  const sky = dark ? ['#141b3c', '#1b2550', '#243163', '#2e3d74'] : ['#7cc7ee', '#93d3f2', '#ade0f5', '#c9ecf7'];
  sky.forEach((color, i) => box(ctx, x, TOP + i * 11, width, 11, color));
  const horizon = TOP + sky.length * 11;
  // The sun, or the moon and some stars.
  const disc = x + Math.round(width * 0.72);
  for (let dy = -5; dy <= 5; dy++) {
    const half = Math.round(Math.sqrt(30 - dy * dy));
    box(ctx, disc - half, 27 + dy, half * 2, 1, dark ? '#fff3c4' : '#ffe07a');
  }
  if (dark) {
    for (let i = 0; i < width / 7; i++) {
      box(ctx, x + Math.floor(scatter(i) * width), TOP + 2 + Math.floor(scatter(i + 99) * 34), 1, 1, '#dfe8ff');
    }
  } else {
    for (let at = x + 6; at < x + width - 16; at += 52) {
      const y = 20 + Math.floor(scatter(at - x) * 12);
      box(ctx, at, y + 2, 15, 3, '#ffffff');
      box(ctx, at + 3, y, 7, 2, '#ffffff');
    }
  }
  // The sea, with waves that move along.
  box(ctx, x, horizon, width, 78 - horizon, dark ? '#173b66' : '#3796c8');
  for (let row = 0; row < 4; row++) {
    for (let at = -((step * (row + 1)) % 18); at < width; at += 18) {
      const left = Math.max(x, x + at + row * 6);
      const right = Math.min(x + width, x + at + row * 6 + 7);
      if (right > left) box(ctx, left, horizon + 3 + row * 5, right - left, 1, dark ? '#2f5f94' : '#8fd0ea');
    }
  }
  const tide = Math.floor(step / 3) % 2;
  box(ctx, x, 77 + tide, width, 2, dark ? '#8fb0cc' : '#ffffff');
  box(ctx, x, 79 + tide, width, SCENE_HEIGHT - 79 - tide, dark ? '#8d7f66' : '#ecd6a0');
  for (let i = 0; i < width / 5; i++) {
    const y = 82 + Math.floor(scatter(i + 7) * 16);
    box(ctx, x + Math.floor(scatter(i + 40) * width), y, 1, 1, dark ? '#786b55' : '#d3b878');
  }
  // A palm tree at the far end.
  const palm = x + 9;
  for (let i = 0; i < 40; i++) {
    box(ctx, palm + Math.round(Math.sin(i / 14) * 5), 84 - i, 3, 1, i % 4 === 0 ? '#6b4a2e' : '#8f6540');
  }
  const crown = { x: palm + 3, y: 43 };
  const green = dark ? '#2c5a45' : '#3f9a5c';
  for (const [dx, dy] of [
    [-1, -0.5],
    [1, -0.5],
    [-1, 0.25],
    [1, 0.25],
    [0.3, -1],
  ] as const) {
    for (let i = 0; i < 13; i++) {
      const left = Math.round(crown.x + dx * i);
      if (left < x || left + 2 > x + width) continue;
      box(ctx, left, Math.round(crown.y + dy * i + (i * i) / 22), 2, 2, i % 3 === 0 ? '#2c7a48' : green);
    }
  }
};

/** What the wall has to know about the scene in front of it. */
type Stage = Pick<
  Scene,
  | 'width'
  | 'margin'
  | 'headroom'
  | 'swapped'
  | 'deskWidth'
  | 'time'
  | 'dark'
  | 'officeCat'
  | 'powerCut'
  | 'place'
>;

/** Some columns of a canvas. */
export interface Cut {
  left: number;
  width: number;
}

const PAINTERS: Record<Exclude<Backdrop, 'none'>, Painter> = { cafe, servers, beach };

/**
 * The wall behind the characters. It has a canvas of its own: it hardly ever changes, and clicks
 * on it should still go to the app underneath.
 */
export class BackdropLayer {
  kind: Backdrop = 'none';
  private shown = '';
  private readonly ctx: Ctx;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;
  }

  draw(scene: Stage): void {
    const { kind, canvas, ctx } = this;
    const { width, margin, headroom, swapped, deskWidth, time, dark, officeCat: cat, powerCut } = scene;
    const step = kind === 'none' || kind === 'cafe' ? 0 : Math.floor(time * PACE);
    const key = [kind, canvas.width, width, margin, headroom, swapped, deskWidth, step, dark, cat, powerCut].join();
    if (key === this.shown) return;
    this.shown = key;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (kind === 'none') return;
    scene.place(ctx);
    const reach = deskWidth + (cat ? CAT_ROOM : MARGIN);
    // On a narrow screen, the two walls become one.
    const joined = width - reach <= DEV_WALL + MARGIN || width <= MIN_SCENE_WIDTH + MARGIN;
    const walls = joined
      ? [[0, width] as const]
      : [[0, DEV_WALL] as const, [width - reach, reach] as const];
    for (const [x, wide] of walls) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, TOP, wide, SCENE_HEIGHT - TOP);
      ctx.clip();
      PAINTERS[kind](ctx, x, wide, step, dark);
      ctx.restore();
      this.trim(x, wide, scene);
    }
    if (powerCut) darken(ctx, width, SCENE_HEIGHT);
  }

  /** A dark edge around the wall, with its corners cut. */
  private trim(x: number, width: number, scene: Stage): void {
    const { ctx } = this;
    const right = x + width;
    const cutLeft = x > 0 || scene.margin > 0;
    const cutRight = right < scene.width;
    box(ctx, x, TOP, width, 1, INK);
    if (cutLeft) box(ctx, x, TOP, 1, SCENE_HEIGHT - TOP, INK);
    if (cutRight) box(ctx, right - 1, TOP, 1, SCENE_HEIGHT - TOP, INK);
    for (const [corner, inwards] of [
      ...(cutLeft ? [[x, 1] as const] : []),
      ...(cutRight ? [[right - 1, -1] as const] : []),
    ]) {
      ctx.clearRect(corner, TOP, 1, 2);
      ctx.clearRect(corner + inwards, TOP, 1, 1);
      box(ctx, corner + inwards, TOP + 1, 1, 1, INK);
    }
  }

  /** What is behind a part of the scene right now, for a picture of it. */
  picture({ left, width }: Cut): ImageData | null {
    if (this.kind === 'none') return null;
    return this.ctx.getImageData(left, 0, width, this.canvas.height);
  }
}

/** Puts `front` onto `back`, which has the same size. */
export function layered(front: ImageData, back: ImageData): Uint8ClampedArray {
  const result = new Uint8ClampedArray(back.data);
  const { data } = front;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] ?? 0;
    if (alpha === 0) continue;
    const under = ((result[i + 3] ?? 0) * (255 - alpha)) / 255;
    const total = alpha + under;
    for (let channel = i; channel < i + 3; channel++) {
      result[channel] = ((data[channel] ?? 0) * alpha + (result[channel] ?? 0) * under) / total;
    }
    result[i + 3] = total;
  }
  return result;
}
