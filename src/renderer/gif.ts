/** Longest code in a GIF, in bits. */
const MAX_BITS = 12;
const MAX_CODES = 1 << MAX_BITS;
const COLORS = 256;
/** This colour number means that the pixel stays as it was. */
const UNCHANGED = COLORS - 1;

class Bytes {
  private data = new Uint8Array(1 << 16);
  private length = 0;

  push(...values: number[]): void {
    for (const value of values) this.add(value);
  }

  add(value: number): void {
    if (this.length === this.data.length) {
      const bigger = new Uint8Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data[this.length++] = value;
  }

  word(value: number): void {
    this.push(value & 0xff, (value >> 8) & 0xff);
  }

  text(value: string): void {
    for (let i = 0; i < value.length; i++) this.add(value.charCodeAt(i));
  }

  result(): Uint8Array {
    return this.data.slice(0, this.length);
  }
}

export interface GifOptions {
  width: number;
  height: number;
  /** Every pixel becomes a square of this many pixels. */
  zoom: number;
  /** Shows through where a frame is transparent, as 0xRRGGBB. */
  background: number;
}

/** Writes an endless animated GIF, frame by frame. Each frame holds only what has changed. */
export class GifWriter {
  private readonly out = new Bytes();
  private readonly palette: number[] = [];
  private readonly numbers = new Map<number, number>();
  private readonly codes = new Int16Array(MAX_CODES * COLORS);
  private shown: Uint8Array | null = null;
  private readonly frames: { pixels: Uint8Array; delay: number }[] = [];

  constructor(private readonly options: GifOptions) {}

  /** `rgba` as from `getImageData`, shown for `delay` hundredths of a second. */
  add(rgba: Uint8ClampedArray, delay: number): void {
    const { width, height } = this.options;
    const pixels = new Uint8Array(width * height);
    let last = -1;
    let number = 0;
    for (let i = 0, at = 0; i < pixels.length; i++, at += 4) {
      const color = this.flatten(rgba, at);
      if (color !== last) {
        last = color;
        number = this.numberOf(color);
      }
      pixels[i] = number;
    }
    const before = this.frames.at(-1);
    if (before && this.shown && pixels.every((value, i) => value === this.shown?.[i])) {
      before.delay += delay;
      return;
    }
    this.frames.push({ pixels, delay });
    this.shown = pixels;
  }

  finish(): Uint8Array {
    const { out, options } = this;
    out.text('GIF89a');
    out.word(options.width * options.zoom);
    out.word(options.height * options.zoom);
    out.push(0xf7, 0, 0); // a table of 256 colours for all frames
    for (let i = 0; i < COLORS; i++) {
      const color = this.palette[i] ?? 0;
      out.push(color >> 16, (color >> 8) & 0xff, color & 0xff);
    }
    out.push(0x21, 0xff, 11);
    out.text('NETSCAPE2.0');
    out.push(3, 1, 0, 0, 0); // repeat forever
    let before: Uint8Array | null = null;
    for (const { pixels, delay } of this.frames) {
      this.writeFrame(pixels, before, delay);
      before = pixels;
    }
    out.add(0x3b);
    return out.result();
  }

  /** The colour of a pixel in front of the background. */
  private flatten(rgba: Uint8ClampedArray, at: number): number {
    const { background } = this.options;
    const alpha = rgba[at + 3] ?? 0;
    if (alpha === 0) return background;
    const mix = (value: number, shift: number): number =>
      Math.round((value * alpha + ((background >> shift) & 0xff) * (255 - alpha)) / 255);
    return (mix(rgba[at] ?? 0, 16) << 16) | (mix(rgba[at + 1] ?? 0, 8) << 8) | mix(rgba[at + 2] ?? 0, 0);
  }

  /** Its place in the table. A full table answers with the closest colour. */
  private numberOf(color: number): number {
    const known = this.numbers.get(color);
    if (known !== undefined) return known;
    let number = this.palette.length;
    if (number < UNCHANGED) {
      this.palette.push(color);
    } else {
      let least = Number.POSITIVE_INFINITY;
      this.palette.forEach((other, i) => {
        const distance = [16, 8, 0].reduce(
          (sum, shift) => sum + (((color >> shift) & 0xff) - ((other >> shift) & 0xff)) ** 2,
          0,
        );
        if (distance < least) [least, number] = [distance, i];
      });
    }
    this.numbers.set(color, number);
    return number;
  }

  private writeFrame(pixels: Uint8Array, before: Uint8Array | null, delay: number): void {
    const { out } = this;
    const { width, height, zoom } = this.options;
    let [left, top, right, bottom] = before ? [width, height, 0, 0] : [0, 0, width, height];
    if (before) {
      for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i++) {
          if (pixels[i] === before[i]) continue;
          left = Math.min(left, x);
          right = Math.max(right, x + 1);
          top = Math.min(top, y);
          bottom = y + 1;
        }
      }
    }
    out.push(0x21, 0xf9, 4, 0x05); // keep this frame, and one colour means unchanged
    out.word(delay);
    out.push(UNCHANGED, 0);
    out.add(0x2c);
    for (const value of [left, top, right - left, bottom - top]) out.word(value * zoom);
    out.push(0, 8);

    const row = new Uint8Array((right - left) * zoom);
    const compress = this.compressor();
    for (let y = top; y < bottom; y++) {
      for (let x = left, at = 0; x < right; x++) {
        const i = y * width + x;
        const number = pixels[i] ?? 0;
        const value = before && before[i] === number ? UNCHANGED : number;
        for (let n = 0; n < zoom; n++) row[at++] = value;
      }
      for (let n = 0; n < zoom; n++) compress.row(row);
    }
    compress.end();
  }

  /** LZW as in the GIF specification, in blocks of up to 255 bytes. */
  private compressor(): { row(values: Uint8Array): void; end(): void } {
    const { out, codes } = this;
    const clear = COLORS;
    let next = 0;
    let bits = 0;
    let buffer = 0;
    let filled = 0;
    const block: number[] = [];
    const flush = (): void => {
      out.add(block.length);
      for (const value of block) out.add(value);
      block.length = 0;
    };
    const emit = (code: number): void => {
      buffer |= code << filled;
      filled += bits;
      while (filled >= 8) {
        block.push(buffer & 0xff);
        if (block.length === 255) flush();
        buffer >>>= 8;
        filled -= 8;
      }
    };
    const restart = (): void => {
      codes.fill(0);
      next = clear + 2;
      bits = 9;
    };
    restart();
    emit(clear);
    let prefix = -1;
    return {
      row: (values) => {
        for (const value of values) {
          if (prefix < 0) {
            prefix = value;
            continue;
          }
          const slot = prefix * COLORS + value;
          const known = codes[slot] ?? 0;
          if (known > 0) {
            prefix = known;
            continue;
          }
          emit(prefix);
          prefix = value;
          if (next === MAX_CODES) {
            emit(clear);
            restart();
            continue;
          }
          codes[slot] = next;
          // The reader is one code behind, so it switches to longer codes one later.
          if (next === 1 << bits) bits++;
          next++;
        }
      },
      end: () => {
        if (prefix >= 0) emit(prefix);
        emit(clear + 1);
        if (filled > 0) block.push(buffer & 0xff);
        if (block.length > 0) flush();
        out.add(0);
      },
    };
  }
}
