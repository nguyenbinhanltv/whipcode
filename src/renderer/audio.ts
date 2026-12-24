/** Every sound is synthesised on the fly; the app ships no audio files. */
import type { News, OverlaySettings, Sound, Volume, Weapon, Worker } from '../shared/types';
import type { Finisher } from './finishers';
import { Music } from './music';
import {
  VOICES,
  phraseSeconds,
  pickPhrase,
  scheduleSpeech,
  type Line,
  type Speaker,
} from './voice';

function noise(ctx: BaseAudioContext, seconds: number): AudioBufferSourceNode {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  return source;
}

/** A gain node that jumps to `peak` and decays to silence over `decay` seconds. */
function envelope(
  ctx: BaseAudioContext,
  at: number,
  attack: number,
  peak: number,
  decay: number,
): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  return gain;
}

/** Noise burst through a falling bandpass, over a fast pitch drop. `power` is 0..1. */
export function scheduleCrack(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  power: number,
): void {
  const burst = noise(ctx, 0.25);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 0.8;
  band.frequency.setValueAtTime(5200 + power * 1200, at);
  band.frequency.exponentialRampToValueAtTime(900, at + 0.1);
  burst
    .connect(band)
    .connect(envelope(ctx, at, 0.001, 1.6, 0.13))
    .connect(out);
  burst.start(at);
  burst.stop(at + 0.25);

  const snap = ctx.createOscillator();
  snap.type = 'triangle';
  snap.frequency.setValueAtTime(2100, at);
  snap.frequency.exponentialRampToValueAtTime(90, at + 0.07);
  snap.connect(envelope(ctx, at, 0.001, 0.7, 0.09)).connect(out);
  snap.start(at);
  snap.stop(at + 0.12);

  // A quiet slap-back gives the crack some room.
  const echo = noise(ctx, 0.12);
  const dull = ctx.createBiquadFilter();
  dull.type = 'bandpass';
  dull.frequency.value = 1500;
  echo
    .connect(dull)
    .connect(envelope(ctx, at + 0.085, 0.002, 0.22, 0.1))
    .connect(out);
  echo.start(at + 0.085);
  echo.stop(at + 0.205);
}

const SWOOSH_TAIL = 0.2;

/** The long lash flying: air rising towards the crack, then falling away behind it. */
export function scheduleSwoosh(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  seconds: number,
): void {
  const impact = at + seconds;
  const end = impact + SWOOSH_TAIL;
  const air = noise(ctx, end - at);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.4;
  band.frequency.setValueAtTime(260, at);
  band.frequency.exponentialRampToValueAtTime(2400, impact);
  band.frequency.exponentialRampToValueAtTime(420, end);
  const level = ctx.createGain();
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(0.32, impact - seconds * 0.1);
  level.gain.exponentialRampToValueAtTime(0.1, impact + 0.04);
  level.gain.exponentialRampToValueAtTime(0.0001, end);
  air.connect(band).connect(level).connect(out);
  air.start(at);
  air.stop(end);
}

/** A soft tap: a short sine blip with a little pitch fall. */
export function scheduleTap(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  frequency: number,
  peak: number,
): void {
  const tone = ctx.createOscillator();
  tone.type = 'sine';
  tone.frequency.setValueAtTime(frequency, at);
  tone.frequency.exponentialRampToValueAtTime(frequency * 0.8, at + 0.12);
  tone.connect(envelope(ctx, at, 0.004, peak, 0.14)).connect(out);
  tone.start(at);
  tone.stop(at + 0.18);
}

/** The bot jumping out of its chair: a squeak that shoots up and drops again. */
export function scheduleYelp(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  pitch: number,
): void {
  const tone = ctx.createOscillator();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(pitch * 1.4, at);
  tone.frequency.exponentialRampToValueAtTime(pitch * 3, at + 0.07);
  tone.frequency.exponentialRampToValueAtTime(pitch * 2, at + 0.17);
  tone.connect(envelope(ctx, at, 0.01, 0.55, 0.17)).connect(out);
  tone.start(at);
  tone.stop(at + 0.19);
}

/** A keyboard hitting its target: a thud, then keys raining down. */
export function scheduleClatter(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const thud = ctx.createOscillator();
  thud.frequency.setValueAtTime(190, at);
  thud.frequency.exponentialRampToValueAtTime(60, at + 0.1);
  thud.connect(envelope(ctx, at, 0.002, 0.8, 0.12)).connect(out);
  thud.start(at);
  thud.stop(at + 0.14);
  for (let i = 0; i < 9; i++) {
    const start = at + i * 0.022 + Math.random() * 0.012;
    const key = noise(ctx, 0.04);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 2.5;
    band.frequency.value = 1500 + Math.random() * 2600;
    key
      .connect(band)
      .connect(envelope(ctx, start, 0.001, 1.6 - i * 0.12, 0.03))
      .connect(out);
    key.start(start);
    key.stop(start + 0.04);
  }
}

/** A wet slap with a wobble after it. */
export function scheduleSlap(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const splat = noise(ctx, 0.2);
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.setValueAtTime(3200, at);
  dull.frequency.exponentialRampToValueAtTime(300, at + 0.12);
  splat
    .connect(dull)
    .connect(envelope(ctx, at, 0.001, 0.8, 0.13))
    .connect(out);
  splat.start(at);
  splat.stop(at + 0.2);
  const wobble = ctx.createOscillator();
  wobble.frequency.setValueAtTime(420, at + 0.02);
  for (let i = 1; i <= 4; i++) {
    wobble.frequency.linearRampToValueAtTime(i % 2 ? 180 : 330 - i * 30, at + 0.02 + i * 0.045);
  }
  wobble.connect(envelope(ctx, at + 0.02, 0.005, 0.35, 0.2)).connect(out);
  wobble.start(at + 0.02);
  wobble.stop(at + 0.24);
}

/** A plastic slipper: hollow, flat and over at once. */
export function scheduleSmack(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const slap = noise(ctx, 0.08);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.1;
  band.frequency.setValueAtTime(1900, at);
  band.frequency.exponentialRampToValueAtTime(650, at + 0.05);
  slap
    .connect(band)
    .connect(envelope(ctx, at, 0.001, 1.7, 0.06))
    .connect(out);
  slap.start(at);
  slap.stop(at + 0.08);
  const hollow = ctx.createOscillator();
  hollow.frequency.setValueAtTime(360, at);
  hollow.frequency.exponentialRampToValueAtTime(150, at + 0.08);
  hollow.connect(envelope(ctx, at, 0.002, 0.7, 0.09)).connect(out);
  hollow.start(at);
  hollow.stop(at + 0.11);
}

/** A thin stick through the air, and feathers that settle. */
export function scheduleSwish(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  for (const [start, from, to, peak, seconds] of [
    [0, 6200, 3400, 1.1, 0.05],
    [0.05, 3200, 1300, 0.3, 0.22],
  ] as const) {
    const air = noise(ctx, seconds + 0.02);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.6;
    band.frequency.setValueAtTime(from, at + start);
    band.frequency.exponentialRampToValueAtTime(to, at + start + seconds);
    air
      .connect(band)
      .connect(envelope(ctx, at + start, 0.002, peak, seconds))
      .connect(out);
    air.start(at + start);
    air.stop(at + start + seconds + 0.02);
  }
}

/** Wind from a fan, which swells and dies down. */
export function scheduleBreeze(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const air = noise(ctx, 0.6);
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.setValueAtTime(400, at);
  dull.frequency.exponentialRampToValueAtTime(1300, at + 0.15);
  dull.frequency.exponentialRampToValueAtTime(260, at + 0.55);
  air
    .connect(dull)
    .connect(envelope(ctx, at, 0.12, 0.6, 0.4))
    .connect(out);
  air.start(at);
  air.stop(at + 0.6);
}

/** A short, friendly meow. */
export function scheduleMeow(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const tone = ctx.createOscillator();
  tone.type = 'sawtooth';
  tone.frequency.setValueAtTime(620, at);
  tone.frequency.linearRampToValueAtTime(880, at + 0.1);
  tone.frequency.linearRampToValueAtTime(560, at + 0.34);
  // The mouth opens and closes again.
  const mouth = ctx.createBiquadFilter();
  mouth.type = 'bandpass';
  mouth.Q.value = 3;
  mouth.frequency.setValueAtTime(800, at);
  mouth.frequency.linearRampToValueAtTime(2100, at + 0.13);
  mouth.frequency.linearRampToValueAtTime(900, at + 0.34);
  tone
    .connect(mouth)
    .connect(envelope(ctx, at, 0.04, 0.8, 0.3))
    .connect(out);
  tone.start(at);
  tone.stop(at + 0.36);
}

/** A low rattle that comes and goes with each breath. */
export function schedulePurr(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  for (let breath = 0; breath < 3; breath++) {
    const start = at + breath * 0.62;
    const tone = ctx.createOscillator();
    tone.type = 'sawtooth';
    tone.frequency.value = breath % 2 === 0 ? 27 : 24;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 420;
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.0001, start);
    level.gain.linearRampToValueAtTime(0.5, start + 0.2);
    level.gain.linearRampToValueAtTime(0.0001, start + 0.55);
    tone.connect(dull).connect(level).connect(out);
    tone.start(start);
    tone.stop(start + 0.56);
  }
}

/** Lightning: a crack right here, and a roll of thunder that goes away. */
export function scheduleThunder(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  scheduleCrack(ctx, out, at, 1);
  const roll = noise(ctx, 1.4);
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.setValueAtTime(900, at);
  dull.frequency.exponentialRampToValueAtTime(90, at + 1.3);
  const level = ctx.createGain();
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(1.1, at + 0.05);
  level.gain.exponentialRampToValueAtTime(0.35, at + 0.3);
  level.gain.exponentialRampToValueAtTime(0.6, at + 0.5);
  level.gain.exponentialRampToValueAtTime(0.0001, at + 1.35);
  roll.connect(dull).connect(level).connect(out);
  roll.start(at);
  roll.stop(at + 1.4);
}

/** Something very heavy comes down. */
export function scheduleThud(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const drop = ctx.createOscillator();
  drop.frequency.setValueAtTime(130, at);
  drop.frequency.exponentialRampToValueAtTime(38, at + 0.25);
  drop.connect(envelope(ctx, at, 0.003, 1.4, 0.4)).connect(out);
  drop.start(at);
  drop.stop(at + 0.42);
  const wood = noise(ctx, 0.12);
  const band = ctx.createBiquadFilter();
  band.type = 'lowpass';
  band.frequency.value = 700;
  wood
    .connect(band)
    .connect(envelope(ctx, at, 0.001, 0.9, 0.1))
    .connect(out);
  wood.start(at);
  wood.stop(at + 0.12);
}

/** Being tickled: a run of quick little chirps. */
export function scheduleGiggle(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  pitch: number,
): void {
  for (let i = 0; i < 5; i++) {
    const start = at + i * 0.07;
    const tone = ctx.createOscillator();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(pitch * (i % 2 ? 2.1 : 2.5), start);
    tone.frequency.exponentialRampToValueAtTime(pitch * 1.7, start + 0.05);
    tone.connect(envelope(ctx, start, 0.004, 0.4, 0.05)).connect(out);
    tone.start(start);
    tone.stop(start + 0.06);
  }
}

/** One key: a tick of high noise, quiet enough to run for hours. */
export function scheduleKey(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const click = noise(ctx, 0.03);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.2;
  band.frequency.value = 2200 + Math.random() * 1400;
  click
    .connect(band)
    .connect(envelope(ctx, at, 0.001, 0.35, 0.02))
    .connect(out);
  click.start(at);
  click.stop(at + 0.03);
}

/** Mixes everything, evens out the peaks, and returns the volume knob that comes last. */
export function connectOutput(ctx: BaseAudioContext): { input: AudioNode; volume: GainNode } {
  const input = ctx.createGain();
  input.gain.value = 0.5;
  const volume = ctx.createGain();
  input.connect(ctx.createDynamicsCompressor()).connect(volume).connect(ctx.destination);
  return { input, volume };
}

const IDLE_SUSPEND_MS = 2000;

export const LOUDNESS: Record<Volume, number> = { low: 0.4, medium: 1, high: 2 };

/** Combo hits climb this scale, so any two neighbours sound good together. */
const PENTATONIC = [0, 2, 4, 7, 9];
const COMBO_ROOT = 523;
const COMBO_TOP_STEP = 9;
/** Semitones of the notes for whips on the beat. They fit every chord of the music. */
const GROOVE = [0, 4, 7, 9, 12, 9, 7, 4];

/** Sessions that report together ring once, not all at the same time. */
const CHIME_GAP_MS = 1000;
const YELP_GAP_MS = 350;

/** Not all the way to one side, which is unpleasant on headphones. */
const DEV_SIDE = -0.75;
const BOT_SIDE = 0.75;

/** Seconds from the start, frequency and loudness of each note. */
type Notes = readonly (readonly [at: number, frequency: number, peak: number])[];

const TUNES: Record<Exclude<Sound, 'none'>, Notes> = {
  // Two falling door-bell notes, twice.
  doorbell: [
    [0, 1175, 0.22],
    [0.11, 880, 0.22],
    [0.28, 1175, 0.22],
    [0.39, 880, 0.22],
  ],
  chime: [
    [0, 660, 0.16],
    [0.1, 990, 0.14],
  ],
  low: [
    [0, 220, 0.22],
    [0.12, 165, 0.22],
  ],
  harp: [
    [0, 523, 0.15],
    [0.06, 659, 0.15],
    [0.12, 784, 0.15],
    [0.18, 1047, 0.17],
  ],
  knock: [
    [0, 190, 0.5],
    [0.15, 180, 0.5],
    [0.3, 190, 0.5],
  ],
  bird: [
    [0, 2093, 0.09],
    [0.07, 2637, 0.1],
    [0.2, 2349, 0.09],
    [0.27, 2794, 0.1],
  ],
};

/** What the settings say about sound. */
type Audible = Pick<
  OverlaySettings,
  'muted' | 'quiet' | 'volume' | 'sounds' | 'voice' | 'typing' | 'music'
>;

export class Sfx {
  private settings: Audible = {
    muted: true,
    quiet: false,
    volume: 'medium',
    sounds: { question: 'doorbell', done: 'chime', error: 'low' },
    voice: false,
    typing: false,
    music: false,
  };
  /** How far left and right the characters sound, 0 (together) to 1 (one per speaker). */
  spread = 0;
  private ctx: AudioContext | null = null;
  private out: ReturnType<typeof connectOutput> | null = null;
  private suspendTimer = 0;
  private readonly music = new Music();
  private readonly lastPlayed = new Map<string, number>();

  configure(settings: Audible): void {
    this.settings = settings;
    this.applyVolume();
  }

  /** It travels with the lash, from the dev to the bot or the other way round. */
  swoosh(seconds: number, back = false): void {
    const from = back ? BOT_SIDE : DEV_SIDE;
    this.play((ctx, out) => scheduleSwoosh(ctx, out, ctx.currentTime, seconds), from, seconds);
  }

  /** A bot hits back, and this time it is the dev who squeaks. */
  payback(agent: Worker): void {
    this.play((ctx, out) => {
      scheduleCrack(ctx, out, ctx.currentTime, 0.4);
      scheduleYelp(ctx, out, ctx.currentTime + 0.06, VOICES.dev.pitch * 1.6);
    }, DEV_SIDE);
    this.play((ctx, out) => {
      scheduleGiggle(ctx, out, ctx.currentTime + 0.5, VOICES[agent].pitch);
    }, BOT_SIDE);
  }

  /** The weapon lands on the bot, which squeaks or giggles. `power` is 0..1. */
  hit(weapon: Weapon, power: number, agent: Worker): void {
    const { pitch } = VOICES[agent];
    this.play((ctx, out) => {
      const now = ctx.currentTime;
      if (weapon === 'whip') scheduleCrack(ctx, out, now, power);
      else if (weapon === 'keyboard') scheduleClatter(ctx, out, now);
      else if (weapon === 'fish') scheduleSlap(ctx, out, now);
      else if (weapon === 'slipper') scheduleSmack(ctx, out, now);
      else if (weapon === 'duster') scheduleSwish(ctx, out, now);
      else if (weapon === 'fan') scheduleBreeze(ctx, out, now);
    }, BOT_SIDE);
    if (this.tooSoon('yelp', YELP_GAP_MS)) return;
    this.play((ctx, out) => {
      if (weapon === 'feather' || weapon === 'fan') scheduleGiggle(ctx, out, ctx.currentTime, pitch);
      else scheduleYelp(ctx, out, ctx.currentTime + 0.06, pitch);
    }, BOT_SIDE);
  }

  /** One note per hit, higher every time. */
  combo(count: number): void {
    const step = Math.min(count - 2, COMBO_TOP_STEP);
    const octave = Math.floor(step / PENTATONIC.length);
    const semitones = octave * 12 + (PENTATONIC[step % PENTATONIC.length] ?? 0);
    const frequency = COMBO_ROOT * 2 ** (semitones / 12);
    this.play((ctx, out) => scheduleTap(ctx, out, ctx.currentTime + 0.05, frequency, 0.3));
  }

  /** The end of a long combo. */
  finish(kind: Finisher): void {
    const schedule = kind === 'lightning' ? scheduleThunder : scheduleThud;
    this.play((ctx, out) => schedule(ctx, out, ctx.currentTime), BOT_SIDE);
  }

  /** Seconds from the nearest beat of the music, or null while there is none. */
  get offBeat(): number | null {
    return this.music.offBeat;
  }

  /** On the beat, so it gets a note that goes with the music. */
  groove(count: number): void {
    const step = GROOVE[(count - 1) % GROOVE.length] ?? 0;
    const frequency = COMBO_ROOT * 2 ** (step / 12);
    this.play((ctx, out) => {
      scheduleTap(ctx, out, ctx.currentTime, frequency, 0.26);
      scheduleTap(ctx, out, ctx.currentTime + 0.02, frequency * 2, 0.1);
    }, DEV_SIDE);
  }

  /** Something in the office works again. */
  fixed(): void {
    this.play((ctx, out) => {
      [659, 880].forEach((frequency, i) => {
        scheduleTap(ctx, out, ctx.currentTime + 0.05 + i * 0.1, frequency, 0.2);
      });
    }, BOT_SIDE);
  }

  overclock(): void {
    this.play((ctx, out) => {
      [523, 659, 784, 1047, 1319, 1568].forEach((frequency, i) => {
        scheduleTap(ctx, out, ctx.currentTime + 0.08 + i * 0.055, frequency, 0.2);
      });
    });
  }

  /** Someone needs you, a turn is over, or something failed. `softly` plays the first note only. */
  news(news: News, softly = false): void {
    if (this.tooSoon(news, CHIME_GAP_MS)) return;
    this.tune(this.settings.sounds[news], softly);
  }

  tune(sound: Sound, softly = false): void {
    if (sound === 'none') return;
    const notes = softly ? TUNES[sound].slice(0, 1) : TUNES[sound];
    this.play((ctx, out) => {
      for (const [at, frequency, peak] of notes) {
        scheduleTap(ctx, out, ctx.currentTime + 0.02 + at, frequency, softly ? peak * 0.75 : peak);
      }
    });
  }

  /** An achievement: a short rising chord. */
  unlock(): void {
    this.play((ctx, out) => {
      [784, 988, 1175, 1568].forEach((frequency, i) => {
        scheduleTap(ctx, out, ctx.currentTime + 0.35 + i * 0.09, frequency, 0.2);
      });
    });
  }

  /** The deadline is here: the beeps of a cheap alarm clock. */
  alarm(): void {
    this.play((ctx, out) => {
      for (let round = 0; round < 4; round++) {
        for (let beep = 0; beep < 4; beep++) {
          const at = ctx.currentTime + 0.02 + round * 0.75 + beep * 0.11;
          scheduleTap(ctx, out, at, 1976, 0.24);
        }
      }
    });
  }

  /** The first line of the song everybody knows. */
  birthday(): void {
    this.play((ctx, out) => {
      for (const [at, frequency] of [
        [0, 392],
        [0.18, 392],
        [0.36, 440],
        [0.72, 392],
        [1.08, 523],
        [1.44, 494],
      ] as const) {
        scheduleTap(ctx, out, ctx.currentTime + 0.1 + at, frequency, 0.2);
      }
    });
  }

  purr(): void {
    this.play((ctx, out) => {
      scheduleMeow(ctx, out, ctx.currentTime);
      schedulePurr(ctx, out, ctx.currentTime + 0.4);
    }, BOT_SIDE);
  }

  /** Music starts and stops with the work. Call as often as you like. */
  accompany(busy: boolean): void {
    const wanted = busy && this.settings.music && !this.silent;
    if (wanted === this.music.playing) return;
    if (wanted) this.play((ctx, out) => this.music.start(ctx, out));
    else this.rest(this.music.stop() * 1000);
  }

  key(): void {
    if (!this.settings.typing) return;
    this.play((ctx, out) => scheduleKey(ctx, out, ctx.currentTime), BOT_SIDE);
  }

  /** Says a line and returns its length in seconds, 0 when nobody can hear it. */
  speak(speaker: Speaker, line: Line): number {
    if (this.silent || !this.settings.voice) return 0;
    const phrase = pickPhrase(line);
    this.play(
      (ctx, out) => scheduleSpeech(ctx, out, ctx.currentTime, speaker, phrase),
      speaker === 'dev' ? DEV_SIDE : BOT_SIDE,
    );
    return phraseSeconds(phrase);
  }

  private get silent(): boolean {
    return this.settings.muted || this.settings.quiet || document.hidden;
  }

  private tooSoon(name: string, gap: number): boolean {
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) ?? Number.NEGATIVE_INFINITY) < gap) return true;
    this.lastPlayed.set(name, now);
    return false;
  }

  /** Muting works on the knob too, so it also cuts off what is already playing. */
  private applyVolume(): void {
    const { muted, quiet, volume } = this.settings;
    if (this.out) this.out.volume.gain.value = muted || quiet ? 0 : LOUDNESS[volume];
  }

  /** An audio device held open costs power, so let go of it between sounds. */
  private rest(after = 0): void {
    window.clearTimeout(this.suspendTimer);
    this.suspendTimer = window.setTimeout(() => {
      if (!this.music.playing) void this.ctx?.suspend();
    }, IDLE_SUSPEND_MS + after);
  }

  /** `side` is -1 (left) to 1 (right). With `crossing`, it moves to the other side in that time. */
  private play(
    schedule: (ctx: AudioContext, out: AudioNode) => void,
    side = 0,
    crossing = 0,
  ): void {
    if (this.silent) return;
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
    const { ctx } = this;
    if (!this.out) {
      this.out = connectOutput(ctx);
      this.applyVolume();
    }
    const { input } = this.out;
    this.rest();
    const start = (): void => {
      if (side === 0 || this.spread === 0) return schedule(ctx, input);
      const panner = ctx.createStereoPanner();
      const from = side * this.spread;
      panner.pan.setValueAtTime(from, ctx.currentTime);
      if (crossing > 0) panner.pan.linearRampToValueAtTime(-from, ctx.currentTime + crossing);
      panner.connect(input);
      schedule(ctx, panner);
    };
    if (ctx.state === 'running') start();
    else void ctx.resume().then(start);
  }
}
