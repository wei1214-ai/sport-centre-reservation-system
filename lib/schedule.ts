/**
 * Pure calendar helpers for class scheduling.
 *
 * These functions work on `yyyy-MM-dd` strings only and use UTC-midnight dates
 * for the arithmetic, so the result never shifts with the server timezone.
 * Wall-clock -> instant conversion still goes through combineLocalDateTime().
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Parses a calendar date into a UTC-midnight Date. Returns null if invalid. */
export function parseCalendarDate(value: string): Date | null {
  const match = DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/** Formats a UTC-midnight Date back into `yyyy-MM-dd`. */
export function toCalendarDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Weekday of a calendar date: 0 = Sunday … 6 = Saturday. */
export function calendarWeekday(value: string): number | null {
  return parseCalendarDate(value)?.getUTCDay() ?? null;
}

/**
 * Expands a weekly pattern into concrete dates.
 *
 * Starts at `startDate` and keeps every day whose weekday is in `weekdays`,
 * until `count` dates have been produced. A year-and-a-bit is scanned at most,
 * which is plenty for a monthly plan (max 31 sessions).
 */
export function buildWeeklyDates(
  startDate: string,
  weekdays: number[],
  count: number,
): string[] {
  const start = parseCalendarDate(startDate);
  const wanted = new Set(weekdays);
  if (!start || !wanted.size || count < 1) return [];

  const out: string[] = [];
  const cursor = new Date(start.getTime());
  // 62 weeks covers any sensible weekly plan, even one weekday x 31 sessions.
  for (let index = 0; index < 434 && out.length < count; index += 1) {
    if (wanted.has(cursor.getUTCDay())) out.push(toCalendarDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/** Short `d/m` label used in confirmation messages. */
export function shortCalendarDate(value: string): string {
  const date = parseCalendarDate(value);
  if (!date) return value;
  return `${date.getUTCDate()}/${date.getUTCMonth() + 1}`;
}

export const WEEKDAY_SHORT = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Human label for a session row, e.g. `Fri 4 Dec`. */
export function formatScheduleDate(value: string): string {
  const date = parseCalendarDate(value);
  if (!date) return value;
  return `${WEEKDAY_SHORT[date.getUTCDay()]} ${date.getUTCDate()} ${
    MONTH_SHORT[date.getUTCMonth()]
  }`;
}
