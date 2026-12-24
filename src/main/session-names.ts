import type { OverlayEvent } from '../shared/types';
import { RecentMap } from './recent';

/** A session that has been silent for this long gives its number to another one. */
const KEEPS_NUMBER_FOR = 2 * 60 * 60 * 1000;

interface Named {
  /** The project, its worktree and its computer. Only sessions that share both need a number. */
  place: string;
  number: number;
  heard: number;
}

/** Tells sessions in the same project apart: by the title you gave them, or by a number. */
export class SessionNames {
  private readonly named = new RecentMap<Named>();

  constructor(private readonly now = (): number => Date.now()) {}

  /** What to show instead of the project's name, if that is not enough. */
  nick(event: OverlayEvent): string | undefined {
    const { agent, session, project, branch, machine, title } = event;
    const owner = session.split('/')[0] ?? '';
    const key = `${agent}/${owner}`;
    const known = this.named.get(key);
    // A subagent, or an event that does not say where it comes from.
    const place = project === undefined ? known?.place : `${agent}/${project}/${branch ?? ''}/${machine ?? ''}`;
    if (place === undefined) return title;
    const number = this.numberFor(key, place, known);
    if (event.gone && session === owner) this.named.delete(key);
    else this.named.set(key, { place, number, heard: this.now() });
    if (title) return title;
    return number > 1 && project !== undefined ? `${project} ${number}` : undefined;
  }

  private numberFor(key: string, place: string, known: Named | undefined): number {
    const taken = new Set<number>();
    for (const [other, { place: where, number, heard }] of this.named) {
      if (other === key || where !== place) continue;
      if (this.now() - heard < KEEPS_NUMBER_FOR) taken.add(number);
    }
    if (known?.place === place && !taken.has(known.number)) return known.number;
    let number = 1;
    while (taken.has(number)) number += 1;
    return number;
  }
}
