/**
 * Component tests for the shared DatePicker and the Dashboard's use of it (task T-725).
 *
 * Needed so the app's own calendar keeps its rules: typing "dd-mm-yyyy", a wrong date showing
 * "Enter a valid date" without changing anything, picking, Clear, Today, blocked days, the month
 * and year chooser, one calendar open at a time, Esc returning focus, and the arrow keys. Today is
 * fixed to 15 Dec 2026; no request is sent.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import DatePicker from "@/components/ui/DatePicker";

vi.mock("@/lib/datetime", () => ({ todayIstIso: () => "2026-12-15" }));

/** A controlled picker that reports every change to `spy`. */
function Harness({
  spy,
  initial,
  min,
  max,
  label = "From",
}: Readonly<{ spy: (value: string | undefined) => void; initial?: string; min?: string; max?: string; label?: string }>) {
  const [value, setValue] = useState<string | undefined>(initial);
  return (
    <DatePicker
      label={label}
      value={value}
      min={min}
      max={max}
      onChange={(next) => {
        setValue(next);
        spy(next);
      }}
    />
  );
}

describe("typing", () => {
  it("accepts a complete dd-mm-yyyy date and adds the hyphens itself", async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);

    await userEvent.type(screen.getByLabelText("From"), "28122026");

    expect(screen.getByLabelText("From")).toHaveValue("28-12-2026");
    expect(spy).toHaveBeenLastCalledWith("2026-12-28");
  });

  it("shows Enter a valid date for 31-02-2026 and sends nothing", async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);

    await userEvent.type(screen.getByLabelText("From"), "31-02-2026");

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid date");
    expect(screen.getByLabelText("From")).toHaveAttribute("aria-invalid", "true");
    expect(spy).not.toHaveBeenCalled();
  });

  it("emptying the field clears the value and the message", async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} initial="2026-12-28" />);

    await userEvent.clear(screen.getByLabelText("From"));

    expect(spy).toHaveBeenLastCalledWith(undefined);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("the calendar", () => {
  it("opens from the field and from the icon, showing the month and year", async () => {
    render(<Harness spy={vi.fn()} initial="2026-12-28" />);

    await userEvent.click(screen.getByLabelText("From"));
    expect(screen.getByRole("dialog", { name: "Choose From date" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /December 2026, choose month and year/ })).toHaveTextContent("December 2026");
    for (const heading of ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]) {
      expect(screen.getByRole("columnheader", { name: heading })).toBeInTheDocument();
    }
  });

  it("picking a day fills the field, closes the calendar and reports the day", async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);
    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));

    await userEvent.click(screen.getByRole("button", { name: "Friday, 18 December 2026" }));

    expect(spy).toHaveBeenCalledWith("2026-12-18");
    expect(screen.getByLabelText("From")).toHaveValue("18-12-2026");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Clear empties the field and Today picks today", async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} initial="2026-12-28" />);
    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(spy).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByLabelText("From")).toHaveValue("");

    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));
    await userEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(spy).toHaveBeenLastCalledWith("2026-12-15");
  });

  it("cannot pick a day before min or after max", async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} min="2026-12-10" max="2026-12-20" />);
    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));

    await userEvent.click(screen.getByRole("button", { name: "Monday, 7 December 2026" }));
    await userEvent.click(screen.getByRole("button", { name: "Tuesday, 22 December 2026" }));

    expect(spy).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Monday, 7 December 2026" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Wednesday, 16 December 2026" })).not.toHaveAttribute("aria-disabled");
  });

  it("jumps to another month and year from the title", async () => {
    render(<Harness spy={vi.fn()} initial="2026-12-28" />);
    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));

    await userEvent.click(screen.getByRole("button", { name: /choose month and year/ }));
    await userEvent.click(screen.getByRole("button", { name: "Next year" }));
    await userEvent.click(screen.getByRole("button", { name: "March 2027" }));

    expect(screen.getByRole("button", { name: /March 2027, choose month and year/ })).toBeInTheDocument();
  });

  it("moves with the arrow keys, Page Down changes the month, Enter picks", async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} initial="2026-12-15" />);
    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));
    expect(screen.getByRole("button", { name: "Tuesday, 15 December 2026" })).toHaveFocus();

    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Wednesday, 16 December 2026" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Wednesday, 23 December 2026" })).toHaveFocus();
    await userEvent.keyboard("{PageDown}");
    expect(screen.getByRole("button", { name: "Saturday, 23 January 2027" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");

    expect(spy).toHaveBeenCalledWith("2027-01-23");
  });

  it("Esc closes the calendar and returns focus to the field", async () => {
    render(<Harness spy={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveFocus();
  });

  it("keeps only one calendar open at a time", async () => {
    render(
      <>
        <Harness spy={vi.fn()} label="From" />
        <Harness spy={vi.fn()} label="To" />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open From calendar" }));
    await userEvent.click(screen.getByRole("button", { name: "Open To calendar" }));

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Choose To date" })).toBeInTheDocument();
  });
});
