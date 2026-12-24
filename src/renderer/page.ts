/** The elements of `index.html`. A missing one is a mistake in the build, so say so at once. */
export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing #${id}`);
  return element;
}

export const canvas = byId('scene', HTMLCanvasElement);
