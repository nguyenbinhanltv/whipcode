import { drawOutlinedText } from './font';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  /** Fraction of the velocity lost per second. */
  drag: number;
  age: number;
  life: number;
  size: number;
  /** Pixels of size gained per second. */
  growth: number;
  /** Colours from birth to death. */
  ramp: readonly string[];
  /** Sideways wobble in pixels. */
  sway: number;
  glyph?: string;
  heart?: boolean;
  /** One-pixel edge so dark smoke still shows on a dark wallpaper. */
  rim?: string;
}

const MAX_PARTICLES = 260;

const SPARK = ['#ffffff', '#ffe08a', '#ffb347', '#e8623a'];
const STEAM = ['#e9e9f0', '#c9c9d6', '#a3a3b5'];
const SOOT = ['#55505f', '#3a3644', '#26232e'];
const DUST = ['#fff4df', '#e6cfa8', '#bfa27a'];
const SWEAT = ['#d6f3ff', '#7fd0ff', '#48a8ea'];
const CONFETTI = ['#ff5a5f', '#ffd166', '#5ad19a', '#4da3ff', '#c77dff', '#ffffff'];

const between = (min: number, max: number): number => min + Math.random() * (max - min);

/** Square-pixel particle system. Everything lands on whole pixels when drawn. */
export class Particles {
  private items: Particle[] = [];

  get count(): number {
    return this.items.length;
  }

  private add(p: Partial<Particle> & Pick<Particle, 'x' | 'y' | 'ramp' | 'life'>): void {
    if (this.items.length >= MAX_PARTICLES) this.items.shift();
    this.items.push({
      vx: 0,
      vy: 0,
      gravity: 0,
      drag: 0,
      age: 0,
      size: 1,
      growth: 0,
      sway: 0,
      ...p,
    });
  }

  /** Sparks flying off the keyboard. */
  sparks(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.add({
        x: x + between(-14, 14),
        y,
        vx: between(-26, 26),
        vy: between(-46, -20),
        gravity: 130,
        life: between(0.25, 0.5),
        ramp: SPARK,
      });
    }
  }

  /** A wisp of steam from a hard-working machine. */
  steam(x: number, y: number): void {
    this.add({
      x: x + between(-3, 3),
      y,
      vx: between(-3, 3),
      vy: between(-14, -9),
      life: between(0.7, 1.1),
      size: 2,
      growth: 1.6,
      sway: 1,
      ramp: STEAM,
    });
  }

  /** Black smoke for errors. */
  soot(x: number, y: number, count = 1): void {
    for (let i = 0; i < count; i++) {
      this.add({
        x: x + between(-5, 5),
        y: y + between(-2, 2),
        vx: between(-5, 5),
        vy: between(-15, -7),
        life: between(0.8, 1.4),
        size: between(2, 4),
        growth: 2.4,
        sway: 1.5,
        ramp: SOOT,
        rim: '#8d889c',
      });
    }
  }

  /** Dust kicked up where the whip lands. */
  dust(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = between(Math.PI, Math.PI * 2);
      const speed = between(14, 52);
      this.add({
        x: x + between(-3, 3),
        y: y + between(-1, 1),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.45,
        gravity: -4,
        drag: 3.2,
        life: between(0.35, 0.75),
        size: between(2, 4),
        growth: 3,
        ramp: DUST,
      });
    }
  }

  sweat(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.add({
        x: x + side * between(12, 18),
        y: y + between(-4, 4),
        vx: side * between(16, 40),
        vy: between(-52, -24),
        gravity: 150,
        life: between(0.4, 0.7),
        size: 2,
        ramp: SWEAT,
      });
    }
  }

  confetti(x: number, y: number, count: number, colors: readonly string[] = CONFETTI): void {
    for (let i = 0; i < count; i++) {
      const color = colors[Math.floor(Math.random() * colors.length)] ?? '#ffffff';
      this.add({
        x: x + between(-10, 10),
        y,
        vx: between(-46, 46),
        vy: between(-80, -30),
        gravity: 85,
        drag: 1.1,
        life: between(1.1, 2),
        size: Math.random() < 0.4 ? 2 : 1,
        sway: 1.5,
        ramp: [color],
      });
    }
  }

  snore(x: number, y: number, big: boolean): void {
    this.add({
      x,
      y,
      vx: 5,
      vy: -9,
      life: 2.2,
      sway: 2,
      glyph: big ? 'Z' : 'z',
      ramp: ['#ffffff', '#cfe3ff', '#9db8e8'],
    });
  }

  /** Little hearts floating up. */
  hearts(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.add({
        x: x + between(-14, 14),
        y: y + between(-4, 4),
        vy: between(-22, -12),
        life: between(0.9, 1.5),
        ramp: ['#ff5a5f', '#ff8a8f', '#ffb3b6'],
        sway: 2,
        heart: true,
      });
    }
  }

  /** The bot just woke up. */
  clearSnores(): void {
    this.items = this.items.filter((p) => p.glyph === undefined);
  }

  update(dt: number): void {
    for (const p of this.items) {
      p.age += dt;
      const keep = Math.max(0, 1 - p.drag * dt);
      p.vx *= keep;
      p.vy = p.vy * keep + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.growth * dt;
    }
    this.items = this.items.filter((p) => p.age < p.life);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // All rims go down first, so overlapping puffs merge into one cloud.
    for (const p of this.items) if (p.rim) drawPuff(ctx, p, p.rim, 2);
    for (const p of this.items) {
      const progress = p.age / p.life;
      const color = p.ramp[Math.min(p.ramp.length - 1, Math.floor(progress * p.ramp.length))];
      if (!color) continue;
      if (p.glyph) drawOutlinedText(ctx, p.glyph, swayedX(p), Math.round(p.y), color, '#1d1a26');
      else if (p.heart) drawHeart(ctx, swayedX(p), Math.round(p.y), color);
      else drawPuff(ctx, p, color, 0);
    }
  }
}

function swayedX(p: Particle): number {
  return Math.round(p.x + Math.sin(p.age * 7 + p.life * 20) * p.sway);
}

const HEART = ['.#.#.', '#####', '#####', '.###.', '..#..'];

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  HEART.forEach((row, dy) => {
    [...row].forEach((dot, dx) => {
      if (dot === '#') ctx.fillRect(x + dx - 2, y + dy - 2, 1, 1);
    });
  });
}

/** A square, or a square with its corners cut once it is big enough to look round. */
function drawPuff(ctx: CanvasRenderingContext2D, p: Particle, color: string, extra: number): void {
  const progress = p.age / p.life;
  // Shrink out at the end of life rather than fading: no half-transparent pixels.
  const base = Math.max(1, Math.round(progress > 0.75 ? p.size * (1 - progress) * 4 : p.size));
  const size = base + extra;
  const x = swayedX(p) - Math.floor(base / 2) - extra / 2;
  const y = Math.round(p.y) - Math.floor(base / 2) - extra / 2;
  ctx.fillStyle = color;
  if (size >= 4) {
    ctx.fillRect(x + 1, y, size - 2, size);
    ctx.fillRect(x, y + 1, size, size - 2);
  } else {
    ctx.fillRect(x, y, size, size);
  }
}
