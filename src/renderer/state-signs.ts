import type { AgentStatus } from './agents';

/** Shapes for the states, for everyone who cannot tell them apart by colour. */
export const STATE_SIGNS = {
  works: { color: '#3b6fd1', rows: ['#......', '###....', '#####..', '#######', '#####..', '###....', '#......'] },
  asks: { color: '#b3541e', rows: ['...#...', '..###..', '.##.##.', '###.###', '.#####.', '..#.#..', '...#...'] },
  done: { color: '#1f8a55', rows: ['.......', '......#', '.....##', '#...##.', '##.##..', '.###...', '..#....'] },
  failed: { color: '#d11f33', rows: ['##...##', '###.###', '.#####.', '..###..', '.#####.', '###.###', '##...##'] },
  rests: { color: '#5a6078', rows: ['.......', '##...##', '##...##', '##...##', '##...##', '##...##', '.......'] },
} as const;
export type StateSign = keyof typeof STATE_SIGNS;

export function signOf({ state, label }: Pick<AgentStatus, 'state' | 'label'>): StateSign {
  if (state === 'idle') return label === null ? 'rests' : 'asks';
  return ({ working: 'works', done: 'done', error: 'failed' } as const)[state];
}

/** The outline of a shape for an SVG of 7 by 7. */
export const signPath = (sign: StateSign): string =>
  STATE_SIGNS[sign].rows
    .flatMap((row, y) => [...row].flatMap((dot, x) => (dot === '#' ? [`M${x} ${y}h1v1h-1z`] : [])))
    .join('');
