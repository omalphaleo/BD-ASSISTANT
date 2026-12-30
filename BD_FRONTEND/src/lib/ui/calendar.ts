/**
 * Plain calendar-date helpers for the shared DatePicker (task T-725).
 *
 * Needed so a chosen day is the same day everywhere: dates are "YYYY-MM-DD" strings and every
 * calculation uses UTC arithmetic on the year, month and day only, so a time zone or daylight
 * saving change can never shift the day. Pure functions, no clock (the caller passes "today").
 */

/** A calendar day as "YYYY-MM-DD". */
export type IsoDay = string;

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Two-letter headings of the weekday row, Sunday first. */
export const WEEKDAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** The earliest year a typed date may have (a half-typed year such as 0002 is refused). */
export const MIN_YEAR = 1900;
const DISPLAY_PATTERN = /^(\d{2})-(\d{2})-(\d{4})$/;

const pad = (value: number, width: number) => String(value).padStart(width, "0");

/** Builds "YYYY-MM-DD" from numbers (month 1 to 12). */
export function toIso(year: number, month: number, day: number): IsoDay {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Splits "YYYY-MM-DD" into numbers. */
export function partsOf(day: IsoDay): { year: number; month: number; day: number } {
  const [year, month, date] = day.split("-").map(Number);
  return { year, month, day: date };
}

/** Days in a month (month 1 to 12), leap years included. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Weekday of a day, 0 for Sunday to 6 for Saturday. */
export function weekdayOf(day: IsoDay): number {
  const { year, month, day: date } = partsOf(day);
  return new Date(Date.UTC(year, month - 1, date)).getUTCDay();
}

/** The day `count` days later (negative for earlier). */
export function addDays(day: IsoDay, count: number): IsoDay {
  const { year, month, day: date } = partsOf(day);
  const moved = new Date(Date.UTC(year, month - 1, date + count));
  return toIso(moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate());
}

/** The same day number `count` months later, cut back to the month's last day when it is shorter. */
export function addMonths(day: IsoDay, count: number): IsoDay {
  const { year, month, day: date } = partsOf(day);
  const index = year * 12 + (month - 1) + count;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  return toIso(nextYear, nextMonth, Math.min(date, daysInMonth(nextYear, nextMonth)));
}

/** "28-12-2026" for "2026-12-28"; an empty string for no day. */
export function formatDisplay(day: IsoDay | undefined): string {
  if (!day) return "";
  const { year, month, day: date } = partsOf(day);
  return `${pad(date, 2)}-${pad(month, 2)}-${pad(year, 4)}`;
}

/** "2026-12-28" for a typed "28-12-2026"; null when the text is not a real date (31-02-2026, 00-01-2026). */
export function parseDisplay(text: string): IsoDay | null {
  const match = DISPLAY_PATTERN.exec(text.trim());
  if (!match) return null;
  const date = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < MIN_YEAR || month < 1 || month > 12 || date < 1 || date > daysInMonth(year, month)) return null;
  return toIso(year, month, date);
}

/** The 42 days (six weeks, Sunday first) that fill the month grid of a month (month 1 to 12). */
export function monthGrid(year: number, month: number): IsoDay[] {
  const first = toIso(year, month, 1);
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

/** "Monday, 28 December 2026": the full date a screen reader announces. */
export function spokenDate(day: IsoDay): string {
  const { year, month, day: date } = partsOf(day);
  return `${WEEKDAY_NAMES[weekdayOf(day)]}, ${date} ${MONTH_NAMES[month - 1]} ${year}`;
}

/** True when `day` lies outside the allowed range (either end may be missing). */
export function isBlocked(day: IsoDay, min?: IsoDay, max?: IsoDay): boolean {
  return Boolean((min && day < min) || (max && day > max));
}

/** Moves `day` to the nearest allowed day. */
export function clampDay(day: IsoDay, min?: IsoDay, max?: IsoDay): IsoDay {
  if (min && day < min) return min;
  if (max && day > max) return max;
  return day;
}
