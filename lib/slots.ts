/**
 * Booking slot helpers shared by the server and the browser.
 * Facility bookings are made in 30-minute steps.
 */
export const SLOT_MINUTES = 30;
export const MIN_BOOKING_MINUTES = 30;
export const MAX_BOOKING_MINUTES = 180;

const pad = (n: number) => String(n).padStart(2, "0");

/** 510 -> "08:30" */
export function minutesToTime(minutes: number): string {
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}

/** "08:30" or "08:30:00" -> 510 */
export function timeToMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** The part of the day a facility can be booked, aligned to 30-minute slots. */
export function windowMinutes(opening: string, closing: string) {
  const open = timeToMinutes(opening);
  let close = timeToMinutes(closing);
  if (close === 0 && open > 0) close = 24 * 60; // closes at midnight
  return {
    openMin: Math.ceil(open / SLOT_MINUTES) * SLOT_MINUTES,
    closeMin: Math.floor(close / SLOT_MINUTES) * SLOT_MINUTES,
  };
}

/** 30 -> "30 min", 60 -> "1 hour", 90 -> "1.5 hours" */
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/** [30, 60, 90, ... up to max] */
export function durationOptions(maxMinutes = MAX_BOOKING_MINUTES): number[] {
  return Array.from({ length: Math.floor(maxMinutes / SLOT_MINUTES) }, (_, i) => (i + 1) * SLOT_MINUTES);
}
