import type { DevStyle } from '../shared/types';
import type { Outfit } from './seasons';
import {
  DEV_LAYOUT,
  OUTLINE,
  plot,
  renderSheet,
  type DevAnimation,
  type Rect,
} from './sprites';

const DEADLINE = [
  '##. ### .#. ##. #.. # #..# ###',
  '#.# #.. #.# #.# #.. # ##.# #..',
  '#.# ##. ### #.# #.. # #.## ##.',
  '#.# #.. #.# #.# #.. # #..# #..',
  '##. ### #.# ##. ### # #..# ###',
];

const DEV = {
  band: '#e02b3c',
  bandLight: '#ff5a5f',
  bandDark: '#a81930',
  shoe: '#e8e8ee',
  shoeSole: '#9aa0b0',
  leather: '#7a4a24',
  leatherLight: '#a86c38',
  mouth: '#6b1f2a',
  white: '#ffffff',
  nose: '#e8808a',
  eye: '#b6e36a',
};

const HAIR: Record<DevStyle['hairColor'], { base: string; light: string }> = {
  brown: { base: '#4a3128', light: '#6e4a38' },
  black: { base: '#28242f', light: '#4a4456' },
  blond: { base: '#c98f35', light: '#eabf62' },
  red: { base: '#a8442a', light: '#d06a42' },
  grey: { base: '#7d8294', light: '#b0b5c4' },
};

const FUR: Record<DevStyle['hairColor'], { base: string; shade: string }> = {
  brown: { base: '#a9744f', shade: '#85563a' },
  black: { base: '#4a4556', shade: '#35313f' },
  blond: { base: '#f2cf8d', shade: '#d3a85f' },
  red: { base: '#ee9650', shade: '#c87035' },
  grey: { base: '#a7adbd', shade: '#838a9c' },
};

interface Cloth {
  base: string;
  light: string;
  dark: string;
  legs: string;
  /** Strings of the hoodie, or flowers on the ao dai. */
  trim: string;
}

const JEANS = '#30364d';
const CLOTH: Record<DevStyle['clothes'], Cloth> = {
  blue: { base: '#3d5a80', light: '#5379a6', dark: '#2b4060', legs: JEANS, trim: DEV.white },
  green: { base: '#3f7d5a', light: '#5a9f77', dark: '#2b5a40', legs: JEANS, trim: DEV.white },
  purple: { base: '#6b4f9a', light: '#8b6cc0', dark: '#4c3772', legs: JEANS, trim: DEV.white },
  black: { base: '#3a3846', light: '#565367', dark: '#272531', legs: JEANS, trim: DEV.white },
  pink: { base: '#d06a92', light: '#ea8fb2', dark: '#a34a70', legs: JEANS, trim: DEV.white },
};
/** Red silk with white trousers for Tet. */
const TET: Cloth = {
  base: '#c8202f',
  light: '#e2434a',
  dark: '#95121f',
  legs: '#f4ead2',
  trim: '#ffd166',
};

export interface DevLook extends DevStyle {
  outfit: Outfit;
  /** Whether the hand holds the handle of the whip. */
  handle: boolean;
  /** Leaves the headband empty, for the countdown. */
  blankBand: boolean;
}

const LEAN: Record<DevAnimation, number> = { idle: 0, windup: -1, crack: 2, recover: 1 };
const breathAt = (name: DevAnimation, frame: number): number =>
  name === 'idle' && (frame === 1 || frame === 2) ? 1 : 0;

/** Where the middle of the headband is, in cell pixels. */
export function bandAt(name: DevAnimation, time: number): { x: number; y: number } {
  const { fps, frames } = DEV_LAYOUT.animations[name];
  const frame = Math.floor(time * fps) % frames;
  return { x: 27 + LEAN[name], y: 12 + breathAt(name, frame) };
}

function drawDevFrame(look: DevLook, rect: Rect, name: DevAnimation, frame: number): void {
  const tet = look.outfit === 'tet';
  const cat = look.character === 'cat';
  const cloth = tet ? TET : CLOTH[look.clothes];
  const fur = FUR[look.hairColor];
  const hair = HAIR[look.hairColor];
  const skin = cat ? fur.base : '#f4c39a';
  const skinShade = cat ? fur.shade : '#d99a72';
  const breath = breathAt(name, frame);
  const lean = LEAN[name];
  const flutter = frame % 2;

  if (cat) {
    // The tail sweeps slowly behind the legs.
    const swing = name === 'idle' && frame >= 2 ? 1 : 0;
    rect(10, 50, 8, 3, fur.base);
    rect(7, 47, 4, 5, fur.base);
    rect(5 - swing, 43, 4, 5, fur.base);
    rect(5 - swing, 43, 3, 2, fur.shade);
  }

  // Legs and shoes stay planted while the rest of the body moves.
  rect(18, 45, 7, 9, cloth.legs);
  rect(28, 45, 7, 9, cloth.legs);
  rect(16, 53, 9, 3, DEV.shoe);
  rect(28, 53, 10, 3, DEV.shoe);
  rect(16, 56, 9, 1, DEV.shoeSole);
  rect(28, 56, 10, 1, DEV.shoeSole);

  const body: Rect = (x, y, w, h, c) => rect(x + lean, y + breath, w, h, c);

  // Mug arm (viewer's left). The mug survives every whip.
  body(12, 31, 6, 6, cloth.dark);
  body(10, 36, 5, 4, cloth.dark);
  body(7, 38, 4, 3, skin);
  body(4, 33, 6, 7, DEV.white);
  body(4, 38, 6, 2, '#d5d8e2');
  body(5, 33, 4, 1, '#5b3a22');
  body(6, 35, 2, 2, DEV.band);

  // Torso.
  body(17, 30, 19, 15, cloth.base);
  body(17, 30, 3, 15, cloth.dark);
  body(17, 43, 19, 2, cloth.dark);
  body(33, 31, 3, 11, cloth.light);
  if (cat && !tet) {
    // A boss wears a suit: white shirt, red tie, two buttons.
    body(22, 30, 9, 6, DEV.white);
    body(23, 36, 7, 3, DEV.white);
    body(25, 39, 3, 2, DEV.white);
    body(25, 31, 3, 2, DEV.bandDark);
    body(25, 33, 3, 6, DEV.band);
    body(26, 39, 1, 1, DEV.band);
    body(26, 42, 1, 1, cloth.trim);
    body(26, 44, 1, 1, cloth.trim);
  } else {
    body(21, 38, 12, 5, cloth.dark);
    body(22, 38, 10, 4, cloth.base);
    body(23, 31, 1, 4, cloth.trim);
    body(29, 31, 1, 3, cloth.trim);
  }
  if (tet) {
    // The long front panel of the ao dai, with gold flowers.
    body(19, 45, 15, 7, cloth.base);
    body(19, 45, 2, 7, cloth.dark);
    for (const [x, y] of [[21, 36], [30, 35], [25, 41], [31, 45], [23, 48]] as const) {
      body(x, y, 2, 2, cloth.trim);
    }
  }

  // Whip arm (viewer's right).
  if (name === 'idle') {
    body(36, 31, 5, 10, cloth.light);
    body(37, 41, 4, 3, skin);
    if (look.handle) rect(38, 44 + breath, 3, 2, DEV.leatherLight);
    if (look.handle) rect(40, 46, 3, 2, DEV.leather);
  } else if (name === 'crack') {
    body(36, 31, 13, 5, cloth.light);
    body(36, 35, 13, 1, cloth.base);
    body(49, 31, 4, 5, skin);
    if (look.handle) body(53, 32, 6, 2, DEV.leather);
    if (look.handle) body(53, 32, 2, 2, DEV.leatherLight);
  } else if (name === 'recover') {
    body(36, 31, 7, 5, cloth.light);
    body(41, 34, 6, 5, cloth.light);
    body(47, 37, 4, 4, skin);
    if (look.handle) body(51, 39, 3, 2, DEV.leatherLight);
    if (look.handle) body(53, 41, 3, 2, DEV.leather);
  }

  // Head.
  const head: Rect = (x, y, w, h, c) => rect(x + lean, y + breath, w, h, c);
  head(10, 18, 33, 9, skin);
  head(11, 27, 31, 2, skin);
  head(13, 29, 27, 1, skinShade);
  head(8, 20, 2, 4, skinShade);
  head(43, 20, 2, 4, skin);
  if (cat) drawEars(head, fur);
  else drawHair(head, look, hair);

  head(9, 11, 35, 7, DEV.band);
  head(9, 10, 35, 1, DEV.bandLight);
  head(9, 17, 35, 1, DEV.bandDark);
  if (!look.blankBand) plot(head, 11, 12, DEADLINE, { '#': DEV.white });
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

  if (look.outfit === 'halloween') drawWitchHat(head);
  else if (look.outfit === 'midautumn') drawRabbitEars(head, 18);
  else if (look.outfit === 'birthday') drawPartyHat(head, 27, 10);

  if (cat) drawCatFace(head, fur, name, frame);
  else drawFace(head, hair.base, skinShade, name, frame);

  // The raised arm goes in front of the head.
  if (name === 'windup') {
    body(36, 31, 9, 5, cloth.light);
    body(46, 16, 5, 18, cloth.light);
    body(44, 32, 6, 4, cloth.light);
    body(46, 11, 5, 5, skin);
    if (look.handle) body(46, 8, 3, 3, DEV.leatherLight);
    if (look.handle) body(45, 5, 2, 3, DEV.leather);
  }
}

function drawWitchHat(head: Rect): void {
  const [felt, light, dark] = ['#4b3a78', '#6b54a6', '#33265a'];
  head(5, 8, 43, 3, felt);
  head(5, 10, 43, 1, dark);
  head(12, 5, 30, 3, '#ff8a3d');
  head(25, 5, 5, 3, '#ffd166');
  head(15, 3, 25, 2, felt);
  head(19, 1, 19, 2, felt);
  head(26, 0, 15, 1, felt);
  head(19, 1, 2, 4, light);
  head(36, 1, 3, 4, dark);
}

/** Ears of the rabbit that lives on the moon. */
export function drawRabbitEars(rect: Rect, x: number): void {
  for (const left of [x, x + 13]) {
    rect(left, 1, 6, 10, DEV.white);
    rect(left + 1, 0, 4, 1, DEV.white);
    rect(left + 2, 2, 2, 8, '#ffb3c4');
    rect(left + 5, 2, 1, 9, '#d9d2dc');
  }
}

/** A paper cone with stripes, from the tip at `middle` down to `bottom`. */
export function drawPartyHat(rect: Rect, middle: number, bottom: number): void {
  const colors = ['#4da3ff', '#ffd166', '#ff5a8a'] as const;
  for (let row = 0; row < bottom - 1; row++) {
    const half = 1 + Math.round(row * 0.8);
    rect(middle - half, row + 2, half * 2, 1, colors[Math.floor(row / 2) % 3] ?? '#4da3ff');
  }
  rect(middle - 2, 0, 4, 3, DEV.white);
}

type Paint = (typeof HAIR)[DevStyle['hairColor']];

/** Everything above and beside the headband. */
function drawHair(head: Rect, { hair, outfit }: DevLook, { base, light }: Paint): void {
  head(14, 5, 25, 1, base);
  head(12, 6, 29, 2, base);
  head(10, 8, 33, 3, base);
  const covered = outfit === 'santa' || outfit === 'halloween'; // tucked under the hat
  if (hair === 'long') {
    head(6, 18, 5, 15, base);
    head(42, 18, 5, 15, base);
    head(7, 20, 1, 12, light);
    head(45, 20, 1, 12, light);
  } else {
    head(10, 18, 2, 4, base);
    head(41, 18, 2, 4, base);
  }
  if (covered) return;
  if (hair === 'messy') {
    for (const [x, y, h] of [
      [13, 3, 3],
      [17, 2, 4],
      [22, 3, 3],
      [26, 1, 5],
      [31, 3, 3],
      [35, 2, 4],
      [39, 4, 3],
    ] as const) {
      head(x, y, 2, h, base);
      head(x + 1, y + 2, 1, 3, light);
    }
    return;
  }
  head(16, 6, 9, 1, light);
  if (hair === 'bun') {
    head(21, 1, 11, 4, base);
    head(22, 0, 9, 1, base);
    head(24, 1, 4, 1, light);
    head(23, 5, 7, 1, DEV.band);
  }
}

function drawEars(head: Rect, { base, shade }: (typeof FUR)[DevStyle['hairColor']]): void {
  head(12, 7, 29, 4, base);
  head(10, 9, 33, 2, base);
  for (const [outer, inner] of [
    [10, 12],
    [34, 36],
  ] as const) {
    head(outer + 2, 1, 4, 2, base);
    head(outer + 1, 3, 7, 3, base);
    head(outer, 6, 9, 4, base);
    head(inner + 1, 4, 3, 2, DEV.nose);
    head(inner, 6, 5, 3, DEV.nose);
  }
  // Tabby stripes between the ears.
  for (const x of [22, 26, 30]) head(x, 7, 2, 3, shade);
}

function drawFace(
  head: Rect,
  hair: string,
  skinShade: string,
  name: DevAnimation,
  frame: number,
): void {
  const shout = name === 'crack';
  const blink = name === 'idle' && frame === 3;
  for (const x of [19, 31]) {
    if (blink) {
      head(x, 23, 5, 1, OUTLINE);
    } else {
      head(x, 21, 5, 4, DEV.white);
      head(x + 3, 21, 2, 4, OUTLINE);
    }
    head(x, 25, 5, 1, skinShade); // tired eyes
  }
  head(18, 19, 3, 1, hair);
  head(20, 20, 4, 1, hair);
  head(31, 20, 4, 1, hair);
  head(34, 19, 3, 1, hair);
  head(27, 23, 1, 2, skinShade);
  if (shout) {
    head(24, 26, 8, 3, DEV.mouth);
    head(25, 26, 6, 1, DEV.white);
  } else if (name === 'windup') {
    head(24, 27, 7, 1, DEV.white);
    head(24, 28, 7, 1, DEV.mouth);
  } else {
    head(26, 27, 5, 1, DEV.mouth);
  }
}

function drawCatFace(
  head: Rect,
  { shade }: (typeof FUR)[DevStyle['hairColor']],
  name: DevAnimation,
  frame: number,
): void {
  const blink = name === 'idle' && frame === 3;
  for (const x of [18, 32]) {
    if (blink) {
      head(x, 22, 5, 1, OUTLINE);
      continue;
    }
    head(x, 20, 5, 4, DEV.eye);
    head(x + 3, 20, 1, 4, OUTLINE);
    // Half-closed lids: not impressed.
    head(x, 19, 5, 1, shade);
  }
  // Whiskers.
  for (const y of [24, 26]) {
    head(8, y, 6, 1, DEV.white);
    head(42, y, 6, 1, DEV.white);
  }
  head(21, 24, 13, 5, DEV.white);
  head(26, 23, 3, 2, DEV.nose);
  if (name === 'crack') {
    head(24, 26, 7, 3, DEV.mouth);
    head(25, 26, 1, 1, DEV.white);
    head(29, 26, 1, 1, DEV.white);
  } else {
    head(27, 25, 1, 2, OUTLINE);
    head(24, 27, 3, 1, OUTLINE);
    head(28, 27, 3, 1, OUTLINE);
  }
}

export function drawDevSheet(look: DevLook): HTMLCanvasElement {
  return renderSheet(DEV_LAYOUT, (rect, name, frame) => drawDevFrame(look, rect, name, frame));
}
