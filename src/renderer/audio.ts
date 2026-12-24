/** Every sound is synthesised on the fly; the app ships no audio files. */
import type { Agent, SoundSettings, Volume } from '../shared/types';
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

/** Sessions that report together ring once, not all at the same time. */
const CHIME_GAP_MS = 1000;
const YELP_GAP_MS = 350;

export class Sfx {
  private settings: SoundSettings = { muted: true, volume: 'medium', voice: false, typing: false };
  private ctx: AudioContext | null = null;
  private out: ReturnType<typeof connectOutput> | null = null;
  private suspendTimer = 0;
  private readonly lastPlayed = new Map<string, number>();

  configure(settings: SoundSettings): void {
    this.settings = settings;
    this.applyVolume();
  }

  swoosh(seconds: number): void {
    this.play((ctx, out) => scheduleSwoosh(ctx, out, ctx.currentTime, seconds));
  }

  /** `power` is 0..1. */
  crack(power: number): void {
    this.play((ctx, out) => scheduleCrack(ctx, out, ctx.currentTime, power));
  }

  yelp(agent: Agent): void {
    if (this.tooSoon('yelp', YELP_GAP_MS)) return;
    this.play((ctx, out) => scheduleYelp(ctx, out, ctx.currentTime + 0.06, VOICES[agent].pitch));
  }

  /** One note per hit, higher every time. */
  combo(count: number): void {
    const step = Math.min(count - 2, COMBO_TOP_STEP);
    const octave = Math.floor(step / PENTATONIC.length);
    const semitones = octave * 12 + (PENTATONIC[step % PENTATONIC.length] ?? 0);
    const frequency = COMBO_ROOT * 2 ** (semitones / 12);
    this.play((ctx, out) => scheduleTap(ctx, out, ctx.currentTime + 0.05, frequency, 0.3));
  }

  overclock(): void {
    this.play((ctx, out) => {
      [523, 659, 784, 1047, 1319, 1568].forEach((frequency, i) => {
        scheduleTap(ctx, out, ctx.currentTime + 0.08 + i * 0.055, frequency, 0.2);
      });
    });
  }

  /** Someone needs you: two falling door-bell notes, twice. */
  ask(): void {
    if (this.tooSoon('ask', CHIME_GAP_MS)) return;
    this.play((ctx, out) => {
      for (const at of [0.02, 0.3]) {
        scheduleTap(ctx, out, ctx.currentTime + at, 1175, 0.22);
        scheduleTap(ctx, out, ctx.currentTime + at + 0.11, 880, 0.22);
      }
    });
  }

  done(): void {
    if (this.tooSoon('done', CHIME_GAP_MS)) return;
    this.play((ctx, out) => {
      scheduleTap(ctx, out, ctx.currentTime + 0.02, 660, 0.16);
      scheduleTap(ctx, out, ctx.currentTime + 0.12, 990, 0.14);
    });
  }

  error(): void {
    if (this.tooSoon('error', CHIME_GAP_MS)) return;
    this.play((ctx, out) => {
      scheduleTap(ctx, out, ctx.currentTime + 0.02, 220, 0.22);
      scheduleTap(ctx, out, ctx.currentTime + 0.14, 165, 0.22);
    });
  }

  key(): void {
    if (this.settings.typing) this.play((ctx, out) => scheduleKey(ctx, out, ctx.currentTime));
  }

  /** Says a line and returns its length in seconds, 0 when nobody can hear it. */
  speak(speaker: Speaker, line: Line): number {
    if (this.silent || !this.settings.voice) return 0;
    const phrase = pickPhrase(line);
    this.play((ctx, out) => scheduleSpeech(ctx, out, ctx.currentTime, speaker, phrase));
    return phraseSeconds(phrase);
  }

  private get silent(): boolean {
    return this.settings.muted || document.hidden;
  }

  private tooSoon(name: string, gap: number): boolean {
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) ?? Number.NEGATIVE_INFINITY) < gap) return true;
    this.lastPlayed.set(name, now);
    return false;
  }

  /** Muting works on the knob too, so it also cuts off what is already playing. */
  private applyVolume(): void {
    const { muted, volume } = this.settings;
    if (this.out) this.out.volume.gain.value = muted ? 0 : LOUDNESS[volume];
  }

  private play(schedule: (ctx: AudioContext, out: AudioNode) => void): void {
    if (this.silent) return;
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
    const { ctx } = this;
    if (!this.out) {
      this.out = connectOutput(ctx);
      this.applyVolume();
    }
    const { input } = this.out;
    // An audio device held open costs power, so let go of it between sounds.
    window.clearTimeout(this.suspendTimer);
    this.suspendTimer = window.setTimeout(() => void ctx.suspend(), IDLE_SUSPEND_MS);
    if (ctx.state === 'running') schedule(ctx, input);
    else void ctx.resume().then(() => schedule(ctx, input));
  }
}
