// Shift time helpers shared by Convex functions and the Next.js app.
//
// A shift stores `date` as a timestamp for its calendar day (the shift form
// saves UTC midnight of the picked date) and `startTime` / `endTime` as local
// "HH:MM" wall-clock strings in the organization's time zone. These helpers
// turn that into real instants, so reminders fire at the right moment and
// calendar files land at the right time.

export const DEFAULT_TIME_ZONE = "America/Chicago";

const HOUR_MS = 3_600_000;

export function parseHHMM(value: string): { h: number; m: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return { h, m };
}

/** The shift's calendar day, read in UTC (how the shift form stores it). */
export function shiftDay(date: number): { y: number; mo: number; d: number } {
  const dt = new Date(date);
  return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth(), d: dt.getUTCDate() };
}

/** Offset in ms of `timeZone` from UTC at `instant` (positive east of UTC). */
function zoneOffsetMs(instant: number, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(instant));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
    const asUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour") % 24,
      get("minute"),
      get("second")
    );
    return asUtc - Math.floor(instant / 1000) * 1000;
  } catch {
    // Unknown zone or no Intl time zone data: treat as UTC rather than fail.
    return 0;
  }
}

/** The instant a local wall-clock time happens in `timeZone`. */
export function zonedTimeToInstant(
  y: number,
  mo: number,
  d: number,
  h: number,
  m: number,
  timeZone: string
): number {
  const guess = Date.UTC(y, mo, d, h, m);
  let result = guess - zoneOffsetMs(guess, timeZone);
  // Second pass settles times near a daylight-saving change.
  result = guess - zoneOffsetMs(result, timeZone);
  return result;
}

export function shiftStartInstant(
  shift: { date: number; startTime: string },
  timeZone: string
): number {
  const t = parseHHMM(shift.startTime) ?? { h: 9, m: 0 };
  const { y, mo, d } = shiftDay(shift.date);
  return zonedTimeToInstant(y, mo, d, t.h, t.m, timeZone);
}

export function shiftEndInstant(
  shift: { date: number; startTime: string; endTime: string },
  timeZone: string
): number {
  const start = shiftStartInstant(shift, timeZone);
  const s = parseHHMM(shift.startTime);
  const e = parseHHMM(shift.endTime);
  if (!s || !e) return start + 2 * HOUR_MS;
  let minutes = e.h * 60 + e.m - (s.h * 60 + s.m);
  if (minutes <= 0) minutes += 24 * 60; // overnight shift
  return start + minutes * 60_000;
}

/** Scheduled length of a shift in hours (used when nobody checked in). */
export function shiftDurationHours(shift: { startTime: string; endTime: string }): number {
  const s = parseHHMM(shift.startTime);
  const e = parseHHMM(shift.endTime);
  if (!s || !e) return 0;
  let minutes = e.h * 60 + e.m - (s.h * 60 + s.m);
  if (minutes <= 0) minutes += 24 * 60;
  return Math.round((minutes / 60) * 100) / 100;
}

/** "8:00 AM" from "08:00". */
export function formatClock(value: string): string {
  const t = parseHHMM(value);
  if (!t) return value;
  const suffix = t.h >= 12 ? "PM" : "AM";
  const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
  return `${h12}:${String(t.m).padStart(2, "0")} ${suffix}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "Sat, Dec 5, 2026" for the shift's calendar day. Built by hand rather than
 * with Intl so the server (emails) and the browser always agree.
 */
export function formatShiftDay(date: number, style: "long" | "short" = "long"): string {
  const dt = new Date(date);
  const base = `${WEEKDAYS[dt.getUTCDay()]}, ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
  return style === "long" ? `${base}, ${dt.getUTCFullYear()}` : base;
}

/** "Sat, Dec 5, 2026 · 8:00 AM – 12:00 PM" */
export function formatShiftWhen(shift: { date: number; startTime: string; endTime: string }): string {
  return `${formatShiftDay(shift.date)} · ${formatClock(shift.startTime)} – ${formatClock(shift.endTime)}`;
}

/** Compact UTC stamp for calendar files and links: 20261205T140000Z */
export function toCalendarStamp(instant: number): string {
  return new Date(instant).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}
