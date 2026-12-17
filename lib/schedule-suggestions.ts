// Suggests posting times only from when the user has already published.
// It knows nothing about reach or engagement, so it must never be shown as a "best time".

export const MIN_POSTS = 5;
const MAX_SLOTS = 3;
const STEP_MS = 15 * 60 * 1000;
const STEPS_AHEAD = 8 * 24 * 4;

export interface TimeSlot {
  next: Date;
  count: number;
}

export interface ScheduleSuggestion {
  status: 'not_enough' | 'no_pattern' | 'ok';
  total: number;
  slots: TimeSlot[];
}

export function suggestTimes(publishedAt: string[], timeZone: string, now = new Date()): ScheduleSuggestion {
  const format = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const read = (date: Date) => {
    const part = (type: string) => format.formatToParts(date).find((p) => p.type === type)?.value ?? '';
    return { slot: `${part('weekday')} ${part('hour')}`, minute: Number(part('minute')) };
  };

  const dates = publishedAt.map((value) => new Date(value)).filter((date) => !Number.isNaN(date.getTime()) && date <= now);
  if (dates.length < MIN_POSTS) return { status: 'not_enough', total: dates.length, slots: [] };

  const counts: Record<string, number> = {};
  dates.forEach((date) => {
    const { slot } = read(date);
    counts[slot] = (counts[slot] ?? 0) + 1;
  });
  // One post in an hour is not a habit
  const top = Object.entries(counts).filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).slice(0, MAX_SLOTS);
  if (!top.length) return { status: 'no_pattern', total: dates.length, slots: [] };

  const wanted = new Map(top);
  const slots: TimeSlot[] = [];
  const start = Math.floor(now.getTime() / STEP_MS) * STEP_MS;
  for (let i = 1; i <= STEPS_AHEAD && wanted.size; i++) {
    const next = new Date(start + i * STEP_MS);
    const { slot, minute } = read(next);
    const count = wanted.get(slot);
    if (minute !== 0 || count === undefined) continue;
    slots.push({ next, count });
    wanted.delete(slot);
  }
  return { status: 'ok', total: dates.length, slots: slots.sort((a, b) => b.count - a.count) };
}
