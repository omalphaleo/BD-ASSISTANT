/**
 * Unit tests for shared IST date and timestamp formatters.
 *
 * Needed so UTC timestamps always convert accurately to Asia/Kolkata (+05:30), bare YYYY-MM-DD
 * calendar dates are preserved without timezone shifting, and missing/invalid inputs return "—".
 */
import { afterEach, describe, expect, it } from "vitest";

import {
  formatDateIST,
  formatDateTimeIST,
  setDatePreferences,
  todayIstIso,
} from "@/lib/datetime";

describe("formatDateTimeIST", () => {
  it("converts UTC timestamps to Asia/Kolkata (IST) as 11 Dec 2026, 9:52 AM IST", () => {
    expect(formatDateTimeIST("2026-12-03T05:21:00Z")).toBe("3 Dec 2026, 10:51 AM IST");
    expect(formatDateTimeIST("2026-12-06T18:30:00Z")).toBe("7 Dec 2026, 12:00 AM IST");
    expect(formatDateTimeIST("2031-03-05T09:04:59Z")).toBe("5 Mar 2031, 2:34 PM IST");
  });

  it("uses 12 AM, 12 PM and single-digit hours without a leading zero", () => {
    expect(formatDateTimeIST("2026-12-11T04:22:00Z")).toBe("11 Dec 2026, 9:52 AM IST");
    expect(formatDateTimeIST("2026-12-11T06:30:00Z")).toBe("11 Dec 2026, 12:00 PM IST");
  });

  it("returns a dash for missing or invalid inputs", () => {
    expect(formatDateTimeIST(null)).toBe("—");
    expect(formatDateTimeIST(undefined)).toBe("—");
    expect(formatDateTimeIST("")).toBe("—");
    expect(formatDateTimeIST("not a date")).toBe("—");
  });
});

describe("formatDateIST", () => {
  it("converts UTC timestamps to IST calendar dates like 28 Nov 2026 and keeps bare YYYY-MM-DD dates on the same day", () => {
    expect(formatDateIST("2026-11-27T23:30:00Z")).toBe("28 Nov 2026");
    expect(formatDateIST("2026-12-15")).toBe("15 Dec 2026");
    expect(formatDateIST("2026-12-03T05:21:00Z")).toBe("3 Dec 2026");
  });

  it("returns a dash for missing or invalid inputs", () => {
    expect(formatDateIST(null)).toBe("—");
    expect(formatDateIST(undefined)).toBe("—");
    expect(formatDateIST("not a date")).toBe("—");
  });
});

describe("todayIstIso", () => {
  it("returns today's IST date as YYYY-MM-DD", () => {
    expect(todayIstIso(new Date("2026-11-29T19:00:00Z"))).toBe("2026-11-30");
    expect(todayIstIso(new Date("2026-11-29T10:00:00Z"))).toBe("2026-11-29");
  });
});

describe("display preferences from My Profile (T-720)", () => {
  afterEach(() => {
    setDatePreferences("Asia/Kolkata", "d_mon_yyyy"); // back to the defaults for the other tests
  });

  it("writes dates in each of the four styles", () => {
    const value = "2026-12-28T10:00:00Z";
    setDatePreferences("Asia/Kolkata", "dd_mm_yyyy");
    expect(formatDateIST(value)).toBe("28/12/2026");
    setDatePreferences("Asia/Kolkata", "mm_dd_yyyy");
    expect(formatDateIST(value)).toBe("12/28/2026");
    setDatePreferences("Asia/Kolkata", "yyyy_mm_dd");
    expect(formatDateIST(value)).toBe("2026-12-28");
    expect(formatDateIST("2026-12-05")).toBe("2026-12-05"); // date-only strings are re-written, not shifted
  });

  it("uses the chosen zone and shows its own zone name instead of IST", () => {
    setDatePreferences("UTC", "d_mon_yyyy");
    expect(formatDateTimeIST("2026-12-28T10:00:00Z")).toBe("28 Dec 2026, 10:00 AM UTC");
    setDatePreferences("America/New_York", "yyyy_mm_dd");
    expect(formatDateTimeIST("2026-12-28T10:00:00Z")).toBe("2026-12-28, 5:00 AM EST");
  });

  it("reports whether anything changed and ignores an unknown zone or format", () => {
    expect(setDatePreferences("Asia/Kolkata", "d_mon_yyyy")).toBe(false);
    expect(setDatePreferences("UTC", "d_mon_yyyy")).toBe(true);
    expect(setDatePreferences("Mars/Base", "nonsense")).toBe(true); // back to the defaults
    expect(formatDateTimeIST("2026-12-28T10:00:00Z")).toBe("28 Dec 2026, 3:30 PM IST");
  });

  it("never moves todayIstIso, which date pickers rely on", () => {
    setDatePreferences("America/New_York", "dd_mm_yyyy");
    expect(todayIstIso(new Date("2026-12-27T20:00:00Z"))).toBe("2026-12-28");
  });
});
