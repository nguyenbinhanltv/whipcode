import type { Worker } from '../shared/types';

/** Characters talk in beeps, one per syllable, like in old role-playing games. */
export type Speaker = 'dev' | Worker;
export type Line = 'bark' | 'reply' | 'cheer' | 'ask' | 'refuse' | 'thanks';

/** Semitones above the speaker's pitch at the start and end of a beep, and its seconds. */
type Syllable = readonly [from: number, to: number, seconds: number];
/** A bare number is a pause in seconds. */
export type Phrase = readonly (Syllable | number)[];

interface Voice {
  /** In hertz. */
  pitch: number;
  wave: OscillatorType;
  /** Evens out how loud the wave shapes sound next to each other. */
  gain: number;
}

export const VOICES: Record<Speaker, Voice> = {
  dev: { pitch: 175, wave: 'sawtooth', gain: 0.2 },
  claude: { pitch: 494, wave: 'triangle', gain: 0.15 },
  codex: { pitch: 392, wave: 'square', gain: 0.09 },
  grok: { pitch: 294, wave: 'sawtooth', gain: 0.15 },
  antigravity: { pitch: 622, wave: 'sine', gain: 0.115 },
  cursor: { pitch: 349, wave: 'triangle', gain: 0.16 },
  copilot: { pitch: 554, wave: 'square', gain: 0.08 },
  opencode: { pitch: 262, wave: 'triangle', gain: 0.18 },
  other: { pitch: 440, wave: 'sine', gain: 0.13 },
};

/** The melodies follow the tones of the Vietnamese lines next to them. */
const PHRASES: Record<Line, readonly Phrase[]> = {
  bark: [
    // "Nhanh lên!"
    [
      [2, 2, 0.07],
      [5, 7, 0.12],
    ],
    // "Làm đi!"
    [
      [2, -2, 0.08],
      [6, 6, 0.12],
    ],
    // "Lẹ lẹ lẹ!"
    [
      [4, 0, 0.06],
      [5, 1, 0.06],
      [7, 2, 0.08],
    ],
  ],
  reply: [
    // "Dạ dạ!"
    [
      [4, 0, 0.07],
      [4, -1, 0.09],
    ],
    // "Dạ sếp!"
    [
      [3, 0, 0.08],
      [5, 9, 0.1],
    ],
    // "Làm liền, làm liền!"
    [
      [2, 0, 0.06],
      [1, -2, 0.06],
      0.03,
      [4, 2, 0.06],
      [3, -1, 0.08],
    ],
  ],
  cheer: [
    // "Xong rồi sếp!"
    [[4, 4, 0.09], [1, -1, 0.09], 0.02, [7, 12, 0.16]],
    // "Xong hết rồi nha!"
    [
      [4, 4, 0.08],
      [6, 10, 0.08],
      [3, 1, 0.08],
      [9, 9, 0.18],
    ],
  ],
  ask: [
    // "Sếp ơi, duyệt đi?"
    [[4, 9, 0.09], [6, 6, 0.14], 0.09, [3, 0, 0.09], [7, 12, 0.18]],
    // "Sếp ơi? Sếp ơi?"
    [[4, 9, 0.08], [7, 9, 0.13], 0.12, [6, 11, 0.08], [9, 12, 0.16]],
  ],
  refuse: [
    // "Không làm nữa!"
    [
      [3, 3, 0.09],
      [1, -3, 0.1],
      [2, 8, 0.2],
    ],
    // "Nghỉ! Nghỉ!"
    [[1, 5, 0.12], 0.06, [1, 6, 0.16]],
  ],
  thanks: [
    // "Cảm ơn sếp!"
    [
      [2, 5, 0.09],
      [4, 4, 0.1],
      [7, 12, 0.18],
    ],
  ],
};

const SYLLABLE_GAP = 0.02;
const FADE_IN = 0.006;
const FADE_OUT = 0.025;

export function pickPhrase(line: Line, random = Math.random): Phrase {
  const options = PHRASES[line];
  return options[Math.floor(random() * options.length)] ?? [];
}

export function phraseSeconds(phrase: Phrase): number {
  return phrase.reduce<number>(
    (sum, part) => sum + (typeof part === 'number' ? part : part[2] + SYLLABLE_GAP),
    0,
  );
}

export function scheduleSpeech(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  speaker: Speaker,
  phrase: Phrase,
): void {
  const { pitch, wave, gain } = VOICES[speaker];
  // Nobody says the same thing twice in exactly the same pitch.
  const mood = Math.random() * 1.6 - 0.8;
  let start = at;
  for (const part of phrase) {
    if (typeof part === 'number') {
      start += part;
      continue;
    }
    const [from, to, seconds] = part;
    const end = start + seconds;
    const hertz = (semitones: number): number => pitch * 2 ** ((semitones + mood) / 12);

    const tone = ctx.createOscillator();
    tone.type = wave;
    tone.frequency.setValueAtTime(hertz(from), start);
    tone.frequency.exponentialRampToValueAtTime(hertz(to), end);

    // Opening and closing the filter like a mouth turns a plain beep into a "wa".
    const mouth = ctx.createBiquadFilter();
    mouth.type = 'lowpass';
    mouth.Q.value = 4;
    mouth.frequency.setValueAtTime(pitch * 1.6, start);
    mouth.frequency.linearRampToValueAtTime(pitch * 6, start + seconds * 0.4);
    mouth.frequency.linearRampToValueAtTime(pitch * 2.5, end);

    const level = ctx.createGain();
    level.gain.setValueAtTime(0, start);
    level.gain.linearRampToValueAtTime(gain, start + FADE_IN);
    level.gain.setValueAtTime(gain, end - FADE_OUT);
    level.gain.linearRampToValueAtTime(0, end);

    tone.connect(mouth).connect(level).connect(out);
    tone.start(start);
    tone.stop(end);
    start = end + SYLLABLE_GAP;
  }
}
