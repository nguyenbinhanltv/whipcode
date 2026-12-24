import type { Activity, Cache, Mode, Problem, PullRequest, TaskCount, Weapon } from '../shared/types';
import type { AgentStatus } from './agents';
import { drawOutlinedText, drawSmallText, smallTextWidth } from './font';
import { BOT_COLORS } from './bot-art';
import { GROUND, INK, box, type Ctx } from './stage';

/** Small things around the characters. Like them, all of it is drawn in code. */


export type Bitmap = readonly string[];
type Palette = Record<string, string>;

/** A bitmap turned by quarter turns, so its pixels stay square. */
function turned(rows: Bitmap, quarters: number): Bitmap {
  let result = rows;
  for (let i = 0; i < ((quarters % 4) + 4) % 4; i++) {
    const source = result;
    result = Array.from({ length: source[0]?.length ?? 0 }, (_, x) =>
      Array.from({ length: source.length }, (_, y) => source[source.length - 1 - y]?.[x] ?? '.').join(''),
    );
  }
  return result;
}

export const mirrored = (rows: Bitmap): Bitmap => rows.map((row) => [...row].reverse().join(''));

/** Plots a bitmap centred on a point, with a dark edge that shows on any wallpaper. */
export function plot(ctx: Ctx, rows: Bitmap, palette: Palette, cx: number, cy: number): void {
  const left = Math.round(cx - (rows[0]?.length ?? 0) / 2);
  const top = Math.round(cy - rows.length / 2);
  for (const edge of [true, false]) {
    rows.forEach((row, dy) => {
      [...row].forEach((key, dx) => {
        const color = palette[key];
        if (!color) return;
        if (edge) {
          box(ctx, left + dx - 1, top + dy, 3, 1, INK);
          box(ctx, left + dx, top + dy - 1, 1, 3, INK);
        } else {
          box(ctx, left + dx, top + dy, 1, 1, color);
        }
      });
    });
  }
}

// -- Weapons -------------------------------------------------------------------

type Thrown = Exclude<Weapon, 'whip'>;

const WEAPON_ART: Record<Thrown, { rows: Bitmap; palette: Palette }> = {
  feather: {
    rows: [
      '...........www...',
      '.......wwwwwwww..',
      '....wwwwwwqwwwww.',
      '..wwwwqqqqwwwww..',
      'qqqqqqwwwwwww....',
      '....wwwwwww......',
    ],
    palette: { w: '#fff8f0', q: '#c9a3d8' },
  },
  keyboard: {
    rows: [
      'gggggggggggggggggg',
      'gkgkgkgkgkgkgkgkrg',
      'gggggggggggggggggg',
      'gkgkgkgkgkgkgkgkgg',
      'gggggggggggggggggg',
      'ggkgkkkkkkkkkgkggg',
      'gggggggggggggggggg',
    ],
    palette: { g: '#5a6078', k: '#d8dcea', r: '#ff6b4a' },
  },
  fish: {
    rows: [
      '......bbbbb......',
      'b...bbbbbbbbbb...',
      'bb.bbbbbbbbbbbbb.',
      '.bbbbbbbbbbbbewbb',
      'bb.sssssssssssss.',
      'b...ssssssssss...',
      '......sssss......',
    ],
    palette: { b: '#5b8fb9', s: '#d5e6f0', e: '#2b2130', w: '#ffffff' },
  },
  // Dep to ong, the plastic slipper with a sole like a honeycomb. Every Vietnamese child knows it.
  slipper: {
    rows: [
      '...ssssssssssss...',
      '.ssshshbbbhshshss.',
      'sshshshbdbshshshss',
      'shshshbbbbhshshshs',
      'sshshsbdbdshshshss',
      'shshshbbbbhshshshs',
      'sshshshbdbshshshss',
      '.ssshshbbbhshshss.',
      '...ssssssssssss...',
    ],
    palette: { s: '#f6e7bd', h: '#c99a45', b: '#e3a93c', d: '#9c6a1f' },
  },
  // Choi long ga, a duster of rooster feathers on a rattan stick.
  duster: {
    rows: [
      '..........r..k..o......',
      '........rrokrrokrrk....',
      '.......orrokrrokrrokr..',
      'nnmnnmnkrrokrrokrrokrrk',
      'nmnnmnnkrrokrrokrrokrrk',
      '.......orrokrrokrrokr..',
      '........rrokrrokrrk....',
      '..........o..r..k......',
    ],
    palette: { n: '#d9a35f', m: '#a8703a', r: '#b5452c', o: '#eda04a', k: '#7a2620' },
  },
  // Quat mo, a fan cut from the leaf of a betel palm.
  fan: {
    rows: [
      '...........aaaaa..',
      '........aaaaaaaaa.',
      '......aaaadddddaaa',
      '.....aaddaaaaaaaaa',
      'nnnnnddaaaddddddda',
      'nnnnnddaaaddddddda',
      '.....aaddaaaaaaaaa',
      '......aaaadddddaaa',
      '........aaaaaaaaa.',
      '...........aaaaa..',
    ],
    palette: { a: '#e2c391', d: '#bd945c', n: '#8a6238' },
  },
};

/** `turns` counts quarter turns; a weapon at rest has none. */
export function drawWeapon(ctx: Ctx, weapon: Thrown, x: number, y: number, turns = 0): void {
  const { rows, palette } = WEAPON_ART[weapon];
  plot(ctx, turned(rows, turns), palette, x, y);
}

/** Wind, which people see as curved lines. `strength` is 0 to 1. */
export function drawGust(ctx: Ctx, x: number, y: number, strength: number): void {
  const lines = [
    [-6, -14, 20],
    [4, -7, 26],
    [-2, 0, 32],
    [6, 7, 22],
    [-4, 14, 26],
  ] as const;
  for (const edge of [true, false]) {
    for (const [dx, dy, length] of lines) {
      const long = Math.round(length * strength);
      if (long < 3) continue;
      const right = Math.round(x + dx);
      const top = y + dy;
      // Each line ends in a little curl.
      for (const [left, row, wide] of [
        [right - long, top, long],
        [right, top - 1, 1],
        [right - 1, top - 3, 2],
        [right - 2, top - 2, 1],
      ] as const) {
        if (edge) box(ctx, left - 1, row - 1, wide + 2, 3, INK);
        else box(ctx, left, row, wide, 1, '#e6f6ff');
      }
    }
  }
}

// -- What the bot holds --------------------------------------------------------

const MAGNIFIER: Bitmap = [
  '..hhhhh....',
  '.hgggggh...',
  'hgwwggggh..',
  'hgwgggggh..',
  'hgggggggh..',
  'hgggggggh..',
  '.hgggggh...',
  '..hhhhhnn..',
  '.......nnn.',
  '........nnn',
  '.........nn',
];

/** A globe whose land drifts sideways, which reads as turning. */
function drawGlobe(ctx: Ctx, x: number, y: number, time: number): void {
  const radius = 7;
  const land = ['..##...###....#.', '.####..####..##.', '.###....###.....', '..##.....##..##.'];
  const shift = Math.floor(time * 6);
  for (let dy = -radius - 1; dy <= radius + 1; dy++) {
    for (let dx = -radius - 1; dx <= radius + 1; dx++) {
      const distance = Math.hypot(dx, dy);
      if (distance > radius + 1) continue;
      const row = land[Math.floor((dy + radius) / 4)] ?? '';
      const isLand = row[(((dx + shift) % row.length) + row.length) % row.length] === '#';
      const color = distance > radius ? INK : isLand ? '#5ad19a' : dx < -2 && dy < -2 ? '#9fd4ff' : '#4da3ff';
      box(ctx, x + dx, y + dy, 1, 1, color);
    }
  }
}

export function drawActivity(ctx: Ctx, activity: Activity, time: number): void {
  if (activity === 'web') {
    drawGlobe(ctx, 86, 59 + Math.round(Math.sin(time * 2.4)), time);
    return;
  }
  // Sweeps along the lines of whatever the bot is reading.
  const x = 124 + Math.round(Math.sin(time * 1.9) * 9);
  const y = 66 + Math.round(Math.sin(time * 3.8) * 2);
  plot(ctx, MAGNIFIER, { h: '#ffd166', g: 'rgba(190, 228, 255, 0.55)', w: '#ffffff', n: '#8a5529' }, x, y);
}

/** Where the bot's side has room for something floating next to its head. */
const FLOAT = { x: 86, y: 58 } as const;

/** A stopwatch with a running hand, for a session that has gone quiet. */
export function drawStopwatch(ctx: Ctx, time: number): void {
  const x = FLOAT.x;
  const y = FLOAT.y + 2;
  box(ctx, x - 2, y - 11, 5, 3, INK);
  box(ctx, x - 1, y - 10, 3, 3, '#ffd166');
  for (let dy = -8; dy <= 8; dy++) {
    for (let dx = -8; dx <= 8; dx++) {
      const distance = Math.hypot(dx, dy);
      if (distance > 8.4) continue;
      box(ctx, x + dx, y + dy, 1, 1, distance > 7.4 ? INK : distance > 5.8 ? '#ffd166' : '#ffffff');
    }
  }
  for (const [dx, dy] of [[0, -5], [5, 0], [0, 5], [-5, 0]] as const) {
    box(ctx, x + dx, y + dy, 1, 1, '#9aa0b0');
  }
  const angle = Math.floor(time) * (Math.PI / 6);
  for (let i = 0; i <= 4; i++) {
    const [dx, dy] = [Math.round(Math.sin(angle) * i), Math.round(-Math.cos(angle) * i)];
    box(ctx, x + dx, y + dy, 1, 1, i === 0 ? INK : '#e02b3c');
  }
}

const PROBLEM_ART: Record<Problem, { rows: Bitmap; palette: Palette }> = {
  // A battery with one sliver left.
  limit: {
    rows: [
      'wwwwwwwwwwwwww..',
      'w............w..',
      'w.rr.........www',
      'w.rr.........www',
      'w.rr.........www',
      'w.rr.........www',
      'w............w..',
      'wwwwwwwwwwwwww..',
    ],
    palette: { w: '#ffffff', r: '#ff4d4d', '.': '#3a3f52' },
  },
  // A padlock.
  account: {
    rows: [
      '...gggggg...',
      '..gg....gg..',
      '..gg....gg..',
      '..gg....gg..',
      'yyyyyyyyyyyy',
      'yyyyykkyyyyy',
      'yyyykkkkyyyy',
      'yyyyykkyyyyy',
      'yyyyykkyyyyy',
      'dddddddddddd',
    ],
    palette: { g: '#c4c9d8', y: '#ffd166', d: '#d9a441', k: '#2b2130' },
  },
  // A cloud with a thunderbolt.
  server: {
    rows: [
      '......wwwww.....',
      '....wwwwwwwww...',
      '..wwwwwwwwwwwww.',
      '.wwwwwwwwwwwwwww',
      'wwwwwwwwwwwwwwww',
      'gggggggyyygggggg',
      '......yyy.......',
      '.....yyyyy......',
      '.......yy.......',
      '......yy........',
      '......y.........',
    ],
    palette: { w: '#ffffff', g: '#b9c0d4', y: '#ffd166' },
  },
  // No entry.
  blocked: {
    rows: [
      '....rrrrr....',
      '..rrrrrrrrr..',
      '.rrrrrrrrrrr.',
      '.rrrrrrrrrrr.',
      'rrrrrrrrrrrrr',
      'rrwwwwwwwwwrr',
      'rrwwwwwwwwwrr',
      'rrrrrrrrrrrrr',
      '.rrrrrrrrrrr.',
      '.rrrrrrrrrrr.',
      '..rrrrrrrrr..',
      '....rrrrr....',
    ],
    palette: { r: '#e02b3c', w: '#ffffff' },
  },
};

export function drawProblem(ctx: Ctx, problem: Problem, time: number): void {
  const { rows, palette } = PROBLEM_ART[problem];
  // The last bar of the battery blinks.
  const low = problem === 'limit' && Math.floor(time * 2) % 2 === 0;
  const shown = low ? { ...palette, r: '#3a3f52' } : palette;
  plot(ctx, rows, shown, FLOAT.x - 1, FLOAT.y + Math.round(Math.sin(time * 2)));
}

/** The bot's demands, on a stick next to it. */
export function drawStrikeSign(ctx: Ctx, time: number): void {
  const tilt = Math.floor(time * 2) % 2;
  const text = 'STRIKE!';
  const width = smallTextWidth(text) + 8;
  const left = 104 - width;
  const top = 44 + tilt;
  box(ctx, 97, top + 9, 4, 27, INK);
  box(ctx, 98, top + 9, 2, 26, '#c98d5e');
  box(ctx, left - 1, top - 1, width + 2, 13, INK);
  box(ctx, left, top, width, 11, '#fff8f0');
  drawSmallText(ctx, text, left + 4, top + 3, '#e02b3c');
  // The throbbing vein of comic-book anger.
  const vein = ['.#.#.', '##.##', '.....', '##.##', '.#.#.'];
  if (tilt === 0) plot(ctx, vein, { '#': '#e02b3c' }, 141, 49);
}

/** A cup on the corner of the desk; the scene adds the steam. */
export function drawMug(ctx: Ctx): void {
  box(ctx, 96, 71, 9, 9, INK);
  box(ctx, 105, 73, 3, 5, INK);
  box(ctx, 97, 72, 7, 7, '#ffffff');
  box(ctx, 97, 72, 7, 1, '#5b3a22');
  box(ctx, 105, 74, 1, 3, '#ffffff');
  box(ctx, 99, 74, 3, 3, '#e02b3c');
}

/** How much of the time a cache stays warm is left, from 1 down to 0. */
export function warmth({ warm, expiresAt, lasts }: Cache, now = Date.now()): number {
  if (!warm) return 0;
  return expiresAt === null ? 1 : Math.min(1, Math.max(0, (expiresAt - now) / 1000 / lasts));
}

/** The prompt cache as a cup of coffee: it steams, then it cools down, and in the end there is ice on it. */
export function drawCup(ctx: Ctx, left: number, time: number): void {
  const cold = left <= 0;
  box(ctx, 96, 72, 9, 8, INK);
  box(ctx, 94, 73, 3, 5, INK);
  box(ctx, 95, 74, 2, 3, cold ? '#7fb4dc' : '#ffb35c');
  box(ctx, 97, 73, 7, 6, cold ? '#a9d4f2' : '#ffb35c');
  box(ctx, 102, 74, 2, 5, cold ? '#7fb4dc' : '#e08a35');
  box(ctx, 97, 73, 7, 1, '#5b3a22');
  if (cold) {
    box(ctx, 97, 69, 5, 5, INK);
    box(ctx, 98, 70, 3, 3, '#e8f7ff');
    box(ctx, 100, 72, 1, 1, '#9fd0ee');
    return;
  }
  // Two clouds of steam while there is time, one when it runs out.
  for (const x of left > 1 / 3 ? [98, 102] : [100]) {
    for (let i = 0; i < 3; i++) {
      const sway = Math.floor(time * 2 + i + x) % 2;
      box(ctx, x + sway, 69 - i * 2, 1, 2, `rgba(255, 255, 255, ${0.9 - i * 0.22})`);
      box(ctx, x + sway - 1, 69 - i * 2, 1, 2, `rgba(120, 130, 150, ${0.45 - i * 0.1})`);
    }
  }
}

const REVIEW_ART: Record<NonNullable<PullRequest['review']> | 'unknown', { rows: Bitmap; back: string }> = {
  approved: { rows: ['.....', '....w', 'w..w.', '.ww..', '.....'], back: '#2f9e5c' },
  changes_requested: { rows: ['w...w', '.w.w.', '..w..', '.w.w.', 'w...w'], back: '#d3343f' },
  pending: { rows: ['.....', '.....', 'w.w.w', '.....', '.....'], back: '#c07a1a' },
  draft: { rows: ['w.w.w', '.....', 'w...w', '.....', 'w.w.w'], back: '#6a7088' },
  unknown: { rows: ['.....', '.....', '.....', '.....', '.....'], back: '#6a7088' },
};
/** The post of the sign, at the far end of the desk. */
const POST_X = 91;

export const signWidth = ({ number }: PullRequest): number => smallTextWidth(`#${number}`) + 14;

/** A sign with the pull request, and what the reviewers say. */
export function drawPullRequest(ctx: Ctx, pr: PullRequest): void {
  const { rows, back } = REVIEW_ART[pr.review ?? 'unknown'];
  const width = signWidth(pr);
  const left = POST_X + 3 - width;
  box(ctx, POST_X - 1, 49, 4, GROUND - 49, INK);
  box(ctx, POST_X, 49, 2, GROUND - 50, '#c98d5e');
  box(ctx, left - 1, 39, width + 2, 11, INK);
  box(ctx, left, 40, width, 9, '#fff8f0');
  box(ctx, left, 40, 9, 9, back);
  plot(ctx, rows, { w: '#ffffff' }, left + 4, 44);
  drawSmallText(ctx, `#${pr.number}`, left + 11, 42, INK);
}

/** A pot on a camping stove, for commands that go on in the background. */
export function drawPot(ctx: Ctx, time: number): void {
  const rattle = Math.floor(time * 4) % 3 === 0 ? 1 : 0;
  box(ctx, 95, 68, 13, 11, INK);
  box(ctx, 92, 71, 19, 2, INK);
  box(ctx, 96, 70, 11, 6, '#9aa0b0');
  box(ctx, 96, 70, 3, 6, '#c4c9d8');
  box(ctx, 95, 67 - rattle, 13, 3, INK);
  box(ctx, 96, 68 - rattle, 11, 1, '#d8dcea');
  box(ctx, 100, 65 - rattle, 3, 2, INK);
  const flame = Math.floor(time * 6) % 2;
  for (let i = 0; i < 4; i++) {
    box(ctx, 97 + i * 3 - flame, 77, 2, 2, i % 2 === flame ? '#4da3ff' : '#ff8a3d');
  }
}

const MODE_ART: Record<Mode, { rows: Bitmap; palette: Palette }> = {
  // A blueprint.
  plan: {
    rows: ['bbbbbbb', 'bwwwbwb', 'bwbwbwb', 'bwwwbbb', 'bbbbbwb', 'bwwwwwb', 'bbbbbbb'],
    palette: { b: '#2f6fd0', w: '#ffffff' },
  },
  // A pencil.
  edits: {
    rows: ['.....pp', '....ypp', '...yyy.', '..yyy..', '.yyy...', 'wyy....', 'kw.....'],
    palette: { p: '#ff8a94', y: '#ffd166', w: '#ffe9c8', k: '#5b3a22' },
  },
  // Fast forward.
  auto: {
    rows: ['g..g...', 'gg.gg..', 'ggggggg', 'ggggggg', 'ggggggg', 'gg.gg..', 'g..g...'],
    palette: { g: '#5ad19a' },
  },
  // Nobody is asked: a warning light.
  bypass: {
    rows: ['..rrr..', '.rwrrr.', '.rwrrr.', '.rrrrr.', '.rrrrr.', 'kkkkkkk', 'kkkkkkk'],
    palette: { r: '#ff4d4d', w: '#ffd6d6', k: '#c4c9d8' },
  },
};

/** What the session may do without asking, as a sticker on the front of the desk. */
export function drawMode(ctx: Ctx, mode: Mode, time: number, calm: boolean): void {
  const { rows, palette } = MODE_ART[mode];
  const dimmed = mode === 'bypass' && !calm && Math.floor(time * 1.5) % 2 === 1;
  plot(ctx, rows, dimmed ? { ...palette, r: '#9c2430', w: '#c4606a' } : palette, 149, 84);
}

/** A note that hops with the music. */
export function drawNote(ctx: Ctx, x: number, y: number, lit: boolean): void {
  plot(ctx, ['..nnnn', '..n..n', '..n..n', '.nn.nn', 'nnnnnn', '.n..n.'], { n: lit ? '#ffd166' : '#8a90a8' }, x, y);
}

/** What a bot has earned in this project: bronze, then silver, then gold. */
export function drawLevel(ctx: Ctx, level: number): void {
  const [light, dark] =
    level >= 7 ? ['#ffd166', '#c98a1a'] : level >= 4 ? ['#dfe4f2', '#8a90a8'] : ['#e8a56a', '#9c5f34'];
  const text = String(level);
  const width = smallTextWidth(text) + 4;
  const left = 100 - Math.floor(width / 2);
  box(ctx, left - 1, 81, width + 2, 9, INK);
  box(ctx, left, 80, width, 11, INK);
  box(ctx, left, 81, width, 9, light);
  box(ctx, left, 89, width, 1, dark);
  drawSmallText(ctx, text, left + 2, 83, INK);
}

export function drawLamp(ctx: Ctx): void {
  for (const [inset, alpha] of [
    [0, 0.08],
    [4, 0.1],
    [8, 0.12],
  ] as const) {
    for (let row = 0; row < 18; row++) {
      const half = Math.max(0, Math.round(4 + row * 0.9) - inset);
      box(ctx, 146 - half, 62 + row, half * 2, 1, `rgba(255, 224, 138, ${alpha})`);
    }
  }
  box(ctx, 151, 57, 3, 22, INK);
  box(ctx, 152, 58, 1, 21, '#9aa0b0');
  box(ctx, 148, 77, 9, 3, INK);
  box(ctx, 149, 78, 7, 1, '#9aa0b0');
  box(ctx, 141, 55, 12, 7, INK);
  box(ctx, 142, 56, 10, 4, '#e02b3c');
  box(ctx, 142, 60, 10, 1, '#ffe9a8');
}

/** A soft round light, for lanterns and candles in the dark. */
function glow(ctx: Ctx, x: number, y: number, radius: number, color: string): void {
  for (const [size, alpha] of [
    [1, '14'],
    [0.7, '1c'],
    [0.4, '26'],
  ] as const) {
    const r = Math.round(radius * size);
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.round(Math.sqrt(r * r - dy * dy));
      box(ctx, x - half, y + dy, half * 2, 1, `${color}${alpha}`);
    }
  }
}

/** A pumpkin with a candle in it. */
export function drawPumpkin(ctx: Ctx, time: number, dark: boolean): void {
  if (dark) glow(ctx, 150, 73, 17, '#ffb347');
  const lit = Math.floor(time * 5) % 4 !== 0;
  plot(
    ctx,
    [
      '.....gg......',
      '.....g.......',
      '..ooodoodoo..',
      '.odoodoodoodo',
      'oodoodoodoodo',
      'oyyodoodoyydo',
      'oyyydoodyyyoo',
      'oodoodyodoodo',
      'oyoyoyoyoyodo',
      '.oyyyyyyyydo.',
      '..ooyoyoyoo..',
    ],
    { g: '#5a9f4a', o: '#f08a2c', d: '#c9641a', y: lit ? '#ffe98a' : '#ffd05a' },
    150,
    73,
  );
}

/** Den ong sao, the star lantern children carry at the Mid-Autumn Festival. */
export function drawStarLantern(ctx: Ctx, time: number, dark: boolean): void {
  const sway = Math.round(Math.sin(time * 1.6));
  if (dark) glow(ctx, 149 + sway, 59, 18, '#ff8a5a');
  box(ctx, 148, 66, 3, 14, INK);
  box(ctx, 149, 66, 1, 13, '#c98d5e');
  plot(
    ctx,
    [
      '.......y.......',
      '......yry......',
      '......yry......',
      '.....yrrry.....',
      'yyyyyyrrryyyyyy',
      '.yrrrryyyrrrry.',
      '..yrrywwwyrry..',
      '...yryywyyry...',
      '...yrrywyrry...',
      '..yrrryyyrrry..',
      '..yrryy.yyrry..',
      '.yryy.....yyry.',
      '.yy.........yy.',
    ],
    { y: '#ffd166', r: '#e8343f', w: '#fff3b0' },
    149 + sway,
    59,
  );
}

/** A slice of a party. */
export function drawCake(ctx: Ctx, time: number, dark: boolean): void {
  if (dark) glow(ctx, 149, 62, 14, '#ffd98a');
  plot(
    ctx,
    [
      '.......f.......',
      '.......c.......',
      '.......c.......',
      '..wwwwwcwwwww..',
      '.wwwwwwwwwwwww.',
      '.wpwwpwwpwwpww.',
      '.ppppppppppppp.',
      '.bbbbbbbbbbbbb.',
      '.pppppppppppppp',
      '.bbbbbbbbbbbbb.',
    ],
    { f: Math.floor(time * 6) % 2 === 0 ? '#ffd166' : '#ff9a3d', c: '#7ca2ff', w: '#fff8f0', p: '#ff8fb0', b: '#c98d5e' },
    149,
    74,
  );
}

/** A little yellow blossom for Tet, in a pot where the lamp would stand. */
export function drawBlossom(ctx: Ctx): void {
  plot(
    ctx,
    [
      '..y....y.',
      '.yry..yry',
      '..y.b..y.',
      'y...b.b..',
      'ry.b.b...',
      'y.b.b..y.',
      '...b..yry',
      '...bbb.y.',
      '...b.....',
      '..ppppp..',
      '..ppppp..',
      '...ppp...',
    ],
    { y: '#ffd166', r: '#ff8a3d', b: '#8a5529', p: '#c8202f' },
    151,
    73,
  );
}

// -- Session lights ------------------------------------------------------------

export const RACK = { x: 78, y: 68, width: 13, height: 28, lights: 12 } as const;

/** A small server rack with one light per session. */
export function drawRack(
  ctx: Ctx,
  sessions: readonly AgentStatus[],
  time: number,
  calm: boolean,
): void {
  const { x, y, width, height, lights } = RACK;
  box(ctx, x - 1, y - 1, width + 2, height + 2, INK);
  box(ctx, x, y, width, height, '#454b60');
  box(ctx, x, y, width, 1, '#6a7189');
  for (let i = 0; i < lights; i++) {
    const left = x + 2 + (i % 2) * 5;
    const top = y + 3 + Math.floor(i / 2) * 4;
    const session = sessions[i];
    box(ctx, left, top, 4, 3, '#2a2e3d');
    if (session) box(ctx, left, top, 4, 3, lightColor(session, calm ? 0 : time, i));
  }
}

function lightColor({ agent, state, background }: AgentStatus, time: number, index: number): string {
  const { light, body } = BOT_COLORS[agent];
  if (state === 'idle' && background > 0) return '#ff8a3d';
  switch (state) {
    case 'idle': // Waiting for you.
      return Math.floor(time * 5) % 2 === 0 ? '#ffffff' : '#ffd166';
    case 'error':
      return '#ff4d4d';
    case 'done':
      return '#5ad19a';
    case 'working':
      return Math.floor(time * 2 + index * 0.7) % 2 === 0 ? light : body;
  }
}

// -- Progress and subagents ----------------------------------------------------

/** A flip chart with how many of the session's tasks are done. */
export function drawProgress(ctx: Ctx, { done, total }: TaskCount, color: string): void {
  const [x, y, width] = [44, 66, 29];
  for (const leg of [x + 5, x + width - 7]) {
    box(ctx, leg - 1, y + 17, 4, 14, INK);
    box(ctx, leg, y + 17, 2, 13, '#c98d5e');
  }
  box(ctx, x - 1, y - 2, width + 2, 20, INK);
  box(ctx, x, y - 1, width, 2, '#9aa0b0');
  box(ctx, x, y + 1, width, 16, '#fff8f0');
  const short = (count: number): string => (count > 99 ? '99' : String(count));
  const text = `${short(done)}/${short(total)}`;
  drawSmallText(ctx, text, x + Math.ceil((width - smallTextWidth(text)) / 2), y + 4, INK);
  const full = width - 8;
  box(ctx, x + 3, y + 11, full + 2, 4, INK);
  box(ctx, x + 4, y + 12, full, 2, '#d8dcea');
  const finished = done >= total;
  const filled = Math.round((full * Math.min(done, total)) / total);
  // It fills from the left, also in a mirrored picture.
  const start = ctx.getTransform().a < 0 ? x + 4 + full - filled : x + 4;
  box(ctx, start, y + 12, filled, 2, finished ? '#3fae6a' : color);
}

const HELPER: Bitmap = [
  '.....y.....',
  '.....b.....',
  '.bbbbbbbbb.',
  '.bbbbbbbbb.',
  '.bwwwwwwwb.',
  '.bwkwwwkwb.',
  '.bwkwwwkwb.',
  '.bwwwwwwwb.',
  '.bbbbbbbbb.',
];
const HELPER_LEGS: readonly Bitmap[] = [
  [...HELPER, '..dd...dd..', '..dd.......'],
  [...HELPER, '..dd...dd..', '.......dd..'],
];
/** Where the helpers run: past the desk and back. */
const TRACK = { from: 68, length: 80, speed: 26 } as const;

/** A subagent: a small bot that runs errands around the desk. */
export function drawHelper(
  ctx: Ctx,
  colors: { body: string; light: string; dark: string },
  state: AgentStatus['state'],
  index: number,
  time: number,
): void {
  const { from, length, speed } = TRACK;
  const palette = { b: colors.body, y: colors.light, d: colors.dark, w: '#fff8f0', k: INK };
  if (state !== 'working') {
    // It has stopped to ask you something, or it ran into trouble.
    const x = from + 10 + index * 18;
    const hop = Math.floor(time * 4) % 2;
    plot(ctx, HELPER_LEGS[0] ?? HELPER, palette, x, 93 - hop);
    drawOutlinedText(ctx, state === 'idle' ? '?' : '!', x - 2, 76 - hop, '#ffd166', INK);
    return;
  }
  const way = (time * speed + index * 47) % (length * 2);
  const back = way >= length;
  const x = from + (back ? length * 2 - way : way);
  const step = Math.floor(time * 8 + index) % 2;
  plot(ctx, HELPER_LEGS[step] ?? HELPER, palette, x, 93 - step);
  // It carries something on the way there, and comes back with empty hands.
  if (!back) {
    box(ctx, Math.round(x) + 4, 90 - step, 7, 6, INK);
    box(ctx, Math.round(x) + 5, 91 - step, 5, 4, index % 2 === 0 ? '#ffffff' : '#ffd166');
    box(ctx, Math.round(x) + 6, 92 - step, 3, 1, '#9aa0b0');
  }
}
