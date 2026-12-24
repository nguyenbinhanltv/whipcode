/** Whether version `a` (`1.2.3`, with or without a leading `v`) comes after `b`. */
export function isNewer(a: string, b: string): boolean {
  const parts = (version: string): number[] =>
    version.replace(/^v/, '').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}
