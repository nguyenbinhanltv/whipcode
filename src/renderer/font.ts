/** Monospace 5x7 pixel font for printable ASCII. Each glyph is 5 columns, low bit on top. */
const GLYPHS =
  '0000000000 00005f0000 0007000700 147f147f14 242a7f2a12 2313086462 3649562050 0008070300 ' +
  '001c224100 0041221c00 2a1c7f1c2a 08083e0808 0080703000 0808080808 0000606000 2010080402 ' +
  '3e5149453e 00427f4000 7249494946 2141494d33 1814127f10 2745454539 3c4a494931 4121110907 ' +
  '3649494936 464949291e 0000140000 0040340000 0008142241 1414141414 0041221408 0201590906 ' +
  '3e415d594e 7c1211127c 7f49494936 3e41414122 7f4141413e 7f49494941 7f09090901 3e41415173 ' +
  '7f0808087f 00417f4100 2040413f01 7f08142241 7f40404040 7f021c027f 7f0408107f 3e4141413e ' +
  '7f09090906 3e4151215e 7f09192946 2649494932 03017f0103 3f4040403f 1f2040201f 3f4038403f ' +
  '6314081463 0304780403 6159494d43 007f414141 0204081020 004141417f 0402010204 4040404040 ' +
  '0003070800 2054547840 7f28444438 3844444428 384444287f 3854545418 00087e0902 18a4a49c78 ' +
  '7f08040478 00447d4000 2040403d00 7f10284400 00417f4000 7c04780478 7c08040478 3844444438 ' +
  'fc18242418 18242418fc 7c08040408 4854545424 04043f4424 3c4040207c 1c2040201c 3c4030403c ' +
  '4428102844 4c9090907c 4464544c44 0008364100 0000770000 0041360800 0201020402';

const COLUMNS = GLYPHS.split(' ').map((hex) =>
  [0, 2, 4, 6, 8].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)),
);

/** Horizontal advance per character: 5 columns plus 1 of spacing. */
export const CHAR_ADVANCE = 6;

export function textWidth(text: string): number {
  return Math.max(0, text.length * CHAR_ADVANCE - 1);
}

export function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  ctx.fillStyle = color;
  for (let i = 0; i < text.length; i++) {
    const columns = COLUMNS[text.charCodeAt(i) - 0x20];
    columns?.forEach((bits, col) => {
      for (let row = 0; row < 8; row++) {
        if (bits & (1 << row)) ctx.fillRect(x + i * CHAR_ADVANCE + col, y + row, 1, 1);
      }
    });
  }
}

/** Text with a one-pixel outline, readable over any wallpaper. */
export function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  outline: string,
): void {
  for (const dy of [-1, 0, 1]) {
    for (const dx of [-1, 0, 1]) {
      if (dx !== 0 || dy !== 0) drawText(ctx, text, x + dx, y + dy, outline);
    }
  }
  drawText(ctx, text, x, y, color);
}

/** Proportional 3x5 capitals, digits and the signs common in folder names, for small plates. */
const SMALL: Record<string, readonly string[]> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  C: ['###', '#..', '#..', '#..', '###'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  G: ['###', '#..', '#.#', '#.#', '###'],
  I: ['#', '#', '#', '#', '#'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['###', '#.#', '#.#', '#.#', '###'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  F: ['###', '#..', '##.', '#..', '#..'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  J: ['..#', '..#', '..#', '#.#', '###'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['###.', '#.#.', '#.#.', '#.#.', '####'],
  S: ['###', '#..', '###', '..#', '###'],
  W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#', '##', '.#', '.#', '.#'],
  2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'],
  7: ['###', '..#', '.#.', '.#.', '.#.'],
  8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
  '-': ['...', '...', '###', '...', '...'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
  '_': ['...', '...', '...', '...', '###'],
  '.': ['.', '.', '.', '.', '#'],
  '!': ['#', '#', '#', '.', '#'],
  '~': ['....', '.#.#', '#.#.', '....', '....'],
  ' ': ['..', '..', '..', '..', '..'],
};

const smallGlyphs = (text: string): (readonly string[])[] =>
  [...text].flatMap((char) => (SMALL[char] ? [SMALL[char]] : []));

export function smallTextWidth(text: string): number {
  return smallGlyphs(text).reduce((width, rows) => width + (rows[0]?.length ?? 0) + 1, -1);
}

export function drawSmallText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  ctx.fillStyle = color;
  let left = x;
  for (const rows of smallGlyphs(text)) {
    rows.forEach((row, dy) => {
      [...row].forEach((dot, dx) => {
        if (dot === '#') ctx.fillRect(left + dx, y + dy, 1, 1);
      });
    });
    left += (rows[0]?.length ?? 0) + 1;
  }
}
