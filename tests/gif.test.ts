import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GifWriter } from '../src/renderer/gif';

interface Decoded {
  width: number;
  height: number;
  /** Each frame as shown, with one 0xRRGGBB per pixel. */
  frames: { pixels: number[]; delay: number }[];
}

/** A reader written from the GIF specification, so that it shares no code with the writer. */
function decode(gif: Uint8Array): Decoded {
  let at = 0;
  const byte = (): number => gif[at++] ?? assert.fail('the file ends too early');
  const word = (): number => byte() + byte() * 256;
  const blocks = (): number[] => {
    const all: number[] = [];
    for (let size = byte(); size > 0; size = byte()) for (let i = 0; i < size; i++) all.push(byte());
    return all;
  };
  assert.equal(String.fromCharCode(...gif.subarray(0, 6)), 'GIF89a');
  at = 6;
  const [width, height] = [word(), word()];
  const flags = byte();
  at += 2;
  const table = Array.from(
    { length: 2 << (flags & 7) },
    () => byte() * 65536 + byte() * 256 + byte(),
  );
  const screen = new Array<number>(width * height).fill(-1);
  const frames: Decoded['frames'] = [];
  let [delay, clear] = [0, -1];
  for (let kind = byte(); kind !== 0x3b; kind = byte()) {
    if (kind === 0x21) {
      const label = byte();
      const data = blocks();
      if (label !== 0xf9) continue;
      delay = (data[1] ?? 0) + (data[2] ?? 0) * 256;
      clear = (data[0] ?? 0) & 1 ? (data[3] ?? -1) : -1;
      continue;
    }
    assert.equal(kind, 0x2c);
    const [left, top, w, h] = [word(), word(), word(), word()];
    assert.equal(byte(), 0);
    const numbers = unpack(byte(), blocks());
    assert.equal(numbers.length, w * h);
    numbers.forEach((number, i) => {
      if (number === clear) return;
      screen[(top + Math.floor(i / w)) * width + left + (i % w)] = table[number] ?? -1;
    });
    frames.push({ pixels: [...screen], delay });
  }
  assert.equal(at, gif.length);
  return { width, height, frames };
}

function unpack(minBits: number, data: number[]): number[] {
  const [clear, end] = [1 << minBits, (1 << minBits) + 1];
  let codes: number[][] = [];
  let bits = minBits + 1;
  let before: number[] | null = null;
  const out: number[] = [];
  const reset = (): void => {
    codes = Array.from({ length: clear + 2 }, (_, i) => (i < clear ? [i] : []));
    bits = minBits + 1;
    before = null;
  };
  reset();
  for (let position = 0; ; ) {
    let code = 0;
    for (let i = 0; i < bits; i++, position++) {
      code |= (((data[position >> 3] ?? 0) >> (position & 7)) & 1) << i;
    }
    if (code === end) return out;
    if (code === clear) {
      reset();
      continue;
    }
    const last: number[] | null = before;
    const entry: number[] = codes[code] ?? [...(last ?? []), last?.[0] ?? assert.fail('bad code')];
    for (const value of entry) out.push(value);
    if (last && codes.length < 4096) codes.push([...last, entry[0] ?? 0]);
    if (codes.length === 1 << bits && bits < 12) bits++;
    before = entry;
  }
}

const picture = (colors: number[], alpha = 255): Uint8ClampedArray =>
  new Uint8ClampedArray(
    colors.flatMap((color) => [color >> 16, (color >> 8) & 255, color & 255, color < 0 ? 0 : alpha]),
  );

test('a GIF shows the frames it was made from', () => {
  const gif = new GifWriter({ width: 3, height: 2, zoom: 1, background: 0x102030 });
  const [r, g, b] = [0xff0000, 0x00ff00, 0x0000ff];
  gif.add(picture([r, r, g, b, -1, g]), 8);
  gif.add(picture([r, b, g, b, -1, g]), 12);
  gif.add(picture([-1, b, g, b, r, g]), 8);
  const { width, height, frames } = decode(gif.finish());
  assert.deepEqual([width, height], [3, 2]);
  assert.deepEqual(frames, [
    { pixels: [r, r, g, b, 0x102030, g], delay: 8 },
    { pixels: [r, b, g, b, 0x102030, g], delay: 12 },
    { pixels: [0x102030, b, g, b, r, g], delay: 8 },
  ]);
});

test('frames without a change only make the one before last longer', () => {
  const gif = new GifWriter({ width: 2, height: 1, zoom: 1, background: 0 });
  gif.add(picture([1, 2]), 8);
  gif.add(picture([1, 2]), 8);
  gif.add(picture([1, 3]), 8);
  assert.deepEqual(
    decode(gif.finish()).frames.map(({ delay }) => delay),
    [16, 8],
  );
});

test('zooming makes squares, and half transparent pixels mix with the background', () => {
  const gif = new GifWriter({ width: 2, height: 1, zoom: 2, background: 0xffffff });
  gif.add(picture([0x000000, 0xff0000], 128), 8);
  const { width, height, frames } = decode(gif.finish());
  assert.deepEqual([width, height], [4, 2]);
  const row = [0x7f7f7f, 0x7f7f7f, 0xff7f7f, 0xff7f7f];
  assert.deepEqual(frames[0]?.pixels, [...row, ...row]);
});

test('noise fills the table of codes many times and still comes back right', () => {
  // Any fixed sequence without short repeats will do.
  let seed = 7;
  const random = (): number => (seed = (seed * 48271) % 2147483647);
  const size = 200;
  const frame = (): number[] =>
    Array.from({ length: size * size }, () => (random() % 200) * 0x010101);
  const gif = new GifWriter({ width: size, height: size, zoom: 1, background: 0 });
  const pictures = [frame(), frame()];
  for (const colors of pictures) gif.add(picture(colors), 8);
  assert.deepEqual(
    decode(gif.finish()).frames.map(({ pixels }) => pixels),
    pictures,
  );
});

test('more colours than a GIF can hold become the closest ones', () => {
  const colors = Array.from({ length: 400 }, (_, i) => (i % 256) * 0x010000 + (i > 255 ? 1 : 0));
  const gif = new GifWriter({ width: 400, height: 1, zoom: 1, background: 0 });
  gif.add(picture(colors), 8);
  decode(gif.finish()).frames[0]?.pixels.forEach((color, i) => {
    assert.ok(Math.abs((color >> 16) - ((colors[i] ?? 0) >> 16)) <= 1, `pixel ${i}`);
  });
});
