import { GifWriter } from './gif';

const KEPT_MS = 6000;
/** GIFs count in hundredths of a second. */
const FRAME_CS = 8;
/** Wider pictures than this are awkward to share, so those are not enlarged. */
const MAX_WIDTH = 2000;
/** The colour of the wall behind the scene, by day and by night. */
const DAY = 0xc8d4dc;
const NIGHT = 0x2a3a4a;

interface Frame {
  image: ImageData;
  at: number;
}

/** Remembers the last seconds of the scene, to save them as a GIF. */
export class Replay {
  private frames: Frame[] = [];

  /** Call after drawing. `now` is in milliseconds. */
  capture(ctx: CanvasRenderingContext2D, now: number): void {
    const last = this.frames.at(-1);
    if (last && now - last.at < FRAME_CS * 10 - 4) return;
    const { width, height } = ctx.canvas;
    if (last && last.image.width !== width) this.frames = [];
    this.frames.push({ image: ctx.getImageData(0, 0, width, height), at: now });
    while (now - (this.frames[0]?.at ?? now) > KEPT_MS) this.frames.shift();
  }

  async save(dark: boolean): Promise<Uint8Array | null> {
    const frames = [...this.frames];
    const first = frames[0]?.image;
    if (!first || frames.length < 2) return null;
    const { width, height } = first;
    const gif = new GifWriter({
      width,
      height,
      zoom: width * 2 <= MAX_WIDTH ? 2 : 1,
      background: dark ? NIGHT : DAY,
    });
    for (const [i, { image, at }] of frames.entries()) {
      const until = frames[i + 1]?.at ?? at + FRAME_CS * 10;
      // A hidden overlay leaves gaps, which nobody wants to watch.
      gif.add(image.data, Math.min(50, Math.max(2, Math.round((until - at) / 10))));
      // Let the scene go on in between. While it is hidden, a timer takes a second.
      if (!document.hidden) await new Promise((resolve) => window.setTimeout(resolve));
    }
    return gif.finish();
  }
}
