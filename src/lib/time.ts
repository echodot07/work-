/**
 * Small timezone-aware helpers built on Intl, so server rendering and the
 * browser agree on what "today" means for a workspace.
 */

export const DEFAULT_TZ = "America/New_York";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Offset (ms) of `tz` relative to UTC at instant `date`. */
export function tzOffsetMs(date: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Calendar date (y, m, d) of an instant in `tz`. */
export function zonedYmd(date: Date, tz: string): { y: number; m: number; d: number } {
  const shifted = new Date(date.getTime() + tzOffsetMs(date, tz));
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1, d: shifted.getUTCDate() };
}

/** The instant for wall-clock time h:mm on (y, m, d) in `tz`. */
export function zonedInstant(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const guess = new Date(Date.UTC(y, m - 1, d, h, min));
  const offset = tzOffsetMs(guess, tz);
  const result = new Date(guess.getTime() - offset);
  // Correct across DST transitions.
  const offset2 = tzOffsetMs(result, tz);
  return offset2 === offset ? result : new Date(guess.getTime() - offset2);
}

export function startOfZonedDay(date: Date, tz: string): Date {
  const { y, m, d } = zonedYmd(date, tz);
  return zonedInstant(y, m, d, 0, 0, tz);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY);
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MIN);
}

export function isSameZonedDay(a: Date, b: Date, tz: string): boolean {
  const x = zonedYmd(a, tz);
  const y = zonedYmd(b, tz);
  return x.y === y.y && x.m === y.m && x.d === y.d;
}

export function formatTime(iso: string | Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function formatDay(iso: string | Date, tz: string, opts: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", ...opts }).format(
    new Date(iso),
  );
}

export function formatDateTime(iso: string | Date, tz: string): string {
  return `${formatDay(iso, tz)} · ${formatTime(iso, tz)}`;
}

/** "in 1h 40m", "2h ago", "tomorrow 10:00 AM"… relative to `now`. */
export function relativeLabel(iso: string, now: Date, tz: string): string {
  const t = new Date(iso);
  const diff = t.getTime() - now.getTime();
  const abs = Math.abs(diff);
  if (abs < MIN) return "now";
  if (abs < HOUR) {
    const m = Math.round(abs / MIN);
    return diff > 0 ? `in ${m} min` : `${m} min ago`;
  }
  if (abs < 12 * HOUR && isSameZonedDay(t, now, tz)) {
    const h = Math.floor(abs / HOUR);
    const m = Math.round((abs % HOUR) / MIN);
    const span = m ? `${h}h ${m}m` : `${h}h`;
    return diff > 0 ? `in ${span}` : `${span} ago`;
  }
  if (isSameZonedDay(t, now, tz)) return `today ${formatTime(t, tz)}`;
  if (isSameZonedDay(t, addDays(now, 1), tz)) return `tomorrow ${formatTime(t, tz)}`;
  if (isSameZonedDay(t, addDays(now, -1), tz)) return `yesterday ${formatTime(t, tz)}`;
  return formatDateTime(t, tz);
}

export const durations = { MIN, HOUR, DAY };
