import type { Worker } from '../shared/types';
import { drawPartyHat, drawRabbitEars } from './dev-art';
import type { Outfit } from './seasons';
import { BOT_LAYOUT, plot, renderSheet, type BotAnimation, type Rect } from './sprites';

/** Body colours per agent. `body` also paints the name plate. */
export const BOT_COLORS: Record<Worker, { body: string; light: string; dark: string }> = {
  claude: { body: '#e07a4b', light: '#f59a6c', dark: '#b9572f' },
  codex: { body: '#2f9e86', light: '#57c4a9', dark: '#1e7261' },
  grok: { body: '#5a6072', light: '#7f869b', dark: '#3e4354' },
  antigravity: { body: '#4b7bec', light: '#7ca2ff', dark: '#2f56b5' },
  cursor: { body: '#2193b8', light: '#52bfe0', dark: '#156a87' },
  copilot: { body: '#cf5793', light: '#ee86b8', dark: '#9c3a6b' },
  opencode: { body: '#b3851a', light: '#dcae44', dark: '#825e0d' },
  other: { body: '#8a5cc2', light: '#b48ae6', dark: '#653f96' },
};

const BOT = {
  white: '#fff8f0',
  shade: '#e9d8c8',
  eye: '#2b2130',
  blush: '#ffb3a0',
  mouth: '#8e2f2f',
  spark: '#ffd166',
  hat: '#e02b3c',
  hatDark: '#a81930',
};

function drawBotFrame(
  agent: Worker,
  outfit: Outfit,
  rect: Rect,
  name: BotAnimation,
  frame: number,
): void {
  const paint = BOT_COLORS[agent];
  const bob = {
    idle: frame === 1 || frame === 2 ? 1 : 0,
    nap: 2 + frame,
    type: frame % 2,
    panic: 0,
    cheer: frame,
    dizzy: 1,
  }[name];
  const sway = name === 'dizzy' ? frame * 2 - 1 : 0;
  const body: Rect = (x, y, w, h, c) => rect(x + sway, y + bob, w, h, c);
  const armsUp = name === 'panic' || name === 'cheer';

  // Little feet: only visible when the bot leaves the chair.
  if (armsUp) {
    rect(17, 39, 7, 4, paint.dark);
    rect(32, 39, 7, 4, paint.dark);
  }

  if (outfit === 'plain') {
    // Antenna with a four-point spark.
    body(27, 8, 2, 5, paint.dark);
    body(27, 2, 2, 6, BOT.spark);
    body(25, 4, 6, 2, BOT.spark);
    body(27, 4, 2, 2, BOT.white);
  }

  // Rounded body. Squashed rows are clipped at the desk line below.
  const bottom = 40 - bob;
  body(16, 12, 24, 1, paint.light);
  body(14, 13, 28, 1, paint.light);
  body(13, 14, 30, 2, paint.body);
  body(12, 16, 32, bottom - 16, paint.body);
  body(40, 16, 4, bottom - 16, paint.dark);
  body(41, 14, 2, 2, paint.dark);
  body(12, 36, 32, bottom - 36, paint.dark);
  if (outfit === 'santa') {
    body(14, 11, 28, 4, BOT.white);
    body(17, 7, 22, 4, BOT.hat);
    body(21, 4, 15, 3, BOT.hat);
    body(27, 2, 9, 2, BOT.hat);
    body(35, 3, 5, 4, BOT.hatDark);
    body(38, 6, 5, 5, BOT.white);
  } else if (outfit === 'tet') {
    // Non la, the conical palm hat.
    for (let row = 0; row < 12; row++) {
      const half = 2 + Math.round(row * 1.75);
      body(28 - half, 3 + row, half * 2, 1, row % 3 === 2 ? '#cfae72' : '#ecd6a0');
    }
  }
  else if (outfit === 'midautumn') drawRabbitEars(body, 18);
  else if (outfit === 'birthday') drawPartyHat(body, 28, 12);
  else if (outfit === 'halloween') {
    // A pumpkin, hollowed out and worn as a cap.
    body(16, 7, 24, 7, '#f08a2c');
    body(14, 9, 28, 5, '#f08a2c');
    for (const x of [19, 27, 35]) body(x, 7, 2, 7, '#c9641a');
    body(14, 13, 28, 1, '#c9641a');
    body(26, 3, 3, 4, '#5a9f4a');
    body(29, 4, 4, 2, '#5a9f4a');
  }
  // Ear caps, which raised arms would cover.
  if (!armsUp) {
    body(9, 20, 3, 8, BOT.white);
    body(9, 26, 3, 2, BOT.shade);
    body(44, 20, 3, 8, BOT.shade);
  }

  // White face plate.
  body(17, 17, 22, 1, BOT.white);
  body(16, 18, 24, 12, BOT.white);
  body(17, 30, 22, 1, BOT.shade);
  // Chest light.
  body(26, 33, 4, 2, name === 'dizzy' ? '#ff4d4d' : BOT.spark);

  drawBotFace(body, name, frame);

  // Arms and white mitts.
  if (armsUp) {
    const wave = name === 'panic' ? (frame === 0 ? [0, 3] : [3, 0]) : [frame, frame];
    const [left = 0, right = 0] = wave;
    rect(7, 12 + left, 4, 18 - left, paint.body);
    rect(9, 27, 4, 5, paint.body);
    rect(45, 12 + right, 4, 18 - right, paint.dark);
    rect(43, 27, 4, 5, paint.dark);
    rect(5, 6 + left, 7, 6, BOT.white);
    rect(44, 6 + right, 7, 6, BOT.white);
    rect(5, 11 + left, 7, 1, BOT.shade);
    rect(44, 11 + right, 7, 1, BOT.shade);
  } else {
    // Typing: the hands take turns and wander over the keys.
    const typing = name === 'type';
    const leftUp = typing && frame % 2 === 0 ? 3 : 0;
    const rightUp = typing && frame % 2 === 1 ? 3 : 0;
    const drift = typing && frame >= 2 ? 3 : 0;
    rect(11 + drift, 34 - leftUp, 5, 7, paint.light);
    rect(40 - drift, 34 - rightUp, 5, 7, paint.body);
    rect(11 + drift, 40 - leftUp, 7, 5, BOT.white);
    rect(38 - drift, 40 - rightUp, 7, 5, BOT.white);
    rect(11 + drift, 44 - leftUp, 7, 1, BOT.shade);
    rect(38 - drift, 44 - rightUp, 7, 1, BOT.shade);
  }
}

function drawBotFace(body: Rect, name: BotAnimation, frame: number): void {
  const eyes = [20, 32] as const;
  switch (name) {
    case 'idle':
    case 'type': {
      const blink = name === 'idle' && frame === 3;
      for (const x of eyes) {
        if (blink) {
          body(x, 23, 4, 1, BOT.eye);
        } else {
          // While typing, the eyes drop to the keyboard.
          const down = name === 'type' ? 1 : 0;
          body(x, 20 + down, 4, 6, BOT.eye);
          body(x + 1, 21 + down, 1, 2, BOT.white);
        }
      }
      if (name === 'type') {
        body(26, 27, 4, 1, BOT.mouth);
      } else {
        body(25, 26, 1, 1, BOT.mouth);
        body(26, 27, 4, 1, BOT.mouth);
        body(30, 26, 1, 1, BOT.mouth);
      }
      break;
    }
    case 'nap':
      for (const x of eyes) {
        body(x - 1, 23, 1, 1, BOT.eye);
        body(x, 24, 4, 1, BOT.eye);
        body(x + 4, 23, 1, 1, BOT.eye);
      }
      body(27, 27, 2, 1 + frame, BOT.mouth);
      break;
    case 'panic':
      for (const x of eyes) {
        body(x - 1, 19, 6, 7, BOT.eye);
        body(x, 20, 4, 5, '#ffffff');
        body(x + 1 + frame, 22, 2, 2, BOT.eye);
      }
      body(25, 26, 6, 4, BOT.mouth);
      body(26, 28, 4, 2, '#ff7b7b');
      break;
    case 'cheer':
      for (const x of eyes) {
        body(x, 21, 4, 1, BOT.eye);
        body(x - 1, 22, 2, 2, BOT.eye);
        body(x + 3, 22, 2, 2, BOT.eye);
      }
      body(24, 25, 8, 2, BOT.mouth);
      body(25, 27, 6, 2, '#ff7b7b');
      break;
    case 'dizzy':
      for (const x of eyes) {
        plot(body, x - 1, 20, ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], { '#': BOT.eye });
      }
      plot(body, 24, 27, ['.##..##.', '#..##..#'], { '#': BOT.mouth });
      // Soot smudges.
      body(17, 19, 2, 1, '#8b8089');
      body(36, 28, 3, 1, '#8b8089');
      body(14, 33, 3, 2, '#4b4048');
      break;
  }
  if (name !== 'dizzy' && name !== 'panic') {
    body(17, 26, 3, 2, BOT.blush);
    body(36, 26, 3, 2, BOT.blush);
  }
}

export function drawBotSheet(agent: Worker, outfit: Outfit): HTMLCanvasElement {
  return renderSheet(BOT_LAYOUT, (rect, name, frame) =>
    drawBotFrame(agent, outfit, rect, name, frame),
  );
}
