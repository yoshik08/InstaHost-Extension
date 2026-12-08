/**
 * When Messages-only mode applies (msg.messages-only-schedules, PRD
 * "Scheduled focus profiles"). Fixed presets in local time; a window that
 * ends earlier than it starts runs past midnight.
 */
export interface FocusWindow {
  /** Days the window starts on, 0 = Sunday. */
  days: readonly number[];
  /** Minutes after midnight. */
  from: number;
  to: number;
}

const WEEKDAYS = [1, 2, 3, 4, 5];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** Choice values (stored numbers) to windows; 0 is always. Keep the catalog's choices in step. */
export const SCHEDULES: Readonly<Record<number, { label: string; window: FocusWindow | null }>> = {
  0: { label: 'Always', window: null },
  1: { label: 'Work hours (Monday to Friday, 9:00–17:00)', window: { days: WEEKDAYS, from: 9 * 60, to: 17 * 60 } },
  2: { label: 'School hours (Monday to Friday, 8:00–15:00)', window: { days: WEEKDAYS, from: 8 * 60, to: 15 * 60 } },
  3: { label: 'Evenings and nights (every day, 21:00–7:00)', window: { days: EVERY_DAY, from: 21 * 60, to: 7 * 60 } },
  4: { label: 'Weekends (Saturday and Sunday, all day)', window: { days: [0, 6], from: 0, to: 24 * 60 } },
};

const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

/** Whether the schedule applies at this moment. */
export function scheduleActive(choice: number, date: Date): boolean {
  const window = SCHEDULES[choice]?.window ?? null;
  if (!window) return true;
  const day = date.getDay();
  const now = minutesOf(date);
  if (window.from < window.to) return window.days.includes(day) && now >= window.from && now < window.to;
  // Past midnight: the evening part belongs to today, the morning part to the day before.
  const yesterday = (day + 6) % 7;
  return (window.days.includes(day) && now >= window.from) || (window.days.includes(yesterday) && now < window.to);
}

/** Milliseconds until the next window edge (start or end), or null for Always. */
export function msUntilNextEdge(choice: number, date: Date): number | null {
  const window = SCHEDULES[choice]?.window ?? null;
  if (!window) return null;
  let best: number | null = null;
  for (let offset = 0; offset <= 8; offset++) {
    const base = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
    for (const minutes of [window.from, window.to]) {
      const edge = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, minutes).getTime();
      if (edge > date.getTime() && (best === null || edge < best)) best = edge;
    }
  }
  return best === null ? null : best - date.getTime();
}
