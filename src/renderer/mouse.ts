import { MARKS, SCENE_HEIGHT, type Mark } from '../shared/types';
import { say, type Language, type Text } from '../shared/strings';
import { byId, canvas } from './page';
import type { Scene, SessionRow } from './scene';

const TOOLBAR_LINGER_MS = 900;
const SESSIONS_REFRESH_MS = 500;
/** More than this would not fit next to the bot. */
const MAX_SESSIONS_LISTED = 7;
/** How far a bubble can stick out to the left of the last desk, in art pixels. */
const BUBBLE_REACH = 50;
/** How far from a drawn pixel, in art pixels, a click still counts. */
const HIT_SLOP = 2;
const HIT_ALPHA = 128;
/** Pulled back this far, in art pixels, the whip lands at full force. */
const PULL_FOR = 46;
/** How far the dev's clickable area reaches from the edge of the screen, in art pixels. */
const DEV_REACH = 96;

const toolbar = byId('toolbar', HTMLDivElement);
const handle = byId('drag', HTMLButtonElement);
const muteButton = byId('mute', HTMLButtonElement);
const sessionList = byId('sessions', HTMLUListElement);

const BUTTON_TITLES: Record<string, Text> = {
  drag: 'Drag to move',
  whip: 'Whip the bot',
  coffee: 'Bring the bot a coffee',
  mute: 'Mute',
  hide: 'Hide (show again from the tray)',
};

/** Names the buttons in the user's language. */
export function labelToolbar(language: Language, muted: boolean): void {
  muteButton.classList.toggle('off', muted);
  for (const [id, text] of Object.entries(BUTTON_TITLES)) {
    const button = byId(id, HTMLButtonElement);
    button.title = say(language, id === 'mute' && muted ? 'Unmute' : text);
    button.setAttribute('aria-label', button.title);
  }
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

/** What your hands do. */
interface Hands {
  onWhip(x?: number): void;
  /** The whip has been pulled further, or less far. */
  onPull(): void;
  /** You have let go of the whip. */
  onRelease(): void;
  onCoffee(): void;
}

/** Click-through, hover toolbar and dragging. */
export function wireMouse(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  { onWhip, onPull, onRelease, onCoffee }: Hands,
): void {
  const api = window.whipper;
  let interactive = false;
  let dragging = false;
  /** Where you have taken hold of the whip. */
  let grip: { x: number; y: number } | null = null;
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
      dot.style.background = row.color;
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
    for (const limit of scene.limits) {
      const line = document.createElement('li');
      line.className = 'limit';
      line.textContent = limit;
      items.push(line);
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
    if (dragging || grip) return;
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
    if (dragging || grip) return;
    setInteractive(false);
    hideToolbarSoon();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !over(event)) return;
    const { x, y } = toScene(event.clientX, event.clientY);
    if (open(scene.openableAt(x, y)) || scene.fix(x, y) || scene.stroke(x, y)) return;
    if (!scene.grips(x)) return onWhip(x);
    // The whip is in your hand now: pull it back as far as you like, and let go.
    grip = { x, y };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!grip) return;
    const { x, y } = toScene(event.clientX, event.clientY);
    scene.pull(Math.min(1, Math.hypot(x - grip.x, y - grip.y) / PULL_FOR));
    onPull();
  });
  canvas.addEventListener('pointerup', () => {
    if (!grip) return;
    grip = null;
    onRelease();
  });
  canvas.addEventListener('lostpointercapture', () => {
    if (!grip) return;
    grip = null;
    scene.pull(0);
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
