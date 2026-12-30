/**
 * Shared date and timestamp formatters, driven by the user's My Profile preferences (T-720).
 *
 * Needed because the backend stores and returns UTC timestamps and the UI shows them in one
 * consistent zone and format across screens, whatever the browser's OS zone. The default is the
 * original style (approved T-210): "11 Dec 2026" and "11 Dec 2026, 9:52 AM IST" in Asia/Kolkata.
 * A user may pick another time zone and date format on My Profile; `setDatePreferences()` stores
 * the choice (the auth provider calls it) and every formatter here follows it, so the zone name
 * shown after the time is the real one ("IST", "UTC", "EST"...) and not a fixed "IST".
 * Only what is shown changes; stored and API values stay ISO. `todayIstIso()` (date pickers and
 * the "today" check) and the Dashboard (its own IST day grouping and label) do NOT follow it.
 * The function names keep their historic "IST" suffix so existing imports stay valid.
 */

export const IST_TIME_ZONE = "Asia/Kolkata";

/** The four date styles of the Date Format dropdown; the first is the app's original style. */
export type DateFormatName = "d_mon_yyyy" | "dd_mm_yyyy" | "mm_dd_yyyy" | "yyyy_mm_dd";
export const DEFAULT_DATE_FORMAT: DateFormatName = "d_mon_yyyy";

let currentTimeZone = IST_TIME_ZONE;
let currentDateFormat: DateFormatName = DEFAULT_DATE_FORMAT;

/** True when the browser knows this IANA zone name. */
function isKnownTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/**
 * Remembers the signed-in user's display preferences. An unknown zone falls back to IST.
 * Returns true when something changed, so the caller knows to re-draw dates already on screen.
 */
export function setDatePreferences(timeZone: string | undefined, dateFormat: string | undefined): boolean {
  const nextZone = timeZone && isKnownTimeZone(timeZone) ? timeZone : IST_TIME_ZONE;
  const nextFormat: DateFormatName =
    dateFormat === "dd_mm_yyyy" || dateFormat === "mm_dd_yyyy" || dateFormat === "yyyy_mm_dd"
      ? dateFormat
      : DEFAULT_DATE_FORMAT;
  const changed = nextZone !== currentTimeZone || nextFormat !== currentDateFormat;
  currentTimeZone = nextZone;
  currentDateFormat = nextFormat;
  return changed;
}

/** The zone and format in use now (for the profile screen and tests). */
export function getDatePreferences(): { timeZone: string; dateFormat: DateFormatName } {
  return { timeZone: currentTimeZone, dateFormat: currentDateFormat };
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

/** A cached Intl formatter for the zone: numeric date parts, plus 24h time when asked. */
function formatterFor(timeZone: string, withTime: boolean): Intl.DateTimeFormat {
  const key = `${timeZone}|${withTime}`;
  let formatter = formatterCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" as const } : {}),
    });
    formatterCache.set(key, formatter);
  }
  return formatter;
}

/** Fixed English month names, so the output never depends on the browser's locale data. */
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-11" parts written in the chosen style: "11 Dec 2026", "11/12/2026", "12/11/2026" or "2026-12-11". */
function displayDate(year: string, month: string, day: string): string {
  switch (currentDateFormat) {
    case "dd_mm_yyyy":
      return `${day}/${month}/${year}`;
    case "mm_dd_yyyy":
      return `${month}/${day}/${year}`;
    case "yyyy_mm_dd":
      return `${year}-${month}-${day}`;
    default:
      return `${Number(day)} ${MONTH_NAMES[Number(month) - 1]} ${year}`;
  }
}

/** Short zone name after a time: "IST" for Kolkata, "UTC", otherwise the browser's short name ("EST", "GMT+1"). */
function zoneLabel(timeZone: string, date: Date): string {
  if (timeZone === IST_TIME_ZONE) return "IST";
  if (timeZone === "UTC") return "UTC";
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
    .formatToParts(date)
    .find((candidate) => candidate.type === "timeZoneName");
  return part?.value ?? timeZone;
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function partsMap(
  formatter: Intl.DateTimeFormat,
  date: Date,
): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return parts;
}

/** Formats a UTC ISO timestamp as "11 Dec 2026, 9:52 AM IST" (zone and style from My Profile), or "—" when missing or invalid. */
export function formatDateTimeIST(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const { year, month, day, hour, minute } = partsMap(
    formatterFor(currentTimeZone, true),
    date,
  );
  const hour24 = Number(hour);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const meridiem = hour24 < 12 ? "AM" : "PM";
  return `${displayDate(year, month, day)}, ${hour12}:${minute} ${meridiem} ${zoneLabel(currentTimeZone, date)}`;
}

/**
 * Formats a server timestamp as a calendar date in the chosen zone and style ("11 Dec 2026" by
 * default), or "—" when missing/invalid. Bare date-only strings ("YYYY-MM-DD") are not shifted by
 * any timezone, only re-written.
 */
export function formatDateIST(value: string | null | undefined): string {
  if (!value) return "—";
  const trimmed = value.trim();
  if (DATE_ONLY_PATTERN.test(trimmed)) {
    const [year, month, day] = trimmed.split("-");
    return displayDate(year, month, day);
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return "—";
  const { year, month, day } = partsMap(formatterFor(currentTimeZone, false), date);
  return displayDate(year, month, day);
}

/** Formats a server timestamp as "Dec 2026" (month and year in the chosen zone), or "—" when missing/invalid. */
export function formatMonthYear(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const { year, month } = partsMap(formatterFor(currentTimeZone, false), date);
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

/** Today's IST calendar date as "YYYY-MM-DD"; `now` is a parameter so tests can fix the clock. */
export function todayIstIso(now: Date = new Date()): string {
  const { year, month, day } = partsMap(formatterFor(IST_TIME_ZONE, false), now);
  return `${year}-${month}-${day}`;
}
