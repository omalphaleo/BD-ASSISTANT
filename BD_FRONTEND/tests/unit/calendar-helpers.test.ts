/**
 * Unit tests for the plain calendar-date helpers behind the DatePicker (task T-725).
 *
 * Needed so typed dates are checked properly (31-02, leap years, half-typed years), month moves
 * cut to the month's last day, the month grid starts on Sunday, and no calculation can shift a day.
 */
import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  clampDay,
  daysInMonth,
  formatDisplay,
  isBlocked,
  monthGrid,
  parseDisplay,
  spokenDate,
} from "@/lib/ui/calendar";

describe("parseDisplay and formatDisplay", () => {
  it("reads real dates and writes them back the same way", () => {
    expect(parseDisplay("28-12-2026")).toBe("2026-12-28");
    expect(parseDisplay("29-02-2028")).toBe("2028-02-29");
    expect(formatDisplay("2026-12-05")).toBe("05-12-2026");
    expect(formatDisplay(undefined)).toBe("");
  });

  it("refuses impossible, half-typed and mis-shaped dates", () => {
    for (const text of ["31-02-2026", "29-02-2027", "00-01-2026", "10-13-2026", "10-03-0002", "1-3-2026", "2026-03-10", ""]) {
      expect(parseDisplay(text)).toBeNull();
    }
  });
});

describe("day arithmetic", () => {
  it("adds days across months and years without any time zone", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30"); // a daylight saving date somewhere
  });

  it("adds months and cuts to the last day of a shorter month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(daysInMonth(2028, 2)).toBe(29);
  });
});

describe("month grid and spoken date", () => {
  it("has 42 days starting on the Sunday on or before the 1st", () => {
    const grid = monthGrid(2026, 12); // 1 Dec 2026 is a Tuesday
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe("2026-11-29");
    expect(grid[2]).toBe("2026-12-01");
  });

  it("says the full date", () => {
    expect(spokenDate("2026-12-28")).toBe("Monday, 28 December 2026");
  });
});

describe("blocked days", () => {
  it("blocks days outside min and max and clamps to the range", () => {
    expect(isBlocked("2026-12-09", "2026-12-10", "2026-12-20")).toBe(true);
    expect(isBlocked("2026-12-21", "2026-12-10", "2026-12-20")).toBe(true);
    expect(isBlocked("2026-12-10", "2026-12-10", "2026-12-20")).toBe(false);
    expect(isBlocked("2026-12-10")).toBe(false);
    expect(clampDay("2026-12-25", "2026-12-10", "2026-12-20")).toBe("2026-12-20");
  });
});
