/** Every sound is synthesised on the fly; the app ships no audio files. */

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

/** The air moving just before the crack. */
export function scheduleSwoosh(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  seconds: number,
): void {
  const air = noise(ctx, seconds + 0.05);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.4;
  band.frequency.setValueAtTime(350, at);
  band.frequency.exponentialRampToValueAtTime(2200, at + seconds);
  air
    .connect(band)
    .connect(envelope(ctx, at, seconds * 0.85, 0.28, 0.05))
    .connect(out);
  air.start(at);
  air.stop(at + seconds + 0.05);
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

const IDLE_SUSPEND_MS = 1500;

export class Sfx {
  muted = false;
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private suspendTimer = 0;

  swoosh(seconds: number): void {
    this.play((ctx, out) => scheduleSwoosh(ctx, out, ctx.currentTime, seconds));
  }

  crack(power: number): void {
    this.play((ctx, out) => scheduleCrack(ctx, out, ctx.currentTime, power));
  }

  done(): void {
    this.play((ctx, out) => {
      scheduleTap(ctx, out, ctx.currentTime + 0.02, 660, 0.16);
      scheduleTap(ctx, out, ctx.currentTime + 0.12, 990, 0.14);
    });
  }

  error(): void {
    this.play((ctx, out) => {
      scheduleTap(ctx, out, ctx.currentTime + 0.02, 220, 0.22);
      scheduleTap(ctx, out, ctx.currentTime + 0.14, 165, 0.22);
    });
  }

  private play(schedule: (ctx: AudioContext, out: AudioNode) => void): void {
    if (this.muted || document.hidden) return;
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
    const { ctx } = this;
    if (!this.out) {
      const master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
      this.out = master;
    }
    const { out } = this;
    // An audio device held open costs power, so let go of it between sounds.
    window.clearTimeout(this.suspendTimer);
    this.suspendTimer = window.setTimeout(() => void ctx.suspend(), IDLE_SUSPEND_MS);
    if (ctx.state === 'running') schedule(ctx, out);
    else void ctx.resume().then(() => schedule(ctx, out));
  }
}
