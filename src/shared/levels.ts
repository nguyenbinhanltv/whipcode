/** How many finished turns a bot needs in a project for each level. */
const TURNS = [0, 3, 10, 25, 50, 100, 200, 400, 700, 1000] as const;

export const MAX_LEVEL = TURNS.length;

/** From 1 to `MAX_LEVEL`. */
export const levelFor = (turns: number): number => TURNS.filter((least) => turns >= least).length;
