import {
  MARKS,
  MIN_SCENE_WIDTH,
  SCENE_HEIGHT,
  WORKERS,
  type Worker,
  type Mark,
  type OverlayEvent,
  type OverlaySettings,
  type SpriteSources,
  type WhipperApi,
} from '../shared/types';
import { say, type Language, type Text } from '../shared/strings';
import { Sfx } from './audio';
import { Scene, type SessionRow, type Sheets } from './scene';
import { isDark, outfitFor, type Outfit } from './seasons';
import {
  BOT_COLORS,
  BOT_LAYOUT,
  DEV_LAYOUT,
  drawBotSheet,
  drawDevSheet,
  loadSheet,
  type BotAnimation,
  type DevLook,
  type SpriteSheet,
} from './sprites';

declare global {
  interface Window {
    readonly whipper: WhipperApi;
  }
}

const TOOLBAR_LINGER_MS = 900;
const SESSIONS_REFRESH_MS = 500;
/** More than this would not fit next to the bot. */
const MAX_SESSIONS_LISTED = 7;
/** How often to look whether it is dark, or another season. */
const CALENDAR_MS = 60_000;
/** How far a bubble can stick out to the left of the last desk, in art pixels. */
const BUBBLE_REACH = 50;
/** How far from a drawn pixel, in art pixels, a click still counts. */
const HIT_SLOP = 2;
const HIT_ALPHA = 128;
/** How far the dev's clickable area reaches from the edge of the screen, in art pixels. */
const DEV_REACH = 96;

const BUTTON_TITLES: Record<string, Text> = {
  drag: 'Drag to move',
  whip: 'Whip the bot',
  coffee: 'Bring the bot a coffee',
  mute: 'Mute',
  hide: 'Hide (show again from the tray)',
};

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing #${id}`);
  return element;
}

const canvas = byId('scene', HTMLCanvasElement);
const toolbar = byId('toolbar', HTMLDivElement);
const handle = byId('drag', HTMLButtonElement);
const muteButton = byId('mute', HTMLButtonElement);
const sessionList = byId('sessions', HTMLUListElement);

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

const MARK_ICONS: Record<Mark, { path: string; on: Text; off: Text }> = {
  pinned: {
    path: 'M3 0h3v1h-1v3h2v1h-2v4h-1v-4h-2v-1h2v-3h-1z',
    on: 'Let go of this session',
    off: 'Keep this session at a desk',
  },
  muted: {
    path: 'M3 1h1v7H3zM2 2h1v5H2zM0 3h2v3H0zM5 3h1v1H5zM8 3h1v1H8zM6 4h2v1H6zM5 5h1v1H5zM8 5h1v1H8z',
    on: 'Hear this session again',
    off: 'Do not hear this session',
  },
};

function markButton(mark: Mark, on: boolean, language: Language): HTMLButtonElement {
  const icon = MARK_ICONS[mark];
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset['mark'] = mark;
  button.classList.toggle('on', on);
  button.title = say(language, on ? icon.on : icon.off);
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-pressed', String(on));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 9 9');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', icon.path);
  svg.append(path);
  button.append(svg);
  return button;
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

/** From the page to art pixels. */
function toScene(clientX: number, clientY: number): { x: number; y: number } {
  const box = canvas.getBoundingClientRect();
  return {
    x: Math.floor(((clientX - box.left) / box.width) * canvas.width),
    y: Math.floor(((clientY - box.top) / box.height) * SCENE_HEIGHT),
  };
}

/** `reach` is how far the desks extend from the right edge, in art pixels. */
function overScene(
  ctx: CanvasRenderingContext2D,
  clientX: number,
  clientY: number,
  reach: number,
): boolean {
  const { x, y } = toScene(clientX, clientY);
  if (x < 0 || y < 0 || x >= canvas.width || y >= SCENE_HEIGHT) return false;
  // The lash flying past the middle of the screen must not catch clicks.
  if (x > DEV_REACH && x < canvas.width - reach) return false;
  const size = HIT_SLOP * 2 + 1;
  const { data } = ctx.getImageData(x - HIT_SLOP, y - HIT_SLOP, size, size);
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) >= HIT_ALPHA) return true;
  }
  return false;
}

/** Click-through, hover toolbar and dragging. */
function wireMouse(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  onWhip: (x?: number) => void,
  onCoffee: () => void,
): void {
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
  const over = ({ clientX, clientY }: MouseEvent): boolean =>
    overScene(ctx, clientX, clientY, scene.deskWidth + BUBBLE_REACH);
  let listed: SessionRow[] = [];
  const listSessions = (): void => {
    const show = toolbar.classList.contains('visible') && !toolbar.classList.contains('at-dev');
    const { sessions } = scene;
    sessionList.classList.toggle('visible', show && sessions.length > 0);
    if (!show) return;
    // Next to the last desk in use, so that it covers none of them.
    const scale = canvas.clientWidth / canvas.width;
    sessionList.style.right = `${scene.deskWidth * scale}px`;
    listed = sessions.slice(0, MAX_SESSIONS_LISTED);
    const items = listed.map((row) => {
      const item = document.createElement('li');
      item.classList.toggle('open', row.canOpen);
      const dot = document.createElement('i');
      dot.style.background = BOT_COLORS[row.agent].light;
      const text = document.createElement('span');
      text.textContent = `${row.name}: ${row.text}`;
      if (row.canOpen) text.title = say(scene.language, 'Click to open its app');
      item.append(dot, text, ...MARKS.map((mark) => markButton(mark, row.mark === mark, scene.language)));
      return item;
    });
    const hidden = sessions.length - items.length;
    if (hidden > 0) {
      const more = document.createElement('li');
      more.textContent = say(scene.language, 'and {0} more', hidden);
      items.push(more);
    }
    sessionList.replaceChildren(...items);
  };
  const open = (row: SessionRow | null | undefined): boolean => {
    if (!row?.canOpen) return false;
    api.openSession(row.agent, row.session);
    return true;
  };
  // The list is rebuilt all the time, so a click that waits for the button to come up gets lost.
  sessionList.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    const item = event.target.closest('li');
    const row = item && listed[[...sessionList.children].indexOf(item)];
    if (!row) return;
    const clicked = event.target.closest('button')?.dataset['mark'];
    const mark = MARKS.find((one) => one === clicked);
    if (!mark) return void open(row);
    const next = row.mark === mark ? null : mark;
    scene.mark(row, next);
    api.markSession(row.agent, row.session, next);
    listSessions();
  });
  window.setInterval(listSessions, SESSIONS_REFRESH_MS);
  const showToolbar = (): void => {
    window.clearTimeout(hideTimer);
    toolbar.classList.add('visible');
    listSessions();
  };
  const hideToolbarSoon = (): void => {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      toolbar.classList.remove('visible');
      listSessions();
    }, TOOLBAR_LINGER_MS);
  };
  const overToolbar = ({ target }: MouseEvent): boolean =>
    target instanceof Node &&
    [toolbar, sessionList].some((el) => el.classList.contains('visible') && el.contains(target));

  // The main process forwards mouse moves even while clicks fall through to what is below.
  document.addEventListener('mousemove', (event) => {
    if (dragging) return;
    const onToolbar = overToolbar(event);
    const hit = onToolbar || over(event);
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
    if (event.button !== 0 || !over(event)) return;
    const { x, y } = toScene(event.clientX, event.clientY);
    if (!open(scene.openableAt(x, y))) onWhip(x);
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

  byId('whip', HTMLButtonElement).addEventListener('click', () => onWhip());
  byId('coffee', HTMLButtonElement).addEventListener('click', onCoffee);
  muteButton.addEventListener('click', () => api.toggleMute());
  byId('hide', HTMLButtonElement).addEventListener('click', () => {
    toolbar.classList.remove('visible');
    setInteractive(false);
    api.hide();
  });
  document.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    const onBot = event.target === canvas && event.clientX > window.innerWidth / 2;
    if (onBot && over(event)) onCoffee();
  });
}

async function loadSheets(sources: SpriteSources, look: DevLook): Promise<Sheets> {
  const bots = await Promise.all(
    WORKERS.map(async (agent) => [
      agent,
      await loadSheet(sources[agent], BOT_LAYOUT, () => drawBotSheet(agent, look.outfit)),
    ]),
  );
  return {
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
    muteButton.classList.toggle('off', next.muted);
    for (const [button, text] of Object.entries(BUTTON_TITLES)) {
      const title = say(next.language, button === 'mute' && next.muted ? 'Unmute' : text);
      byId(button, HTMLButtonElement).title = title;
      byId(button, HTMLButtonElement).setAttribute('aria-label', title);
    }
  };
  let latest: OverlaySettings | null = null;
  let applySettings = (next: OverlaySettings): void => void (latest = next);
  api.onSettings((next) => applySettings(next));

  const { settings, sprites, lastEvents } = await api.init();
  let current = latest ?? settings;
  showSound(current);
  let outfit: Outfit = outfitFor(new Date());
  const look = (): DevLook => ({ outfit, handle: current.weapon === 'whip' });
  const scene = new Scene(await loadSheets(sprites, look()), sfx, {
    hit: (combo) => api.recordHit(combo),
    coffee: (endedStrike) => api.recordCoffee(endedStrike),
  });
  const dress = async (): Promise<void> => {
    scene.weapon = current.weapon;
    scene.outfit = outfit;
    scene.dark = isDark(new Date());
    scene.sheets = await loadSheets(sprites, look());
  };
  await dress();
  const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
  const showLess = (): void => {
    scene.language = current.language;
    scene.deskLimit = current.desks;
    scene.calm = current.reduceMotion || stillness.matches;
    scene.silenceAfter = current.silenceAfter;
  };
  showLess();
  stillness.addEventListener('change', showLess);
  applySettings = (next) => {
    const rearmed = next.weapon !== current.weapon;
    current = next;
    showSound(next);
    showLess();
    if (rearmed) void dress();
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
  const wake = runLoop(scene, ctx);
  deliver = (event) => {
    scene.handle(event);
    wake();
  };
  lastEvents.forEach((event) => scene.restore(event));
  early.forEach(deliver);
  api.onReminder((event) => {
    scene.remind(event);
    wake();
  });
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
