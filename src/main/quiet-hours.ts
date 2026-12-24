export interface QuietHours {
  /** `HH:MM`, local time. `to` may be earlier than `from`, which means the next morning. */
  from: string;
  to: string;
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function minutes(time: string): number {
  const [, hours, mins] = TIME.exec(time) ?? [];
  return Number(hours) * 60 + Number(mins);
}

export function parseQuietHours(value: unknown): QuietHours | null {
  const { from, to } = (value ?? {}) as Record<string, unknown>;
  if (typeof from !== 'string' || typeof to !== 'string') return null;
  return TIME.test(from) && TIME.test(to) && from !== to ? { from, to } : null;
}

export function isQuiet(hours: QuietHours | null, now = new Date()): boolean {
  if (!hours) return false;
  const time = now.getHours() * 60 + now.getMinutes();
  const from = minutes(hours.from);
  const to = minutes(hours.to);
  return from < to ? time >= from && time < to : time >= from || time < to;
}
