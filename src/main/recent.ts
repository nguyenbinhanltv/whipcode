/** Sessions can vanish without saying goodbye, so nothing may keep one entry for each forever. */
const LIMIT = 200;

/** A map that remembers the most recently set keys, oldest first. */
export class RecentMap<V> extends Map<string, V> {
  override set(key: string, value: V): this {
    this.delete(key);
    super.set(key, value);
    if (this.size > LIMIT) this.delete(this.keys().next().value as string);
    return this;
  }
}
