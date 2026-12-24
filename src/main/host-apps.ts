import { execFile } from 'node:child_process';
import type { OverlayEvent } from '../shared/types';
import { RecentMap } from './recent';

type Session = Pick<OverlayEvent, 'agent' | 'session'>;

const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{2,120}$/;

/**
 * Remembers which app each session runs in, so a click can bring that app to the front. The
 * hooks send the bundle id macOS puts into the environment of everything an app starts. There
 * is nothing like it on Windows.
 */
export class HostApps {
  private readonly apps = new RecentMap<string>();

  constructor(
    private readonly open = (id: string): void => {
      execFile('/usr/bin/open', ['-b', id], (error) => {
        if (error) console.warn('[open]', error.message);
      });
    },
  ) {}

  remember({ agent, session }: Session, id: unknown): void {
    if (typeof id === 'string' && BUNDLE_ID.test(id)) this.apps.set(`${agent}/${session}`, id);
  }

  has({ agent, session }: Session): boolean {
    return this.apps.has(`${agent}/${session}`);
  }

  /** Returns whether there was an app to open. */
  show({ agent, session }: Session): boolean {
    const id = this.apps.get(`${agent}/${session}`);
    if (id === undefined) return false;
    this.open(id);
    return true;
  }
}
