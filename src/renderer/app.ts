import {
  BIG_TEXT_ROOM,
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
import { BackdropLayer } from './backdrops';
import { drawBotSheet } from './bot-art';
import { drawDevSheet, type DevLook } from './dev-art';
import { labelToolbar, wireMouse } from './mouse';
import { byId, canvas } from './page';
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

interface Loop {
  /** Call after new input: a resting scene should not make a whip wait for its next frame. */
  wake(): void;
  /** Nothing moves while nobody can see it. */
  pause(paused: boolean): void;
}

/** Fits the canvas to the window and returns its width in art pixels. */
function sizeCanvas(others: readonly HTMLCanvasElement[], bigText: boolean): number {
  // Every art pixel must cover a whole number of screen pixels, or fractional display
  // scaling (125%, 175%) makes some wider than others. Round down so the scene fits.
  const dpr = window.devicePixelRatio;
  const height = SCENE_HEIGHT + (bigText ? BIG_TEXT_ROOM : 0);
  const scale = Math.max(1, Math.floor((window.innerHeight / height) * dpr)) / dpr;
  const width = Math.max(MIN_SCENE_WIDTH, Math.floor(window.innerWidth / scale));
  for (const layer of [canvas, ...others]) {
    layer.width = width;
    layer.height = height;
    layer.style.width = `${width * scale}px`;
    layer.style.height = `${height * scale}px`;
  }
  return width;
}

/** The canvas is low-resolution and read on every mouse move, so keep it in main memory. */
function sceneContext(): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2D canvas is not available');
  return context;
}

function runLoop(
  scene: Scene,
  ctx: CanvasRenderingContext2D,
  backdrop: BackdropLayer,
  replay: Replay,
): Loop {
  let paused = false;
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
    backdrop.draw(scene);
    replay.capture(ctx, now, scene.cut);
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
  const wake = (): void => {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (!paused) frame = requestAnimationFrame(tick);
  };
  return {
    wake,
    pause: (next) => {
      paused = next;
      wake();
    },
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
  let outfit: Outfit = outfitFor(new Date(), current.birthday);
  const backdrop = new BackdropLayer(byId('backdrop', HTMLCanvasElement));
  let endsAt = deadline;
  const look = (): DevLook => ({
    character: current.character,
    hair: current.hair,
    hairColor: current.hairColor,
    clothes: current.clothes,
    outfit,
    handle: current.weapon === 'whip',
    // In a mirror the word on it would be the wrong way round, so the scene writes it.
    blankBand: endsAt !== null || current.swapped,
  });
  const scene = new Scene(await loadSheets(sprites, look()), sfx, {
    hit: (hit) => api.recordHit(hit),
    coffee: (endedStrike) => api.recordCoffee(endedStrike),
    stroke: () => api.recordStroke(),
  });
  const dress = async (): Promise<void> => {
    scene.weapon = current.weapon;
    scene.outfit = outfit;
    scene.dark = isDark(new Date());
    scene.sheets = await loadSheets(sprites, look());
    scene.deadline = endsAt;
  };
  await dress();
  const resize = (): void => scene.resize(sizeCanvas([backdrop.canvas], current.bigText));
  const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
  const showLess = (): void => {
    scene.language = current.language;
    scene.deskLimit = current.desks;
    scene.swapped = current.swapped;
    scene.close = current.close;
    scene.stateSigns = current.stateSigns;
    document.body.classList.toggle('swapped', current.swapped);
    document.body.classList.toggle('big-text', current.bigText);
    if (scene.bigText !== current.bigText) {
      scene.bigText = current.bigText;
      resize();
    }
    scene.calm = current.reduceMotion || stillness.matches;
    scene.silenceAfter = current.silenceAfter;
    scene.projects = current.projects;
    scene.officeCat = current.officeCat;
    scene.revenge = current.revenge;
    scene.surprises = current.surprises;
    scene.lines = current.lines;
    backdrop.kind = current.backdrop;
  };
  showLess();
  stillness.addEventListener('change', showLess);
  applySettings = (next) => {
    const lookBefore = JSON.stringify(look());
    const redrawn = next.spriteRevision !== current.spriteRevision;
    current = next;
    showSound(next);
    showLess();
    scene.weapon = next.weapon;
    const before = outfit;
    outfit = outfitFor(new Date(), next.birthday);
    if (outfit === 'birthday' && before !== outfit) scene.congratulate();
    if (redrawn) {
      void api.sprites().then((sources) => {
        sprites = sources;
        return dress();
      });
    } else if (JSON.stringify(look()) !== lookBefore) {
      void dress();
    }
  };
  window.setInterval(() => {
    const now = new Date();
    scene.dark = isDark(now);
    const next = outfitFor(now, current.birthday);
    if (next === outfit) return;
    outfit = next;
    if (outfit === 'birthday') scene.congratulate();
    void dress();
  }, CALENDAR_MS);

  resize();
  window.addEventListener('resize', resize);
  const ctx = sceneContext();
  const replay = new Replay();
  const { wake, pause } = runLoop(scene, ctx, backdrop, replay);
  if (outfit === 'birthday') scene.congratulate();
  // The page cannot see this for itself: macOS keeps drawing panels that are hidden.
  api.onShown((shown) => {
    pause(!shown);
    if (!shown) sfx.accompany(false);
  });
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
      .save(scene.dark, backdrop)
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
  wireMouse(ctx, scene, {
    onWhip: (x) => {
      scene.whip(x);
      wake();
    },
    onPull: wake,
    onRelease: () => {
      scene.release();
      wake();
    },
    onCoffee: () => {
      scene.coffee();
      wake();
    },
  });
}

start().catch((error: unknown) => console.error('[renderer] startup failed:', error));
