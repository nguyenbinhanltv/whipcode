import type { Store } from './store';

const DAY_MS = 24 * 60 * 60_000;
const WEEK_MS = 7 * DAY_MS;

/** Asks for a new version once a week, and only if you want that. */
export class UpdateWatch {
  /** The newer version, once there is one. */
  found: string | null = null;
  private asking = false;

  constructor(
    private readonly store: Pick<Store, 'get' | 'set'>,
    private readonly find: () => Promise<string | null>,
    private readonly onFound: (version: string) => void,
  ) {}

  /** Call this now and then. */
  async check(now = Date.now()): Promise<void> {
    if (!this.store.get('checkUpdates') || this.asking) return;
    // A clock that was set back must not stop it for good.
    const since = Math.abs(now - this.store.get('updateChecked'));
    if (since < WEEK_MS) return;
    this.asking = true;
    try {
      const version = await this.find();
      this.store.set('updateChecked', now);
      if (version === null || version === this.found) return;
      this.found = version;
      this.onFound(version);
    } catch (error) {
      // Probably offline. Tomorrow is soon enough.
      this.store.set('updateChecked', now - WEEK_MS + DAY_MS);
      console.warn('[update]', error);
    } finally {
      this.asking = false;
    }
  }
}
