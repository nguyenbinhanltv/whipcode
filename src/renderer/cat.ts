import { drawOutlinedText } from './font';
import { mirrored, plot, type Bitmap } from './props';
import { GROUND, INK, type Ctx } from './stage';

/** What the cat does. It walks and jumps along a path, and does the rest in one place. */
type Pose = 'sleep' | 'sit' | 'walk' | 'jump';

const PALETTE = {
  w: '#fff8f0',
  s: '#e0d3c6',
  o: '#f0a04b',
  k: '#4a4456',
  p: '#ff9aa8',
  e: '#2b2130',
  g: '#5fae6a',
};

// All of them look to the right.
const SLEEP: readonly Bitmap[] = [
  [
    '.....oooo.........',
    '...wwwoooowk...o..',
    '..wwwwwoowwkk.kkk.',
    '.swwwwwwwwwwwkkkk.',
    '.swwwwwwwwwwweekew',
    '.sswwwwwwwwwwwwwwp',
    '..ssswwoooowwwwww.',
  ],
  [
    '.....ooooo........',
    '...wwwoooowwk..o..',
    '..wwwwwoowwwk.kkk.',
    '.swwwwwwwwwwwkkkk.',
    '.swwwwwwwwwwweekew',
    '.sswwwwwwwwwwwwwwp',
    '..ssswwoooowwwwww.',
  ],
];
const SIT: readonly Bitmap[] = [
  [
    '......k.....o..',
    '......kk...oo..',
    '......kkwwwoo..',
    '......kkwwwwo..',
    '......wgewwge..',
    '......wwwwpww..',
    '.......wwwww...',
    '......owwwww...',
    '.....oowwwww...',
    '.....ooowwww...',
    'kk..wwoowwww...',
    '.kkwwwwowwww...',
    '..kwwwwwwswws..',
  ],
  [
    '......k.....o..',
    '......kk...oo..',
    '......kkwwwoo..',
    '......kkwwwwo..',
    '......wgewwge..',
    '......wwwwpww..',
    '.......wwwww...',
    '......owwwww...',
    '.....oowwwww...',
    'k....ooowwww...',
    'kk..wwoowwww...',
    '.kkwwwwowwww...',
    '..kwwwwwwswws..',
  ],
];
/** Eyes shut, because this is nice. */
const PURR: Bitmap = (SIT[0] ?? []).map((row, y) =>
  y === 4 ? '......weewwee..' : y === 3 ? '......kkwwwwo..' : row,
);
const WALK_BODY: Bitmap = [
  '...............k..o.',
  'k..............kkoo.',
  'kk............kkwwo.',
  '.kk...........wwgew.',
  '..kwwooowwwwwwwwwwwp',
  '...wwoooowwkkwwwwww.',
  '...wwwoowwkkkwww....',
  '...wwwwwwwwkwwww....',
];
const WALK: readonly Bitmap[] = [
  [...WALK_BODY, '...ww.ss...ww.ss....', '...w...s...w...s....'],
  [...WALK_BODY, '....wws.....wws.....', '....sw......sw......'],
];
const JUMP: Bitmap = [...WALK_BODY, '..ww.ss......ww.ss..', '.ww..s........ww..s.'];

/** Art pixels per second. */
const STROLL = 16;
const HURRY = 46;
const JUMP_FOR = 0.45;
const PURR_FOR = 2.6;
/** How far from the desks it may lie down. Further away, the mouse would not find it. */
const ROOM = { near: 12, far: 44 } as const;
/** Narrower than this between the characters, there is no place for a cat. */
const LEAST_ROOM = 60;
/** On the keyboard of the right-most desk. */
const KEYBOARD = { x: 124, y: 82 } as const;

/** What the cat knows about the office, in the coordinates of the bots' side. */
export interface Office {
  /** The left end of the desks and everything next to them. */
  readonly desksFrom: number;
  /** Free space to the left of that, up to the dev. */
  readonly free: number;
  /** The bot at the right-most desk is asleep, so nobody needs its keyboard. */
  readonly keyboardFree: boolean;
}

const between = (from: number, to: number): number => from + Math.random() * (to - from);

/** Lives next to the desks. It sleeps most of the time, as cats do. */
export class OfficeCat {
  private pose: Pose = 'sit';
  private x: number | null = null;
  private y = GROUND;
  private left = false;
  /** Seconds until it thinks of something else. */
  private until = 8;
  private purr = 0;
  private time = 0;
  private path: { x: number; y: number }[] = [];
  private jump: { x: number; y: number; t: number } | null = null;
  private speed = STROLL;
  private startled = 0;

  update(dt: number, office: Office): void {
    this.time += dt;
    this.purr = Math.max(0, this.purr - dt);
    this.startled = Math.max(0, this.startled - dt);
    if (office.free < LEAST_ROOM) {
      this.x = null;
      return;
    }
    const spot = (): number => office.desksFrom - between(ROOM.near, ROOM.far);
    if (this.x === null) {
      this.x = spot();
      this.y = GROUND;
      this.path = [];
      this.jump = null;
      this.pose = 'sit';
    }
    if (this.path.length > 0) return this.follow(dt);
    const onDesk = this.y !== GROUND;
    // Someone wants to type, or a desk has arrived right where it lies.
    if (onDesk ? !office.keyboardFree : this.x > office.desksFrom - ROOM.near / 2) {
      return this.go(spot(), HURRY);
    }
    // The desks have gone, and it does not like to be alone.
    if (!onDesk && this.x < office.desksFrom - ROOM.far - 12) return this.go(spot(), STROLL);
    if (this.purr > 0) return;
    this.until -= dt;
    if (this.until <= 0) this.decide(office, spot);
  }

  private decide(office: Office, spot: () => number): void {
    const wish = Math.random();
    if (this.pose === 'sleep') {
      this.pose = 'sit';
      this.until = between(6, 16);
    } else if (office.keyboardFree && this.y === GROUND && wish < 0.45) {
      this.go(KEYBOARD.x - 22, STROLL, KEYBOARD);
    } else if (wish < 0.7 || this.y !== GROUND) {
      this.pose = 'sleep';
      this.until = between(50, 160);
    } else {
      this.go(spot(), STROLL);
    }
  }

  /** Walks to a place on the floor, and jumps onto `then` from there. */
  private go(x: number, speed: number, then?: { x: number; y: number }): void {
    this.speed = speed;
    // Down from the desk first.
    const down = this.y === GROUND ? [] : [{ x: KEYBOARD.x - 26, y: GROUND }];
    this.path = [...down, { x, y: GROUND }, ...(then ? [then] : [])];
  }

  private follow(dt: number): void {
    const [next] = this.path;
    if (!next || this.x === null) return;
    this.left = next.x < this.x;
    if (next.y !== this.y || this.jump) {
      this.pose = 'jump';
      this.jump ??= { x: this.x, y: this.y, t: 0 };
      this.jump.t = Math.min(1, this.jump.t + dt / JUMP_FOR);
      const { x, y, t } = this.jump;
      this.x = x + (next.x - x) * t;
      this.y = y + (next.y - y) * t - Math.sin(Math.PI * t) * 12;
      if (t < 1) return;
      this.jump = null;
    } else {
      this.pose = 'walk';
      const step = this.speed * dt;
      const way = next.x - this.x;
      if (Math.abs(way) > step) {
        this.x += Math.sign(way) * step;
        return;
      }
    }
    this.x = next.x;
    this.y = next.y;
    this.path.shift();
    if (this.path.length > 0) return;
    this.pose = 'sit';
    this.until = this.y === GROUND ? between(8, 25) : 1.5;
    if (this.y !== GROUND) this.left = false;
  }

  /** The crack of a whip. It wakes up, and looks who that was. */
  startle(): void {
    if (this.x === null || this.path.length > 0) return;
    this.pose = 'sit';
    this.until = between(8, 16);
    this.startled = 0.5;
    this.left = true;
  }

  stroke(): void {
    if (this.path.length > 0) return;
    this.pose = 'sit';
    this.purr = PURR_FOR;
    this.until = between(6, 12);
  }

  covers(x: number, y: number): boolean {
    if (this.x === null) return false;
    return Math.abs(x - this.x) <= 11 && y <= this.y + 1 && y >= this.y - 15;
  }

  /** Where the hearts come from, or null while there is no cat. */
  get head(): { x: number; y: number } | null {
    return this.x === null ? null : { x: this.x, y: this.y - 14 };
  }

  /** Frames per second worth drawing. */
  get frameRate(): number {
    if (this.x === null) return 0;
    return this.path.length > 0 || this.startled > 0 ? 30 : 0;
  }

  draw(ctx: Ctx): void {
    if (this.x === null) return;
    const hop = this.startled > 0 ? Math.round(Math.sin((this.startled / 0.5) * Math.PI) * 5) : 0;
    const art = this.art();
    const rows = this.left ? mirrored(art) : art;
    plot(ctx, rows, PALETTE, this.x, this.y - hop - rows.length / 2);
    if (this.pose === 'sleep' && this.y === GROUND && Math.floor(this.time / 2) % 3 === 0) {
      const x = Math.round(this.x) + (this.left ? -14 : 9);
      drawOutlinedText(ctx, 'z', x, this.y - 17, '#cfe3ff', INK);
    }
  }

  private art(): Bitmap {
    const frame = (frames: readonly Bitmap[], fps: number): Bitmap =>
      frames[Math.floor(this.time * fps) % frames.length] ?? [];
    switch (this.pose) {
      case 'sleep':
        return frame(SLEEP, 0.8);
      case 'sit':
        return this.purr > 0 ? PURR : frame(SIT, 1.4);
      case 'walk':
        return frame(WALK, this.speed / 5);
      case 'jump':
        return JUMP;
    }
  }
}
