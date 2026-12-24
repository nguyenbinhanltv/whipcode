/** Background music, made up as it goes along. Like every other sound, it is synthesised. */

const TEMPO = 84;
/** Two steps make a beat. */
export const STEP = 60 / TEMPO / 2;
const BEAT = STEP * 2;
const STEPS_PER_BAR = 8;
/** How far ahead notes are handed to the audio thread, and how often to look. */
const AHEAD = 0.7;
const LOOK_MS = 250;
const FADE_IN = 1.5;
const FADE_OUT = 1.2;

/** Four bars that go round and round: chords as semitones above the C below middle C. */
const CHORDS = [
  [5, 9, 12, 16],
  [4, 7, 11, 14],
  [2, 5, 9, 12],
  [0, 4, 7, 11],
] as const;
/** The tune only uses notes that fit all of the chords. */
const SCALE = [12, 14, 16, 19, 21, 24, 26] as const;
const BASS = [1, 0, 0, 1, 0, 0, 1, 0];
const ARPEGGIO = [0, 2, 1, 3, 2, 1, 3, 2];

const hertz = (semitones: number): number => 130.81 * 2 ** (semitones / 12);

function note(
  ctx: BaseAudioContext,
  out: AudioNode,
  wave: OscillatorType,
  frequency: number,
  at: number,
  seconds: number,
  peak: number,
): void {
  const tone = ctx.createOscillator();
  tone.type = wave;
  tone.frequency.value = frequency;
  const level = ctx.createGain();
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(peak, at + 0.012);
  level.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  tone.connect(level).connect(out);
  tone.start(at);
  tone.stop(at + seconds + 0.02);
}

function brush(ctx: BaseAudioContext, out: AudioNode, at: number, peak: number): void {
  const length = 0.05;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 6000;
  const level = ctx.createGain();
  level.gain.value = peak;
  source.connect(high).connect(level).connect(out);
  source.start(at);
}

/** Where the tune is right now, so that it walks instead of jumping about. */
export interface Tune {
  place: number;
}

/** One step of the piece. `step` counts from its start. */
export function scheduleStep(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  step: number,
  tune: Tune,
  random = Math.random,
): void {
  const bar = Math.floor(step / STEPS_PER_BAR);
  const beat = step % STEPS_PER_BAR;
  const chord = CHORDS[bar % CHORDS.length] ?? CHORDS[0];
  if (BASS[beat]) note(ctx, out, 'triangle', hertz(chord[0] - 12), at, STEP * 2.4, 0.16);
  note(ctx, out, 'square', hertz(chord[ARPEGGIO[beat] ?? 0] ?? 0), at, STEP * 1.3, 0.016);
  if (beat % 2 === 1) brush(ctx, out, at, 0.05);
  if (beat === 0 || beat === 5) {
    const drum = ctx.createOscillator();
    drum.frequency.setValueAtTime(110, at);
    drum.frequency.exponentialRampToValueAtTime(42, at + 0.09);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.2, at);
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    drum.connect(level).connect(out);
    drum.start(at);
    drum.stop(at + 0.14);
  }
  // The tune rests in every fourth bar, and leaves out most steps in the others.
  if (bar % 4 === 3 || random() > (beat % 2 === 0 ? 0.5 : 0.18)) return;
  tune.place = Math.min(SCALE.length - 1, Math.max(0, tune.place + Math.round(random() * 4 - 2)));
  note(ctx, out, 'sine', hertz(SCALE[tune.place] ?? 12), at, STEP * 3, 0.075);
}

/** Plays until it is told to stop. */
export class Music {
  private timer = 0;
  private level: GainNode | null = null;
  private step = 0;
  private next = 0;
  /** When the first step was, on the clock of the audio context. */
  private origin = 0;
  private readonly tune: Tune = { place: 2 };

  get playing(): boolean {
    return this.level !== null;
  }

  /** Seconds from the nearest beat you hear, negative just before it, or null without music. */
  get offBeat(): number | null {
    if (!this.level) return null;
    const ctx = this.level.context as AudioContext;
    // What is scheduled for now takes a moment to get out of the speakers.
    const heard = ctx.currentTime - (ctx.outputLatency || 0) - this.origin;
    return heard < 0 ? null : heard - Math.round(heard / BEAT) * BEAT;
  }

  start(ctx: AudioContext, out: AudioNode): void {
    if (this.level) return;
    const level = ctx.createGain();
    level.gain.setValueAtTime(0, ctx.currentTime);
    level.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE_IN);
    level.connect(out);
    this.level = level;
    this.step = 0;
    this.next = this.origin = ctx.currentTime + 0.05;
    const look = (): void => {
      // After a hiccup, go on from here instead of catching up all at once.
      if (this.next < ctx.currentTime) {
        this.next = ctx.currentTime + 0.05;
        this.origin = this.next - this.step * STEP;
      }
      for (; this.next < ctx.currentTime + AHEAD; this.next += STEP) {
        scheduleStep(ctx, level, this.next, this.step, this.tune);
        this.step += 1;
      }
    };
    look();
    this.timer = window.setInterval(look, LOOK_MS);
  }

  /** Fades out, and returns how many seconds that takes. */
  stop(): number {
    const { level } = this;
    if (!level) return 0;
    window.clearInterval(this.timer);
    this.level = null;
    const now = level.context.currentTime;
    level.gain.cancelScheduledValues(now);
    level.gain.setValueAtTime(level.gain.value, now);
    level.gain.linearRampToValueAtTime(0, now + FADE_OUT);
    window.setTimeout(() => level.disconnect(), FADE_OUT * 1000 + 100);
    return FADE_OUT;
  }
}
