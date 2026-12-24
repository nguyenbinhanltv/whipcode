import {
  AGENTS,
  MIN_SCENE_WIDTH,
  SCENE_HEIGHT,
  SCENE_SCALE,
  type Agent,
  type OverlayEvent,
  type SoundSettings,
  type WhipperApi,
} from '../shared/types';
import { Sfx } from './audio';
import { Scene } from './scene';
import {
  BOT_LAYOUT,
  DEV_LAYOUT,
  drawBotSheet,
  drawDevSheet,
  loadSheet,
  type BotAnimation,
  type SpriteSheet,
} from './sprites';

declare global {
  interface Window {
    readonly whipper: WhipperApi;
  }
}

const TOOLBAR_LINGER_MS = 900;
/** How far from a drawn pixel, in art pixels, a click still counts. */
const HIT_SLOP = 2;
const HIT_ALPHA = 128;
/** How far each character's clickable area reaches from its edge of the screen, in art pixels. */
const DEV_REACH = 96;
const BOT_REACH = 136;

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing #${id}`);
  return element;
}

const canvas = byId('scene', HTMLCanvasElement);
const toolbar = byId('toolbar', HTMLDivElement);
const handle = byId('drag', HTMLButtonElement);
const muteButton = byId('mute', HTMLButtonElement);

/** Fits the canvas to the window and returns its width in art pixels. */
function sizeCanvas(): number {
  // Every art pixel must cover a whole number of screen pixels, or fractional display
  // scaling (125%, 175%) makes some wider than others. Round down so the scene fits.
  const dpr = window.devicePixelRatio;
  const scale = Math.max(1, Math.floor(SCENE_SCALE * dpr)) / dpr;
  const width = Math.max(MIN_SCENE_WIDTH, Math.floor(window.innerWidth / scale));
  canvas.width = width;
  canvas.height = SCENE_HEIGHT;
  canvas.style.width = `${width * scale}px`;
  canvas.style.height = `${SCENE_HEIGHT * scale}px`;
  return width;
}

/** The canvas is low-resolution and read on every mouse move, so keep it in main memory. */
function sceneContext(): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2D canvas is not available');
  return context;
}

function runLoop(scene: Scene, ctx: CanvasRenderingContext2D): () => void {
  let last = performance.now();
  let timer = 0;
  let frame = 0;
  const tick = (now: number): void => {
    // Clamp long gaps (sleep, hidden window) so nothing jumps on resume.
    const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
    last = now;
    scene.update(dt);
    ctx.imageSmoothingEnabled = false;
    scene.draw(ctx);
    schedule();
  };
  const schedule = (): void => {
    const rate = scene.frameRate;
    if (rate >= 60) frame = requestAnimationFrame(tick);
    else {
      timer = window.setTimeout(() => {
        frame = requestAnimationFrame(tick);
      }, 1000 / rate - 8);
    }
  };
  scene.draw(ctx);
  schedule();
  // Call after new input: a resting scene should not make a whip wait for its next frame.
  return () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  };
}

function overScene(ctx: CanvasRenderingContext2D, clientX: number, clientY: number): boolean {
  const box = canvas.getBoundingClientRect();
  const x = Math.floor(((clientX - box.left) / box.width) * canvas.width);
  const y = Math.floor(((clientY - box.top) / box.height) * SCENE_HEIGHT);
  if (x < 0 || y < 0 || x >= canvas.width || y >= SCENE_HEIGHT) return false;
  // The lash flying past the middle of the screen must not catch clicks.
  if (x > DEV_REACH && x < canvas.width - BOT_REACH) return false;
  const size = HIT_SLOP * 2 + 1;
  const { data } = ctx.getImageData(x - HIT_SLOP, y - HIT_SLOP, size, size);
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) >= HIT_ALPHA) return true;
  }
  return false;
}

/** Click-through, hover toolbar and dragging. */
function wireMouse(ctx: CanvasRenderingContext2D, onWhip: () => void): void {
  const api = window.whipper;
  let interactive = false;
  let dragging = false;
  let hideTimer = 0;

  const setInteractive = (next: boolean): void => {
    if (next === interactive) return;
    interactive = next;
    api.setInteractive(next);
    document.body.classList.toggle('hot', next);
  };
  const showToolbar = (): void => {
    window.clearTimeout(hideTimer);
    toolbar.classList.add('visible');
  };
  const hideToolbarSoon = (): void => {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => toolbar.classList.remove('visible'), TOOLBAR_LINGER_MS);
  };
  const overToolbar = (event: MouseEvent): boolean =>
    toolbar.classList.contains('visible') &&
    event.target instanceof Node &&
    toolbar.contains(event.target);

  // The main process forwards mouse moves even while clicks fall through to what is below.
  document.addEventListener('mousemove', (event) => {
    if (dragging) return;
    const onToolbar = overToolbar(event);
    const hit = onToolbar || overScene(ctx, event.clientX, event.clientY);
    setInteractive(hit);
    if (hit && !onToolbar) {
      toolbar.classList.toggle('at-dev', event.clientX < window.innerWidth / 2);
    }
    if (hit) showToolbar();
    // Crossing empty space between the bot and the toolbar should not close it at once.
    else if (toolbar.classList.contains('visible')) hideToolbarSoon();
  });
  document.documentElement.addEventListener('mouseleave', () => {
    if (dragging) return;
    setInteractive(false);
    hideToolbarSoon();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button === 0 && overScene(ctx, event.clientX, event.clientY)) onWhip();
  });

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = true;
    handle.setPointerCapture(event.pointerId);
    document.body.classList.add('dragging');
    api.dragStart();
  });
  handle.addEventListener('pointermove', () => {
    if (dragging) api.dragMove();
  });
  handle.addEventListener('lostpointercapture', () => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('dragging');
    api.dragEnd();
    hideToolbarSoon();
  });

  byId('whip', HTMLButtonElement).addEventListener('click', onWhip);
  muteButton.addEventListener('click', () => api.toggleMute());
  byId('hide', HTMLButtonElement).addEventListener('click', () => {
    toolbar.classList.remove('visible');
    setInteractive(false);
    api.hide();
  });
  document.addEventListener('contextmenu', (event) => event.preventDefault());
}

async function start(): Promise<void> {
  const api = window.whipper;
  const sfx = new Sfx();

  // Subscribe before the first await so nothing sent during startup is lost.
  const early: OverlayEvent[] = [];
  let deliver = (event: OverlayEvent): void => void early.push(event);
  api.onEvent((event) => deliver(event));
  const applySound = (sound: SoundSettings): void => {
    sfx.configure(sound);
    const { muted } = sound;
    muteButton.classList.toggle('off', muted);
    const title = muted ? 'Unmute' : 'Mute';
    muteButton.title = title;
    muteButton.setAttribute('aria-label', title);
  };
  api.onSound(applySound);

  const { sound, sprites, lastEvents } = await api.init();
  applySound(sound);
  const dev = await loadSheet(sprites.dev, DEV_LAYOUT, drawDevSheet);
  const bots = Object.fromEntries(
    await Promise.all(
      AGENTS.map(async (agent) => [
        agent,
        await loadSheet(sprites[agent], BOT_LAYOUT, () => drawBotSheet(agent)),
      ]),
    ),
  ) as Record<Agent, SpriteSheet<BotAnimation>>;

  const scene = new Scene(dev, bots, sfx);
  const resize = (): void => scene.resize(sizeCanvas());
  resize();
  window.addEventListener('resize', resize);
  const ctx = sceneContext();
  const wake = runLoop(scene, ctx);
  deliver = (event) => {
    scene.handle(event);
    wake();
  };
  lastEvents.forEach((event) => scene.restore(event));
  early.forEach(deliver);
  wireMouse(ctx, () => deliver({ agent: 'claude', session: '', state: 'whip' }));
}

start().catch((error: unknown) => console.error('[renderer] startup failed:', error));
