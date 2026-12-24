import {
  MIN_SCENE_WIDTH,
  SCENE_HEIGHT,
  WORKERS,
  type OverlayEvent,
  type OverlaySettings,
  type SpriteSources,
  type WhipperApi,
  type Worker,
} from '../shared/types';
import { Sfx } from './audio';
import { drawBotSheet } from './bot-art';
import { drawDevSheet, type DevLook } from './dev-art';
import { labelToolbar, wireMouse } from './mouse';
import { canvas } from './page';
import { Replay } from './replay';
import { Scene, type Sheets } from './scene';
import { isDark, outfitFor, type Outfit } from './seasons';
import { BOT_LAYOUT, DEV_LAYOUT, loadSheet, type BotAnimation, type SpriteSheet } from './sprites';

declare global {
  interface Window {
    readonly whipper: WhipperApi;
  }
}

/** How often to look whether it is dark, or another season. */
const CALENDAR_MS = 60_000;
/** Fits the canvas to the window and returns its width in art pixels. */
function sizeCanvas(): number {
  // Every art pixel must cover a whole number of screen pixels, or fractional display
  // scaling (125%, 175%) makes some wider than others. Round down so the scene fits.
  const dpr = window.devicePixelRatio;
  const scale = Math.max(1, Math.floor((window.innerHeight / SCENE_HEIGHT) * dpr)) / dpr;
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

function runLoop(scene: Scene, ctx: CanvasRenderingContext2D, replay: Replay): () => void {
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
    replay.capture(ctx, now);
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

async function loadSheets(sources: SpriteSources, look: DevLook): Promise<Sheets> {
  const bots = await Promise.all(
    WORKERS.map(async (agent) => [
      agent,
      await loadSheet(sources[agent], BOT_LAYOUT, () => drawBotSheet(agent, look.outfit)),
    ]),
  );
  return {
    band: sources.dev === null,
    dev: await loadSheet(sources.dev, DEV_LAYOUT, () => drawDevSheet(look)),
    bots: Object.fromEntries(bots) as Record<Worker, SpriteSheet<BotAnimation>>,
  };
}

async function start(): Promise<void> {
  const api = window.whipper;
  const sfx = new Sfx();

  // Subscribe before the first await so nothing sent during startup is lost.
  const early: OverlayEvent[] = [];
  let deliver = (event: OverlayEvent): void => void early.push(event);
  api.onEvent((event) => deliver(event));
  const showSound = (next: OverlaySettings): void => {
    sfx.configure(next);
    labelToolbar(next.language, next.muted);
  };
  let latest: OverlaySettings | null = null;
  let applySettings = (next: OverlaySettings): void => void (latest = next);
  api.onSettings((next) => applySettings(next));

  const { settings, lastEvents, deadline, usages, ...initial } = await api.init();
  let { sprites } = initial;
  let current = latest ?? settings;
  showSound(current);
  let outfit: Outfit = outfitFor(new Date());
  let endsAt = deadline;
  const look = (): DevLook => ({
    character: current.character,
    hair: current.hair,
    hairColor: current.hairColor,
    clothes: current.clothes,
    outfit,
    handle: current.weapon === 'whip',
    blankBand: endsAt !== null,
  });
  const scene = new Scene(await loadSheets(sprites, look()), sfx, {
    hit: (combo) => api.recordHit(combo),
    coffee: (endedStrike) => api.recordCoffee(endedStrike),
  });
  const dress = async (): Promise<void> => {
    scene.weapon = current.weapon;
    scene.outfit = outfit;
    scene.dark = isDark(new Date());
    scene.sheets = await loadSheets(sprites, look());
    scene.deadline = endsAt;
  };
  await dress();
  const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
  const showLess = (): void => {
    scene.language = current.language;
    scene.deskLimit = current.desks;
    scene.calm = current.reduceMotion || stillness.matches;
    scene.silenceAfter = current.silenceAfter;
    scene.projects = current.projects;
  };
  showLess();
  stillness.addEventListener('change', showLess);
  applySettings = (next) => {
    const before = JSON.stringify(look());
    const redrawn = next.spriteRevision !== current.spriteRevision;
    current = next;
    showSound(next);
    showLess();
    scene.weapon = next.weapon;
    if (redrawn) {
      void api.sprites().then((sources) => {
        sprites = sources;
        return dress();
      });
    } else if (JSON.stringify(look()) !== before) {
      void dress();
    }
  };
  window.setInterval(() => {
    const now = new Date();
    scene.dark = isDark(now);
    if (outfitFor(now) === outfit) return;
    outfit = outfitFor(now);
    void dress();
  }, CALENDAR_MS);

  const resize = (): void => scene.resize(sizeCanvas());
  resize();
  window.addEventListener('resize', resize);
  const ctx = sceneContext();
  const replay = new Replay();
  const wake = runLoop(scene, ctx, replay);
  deliver = (event) => {
    scene.handle(event);
    wake();
  };
  lastEvents.forEach((event) => scene.restore(event));
  usages.forEach((usage) => scene.measure(usage, true));
  early.forEach(deliver);
  api.onUsage((usage) => scene.measure(usage));
  api.onDeadline((next) => {
    endsAt = next;
    void dress().then(wake);
  });
  api.onAlarm(() => {
    scene.alarm();
    wake();
  });
  api.onCaptureReplay(() => {
    replay
      .save(scene.dark)
      .then((gif) => api.saveReplay(gif))
      .catch((error: unknown) => console.error('[replay]', error));
  });
  api.onReminder((event) => {
    scene.remind(event);
    wake();
  });
  api.onBanner((banner) => {
    scene.announce(banner);
    wake();
  });
  api.onMark((agent, session, mark) => {
    scene.mark({ agent, session }, mark);
    wake();
  });
  api.onSound((sound) => sfx.tune(sound));
  api.onAchievement((title) => {
    scene.celebrate(title);
    wake();
  });
  wireMouse(
    ctx,
    scene,
    (x) => {
      scene.whip(x);
      wake();
    },
    () => {
      scene.coffee();
      wake();
    },
  );
}

start().catch((error: unknown) => console.error('[renderer] startup failed:', error));
