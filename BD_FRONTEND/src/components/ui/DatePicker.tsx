"use client";

/**
 * The shared DatePicker: a date field you can type in, with the app's own calendar (task T-725).
 *
 * Needed because the browser's calendar popup shrinks with the app zoom (about 120px wide) and
 * cannot be resized with CSS. The field shows "dd-mm-yyyy"; typing a complete date updates the
 * value at once, a wrong date such as 31-02-2026 shows "Enter a valid date" and changes nothing.
 * Clicking the field or the icon opens a 320px calendar 4px below it: month and year in the header
 * (click it to jump to another month or year), Su to Sa, six weeks of days, and Clear / Today
 * below. `min` and `max` block days in the calendar. Arrow keys move between days, Page Up and
 * Page Down change the month, Enter picks, Esc closes and returns focus to the field, and a click
 * outside closes it (which also keeps only one calendar open). All values are plain "YYYY-MM-DD"
 * strings (lib/ui/calendar.ts), so no time zone can shift a chosen day.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import styles from "@/components/ui/DatePicker.module.css";
import { todayIstIso } from "@/lib/datetime";
import {
  addDays,
  addMonths,
  clampDay,
  formatDisplay,
  isBlocked,
  MONTH_NAMES,
  monthGrid,
  parseDisplay,
  partsOf,
  spokenDate,
  toIso,
  WEEKDAY_SHORT,
  type IsoDay,
} from "@/lib/ui/calendar";

const INVALID_MESSAGE = "Enter a valid date";
const FULL_LENGTH = 10; // "dd-mm-yyyy"

type Props = Readonly<{
  label: string;
  /** The chosen day, or undefined for an empty field. */
  value: IsoDay | undefined;
  /** Gets a day, or undefined when the field is emptied. Never called for a wrong date. */
  onChange: (value: IsoDay | undefined) => void;
  /** Days before this cannot be picked in the calendar. */
  min?: IsoDay;
  /** Days after this cannot be picked in the calendar. */
  max?: IsoDay;
  /** Days strictly between these two get the light range background. */
  rangeFrom?: IsoDay;
  rangeTo?: IsoDay;
  /** Class for the outer element (label and field side by side), for page-specific layout. */
  wrapperClassName?: string;
  /** Class for the text box (for example the page's own field look). */
  inputClassName?: string;
}>;

function CalendarGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M3 9h18M8 2v4M16 2v4" />
    </svg>
  );
}

function Chevron({ direction }: Readonly<{ direction: "left" | "right" }>) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={direction === "left" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}

/** Renders the label, the field with its calendar icon, and (when open) the calendar. */
export default function DatePicker({
  label,
  value,
  onChange,
  min,
  max,
  rangeFrom,
  rangeTo,
  wrapperClassName,
  inputClassName,
}: Props) {
  const id = useId();
  const errorId = `${id}-error`;
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);

  const [text, setText] = useState(formatDisplay(value));
  const [shownValue, setShownValue] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"days" | "months">("days");
  const [cursor, setCursor] = useState({ year: 2026, month: 1 });
  const [focusDay, setFocusDay] = useState<IsoDay>("2026-01-01");
  const [placement, setPlacement] = useState({ right: false, up: false });

  // The value can change from outside (All time, the address bar): the text follows it.
  if (value !== shownValue) {
    setShownValue(value);
    setText(formatDisplay(value));
    setInvalid(false);
  }

  const today = todayIstIso();

  /** Shows the month of `day` and puts the keyboard cursor on it. */
  function goTo(day: IsoDay, focusGrid: boolean) {
    const { year, month } = partsOf(day);
    setCursor({ year, month });
    setFocusDay(day);
    focusPending.current = focusGrid;
  }

  function openCalendar(focusGrid: boolean) {
    const start = clampDay(value ?? today, min, max);
    goTo(start, focusGrid);
    setView("days");
    setOpen(true);
  }

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) inputRef.current?.focus();
  }

  function pick(day: IsoDay) {
    if (isBlocked(day, min, max)) return;
    onChange(day);
    setText(formatDisplay(day));
    setShownValue(day);
    setInvalid(false);
    close(true);
  }

  // Open below the field; move to the left edge or upward when the calendar would leave the window.
  // Both rectangles are measured in the same (unzoomed) units, so they compare directly.
  useLayoutEffect(() => {
    if (!open || !calendarRef.current || !wrapRef.current) return;
    const rect = calendarRef.current.getBoundingClientRect();
    const field = wrapRef.current.getBoundingClientRect();
    const right = rect.right > window.innerWidth && field.right - rect.width >= 0;
    const up = rect.bottom > window.innerHeight && field.top - rect.height >= 0;
    // Measuring the real rectangle is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlacement((previous) => (previous.right === right && previous.up === up ? previous : { right, up }));
  }, [open]);

  // Moves the browser focus onto the keyboard-selected day after a keyboard move or an icon click.
  useEffect(() => {
    if (!open || view !== "days" || !focusPending.current) return;
    focusPending.current = false;
    calendarRef.current?.querySelector<HTMLButtonElement>(`button[data-day="${focusDay}"]`)?.focus();
  }, [open, view, focusDay, cursor]);

  // A click or focus outside closes the calendar (so two calendars are never open together).
  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  function onType(next: string) {
    // Adds the hyphen after the day and the month while typing digits.
    let shown = next.replace(/-{2,}/g, "-"); // a typed hyphen after the automatic one is ignored
    next = shown;
    if (next.length > text.length && (/^\d{2}$/.test(next) || /^\d{2}-\d{2}$/.test(next))) shown = `${next}-`;
    setText(shown);
    const trimmed = shown.trim();
    if (!trimmed) {
      setInvalid(false);
      onChange(undefined);
      return;
    }
    if (trimmed.length < FULL_LENGTH) {
      setInvalid(false); // still typing
      return;
    }
    const day = parseDisplay(trimmed);
    if (!day) {
      setInvalid(true); // nothing is sent: the Dashboard keeps its last good range
      return;
    }
    setInvalid(false);
    setShownValue(day);
    onChange(day);
  }

  function onFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openCalendar(true);
      else calendarRef.current?.querySelector<HTMLButtonElement>(`button[data-day="${focusDay}"]`)?.focus();
    }
  }

  function onWrapKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  }

  function onDayKeyDown(event: KeyboardEvent<HTMLButtonElement>, day: IsoDay) {
    const moves: Record<string, IsoDay> = {
      ArrowLeft: addDays(day, -1),
      ArrowRight: addDays(day, 1),
      ArrowUp: addDays(day, -7),
      ArrowDown: addDays(day, 7),
      PageUp: addMonths(day, -1),
      PageDown: addMonths(day, 1),
    };
    const target = moves[event.key];
    if (!target) return;
    event.preventDefault();
    goTo(target, true);
  }

  const grid = monthGrid(cursor.year, cursor.month);
  const title = `${MONTH_NAMES[cursor.month - 1]} ${cursor.year}`;
  const weeks = Array.from({ length: 6 }, (_, week) => grid.slice(week * 7, week * 7 + 7));
  const calendarClass = [styles.calendar, placement.right ? styles.alignRight : "", placement.up ? styles.openUp : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={wrapperClassName} onKeyDown={onWrapKeyDown}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.wrap} ref={wrapRef}>
        <div className={styles.field}>
          <input
            id={id}
            ref={inputRef}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="dd-mm-yyyy"
            maxLength={FULL_LENGTH}
            className={`${styles.input} ${inputClassName ?? ""}`.trim()}
            value={text}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? errorId : undefined}
            onChange={(event) => onType(event.target.value)}
            onClick={() => !open && openCalendar(false)}
            onKeyDown={onFieldKeyDown}
            onBlur={() => {
              const trimmed = text.trim();
              if (trimmed && !parseDisplay(trimmed)) setInvalid(true);
            }}
          />
          <button
            type="button"
            className={styles.iconButton}
            aria-label={`Open ${label} calendar`}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => (open ? close(false) : openCalendar(true))}
          >
            <CalendarGlyph />
          </button>
        </div>
        {invalid && (
          <p id={errorId} className={styles.error} role="alert">
            {INVALID_MESSAGE}
          </p>
        )}
        {open && (
          <div ref={calendarRef} className={calendarClass} role="dialog" aria-label={`Choose ${label} date`}>
            <div className={styles.header}>
              <button
                type="button"
                className={styles.navButton}
                aria-label={view === "days" ? "Previous month" : "Previous year"}
                onClick={() =>
                  setCursor((current) =>
                    view === "days"
                      ? partsOf(addMonths(toIso(current.year, current.month, 1), -1))
                      : { ...current, year: current.year - 1 },
                  )
                }
              >
                <Chevron direction="left" />
              </button>
              <button
                type="button"
                className={styles.titleButton}
                aria-label={view === "days" ? `${title}, choose month and year` : `${cursor.year}, back to days`}
                aria-expanded={view === "months"}
                onClick={() => setView((current) => (current === "days" ? "months" : "days"))}
              >
                {view === "days" ? title : cursor.year}
              </button>
              <button
                type="button"
                className={styles.navButton}
                aria-label={view === "days" ? "Next month" : "Next year"}
                onClick={() =>
                  setCursor((current) =>
                    view === "days"
                      ? partsOf(addMonths(toIso(current.year, current.month, 1), 1))
                      : { ...current, year: current.year + 1 },
                  )
                }
              >
                <Chevron direction="right" />
              </button>
            </div>
            {view === "months" ? (
              <div className={styles.months}>
                {MONTH_NAMES.map((name, index) => (
                  <button
                    key={name}
                    type="button"
                    className={styles.monthButton}
                    aria-pressed={index + 1 === cursor.month}
                    aria-label={`${name} ${cursor.year}`}
                    onClick={() => {
                      goTo(toIso(cursor.year, index + 1, 1), true);
                      setView("days");
                    }}
                  >
                    {name.slice(0, 3)}
                  </button>
                ))}
              </div>
            ) : (
              <table role="grid" aria-label={title} style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr className={styles.weekdays} role="row">
                    {WEEKDAY_SHORT.map((name) => (
                      <th key={name} scope="col" className={styles.weekday} role="columnheader">
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((week) => (
                    <tr key={week[0]} className={styles.days} role="row">
                      {week.map((day) => {
                        const blocked = isBlocked(day, min, max);
                        const selected = day === value;
                        const classes = [
                          styles.day,
                          partsOf(day).month !== cursor.month ? styles.otherMonth : "",
                          rangeFrom && rangeTo && day > rangeFrom && day < rangeTo ? styles.inRange : "",
                          day === today ? styles.today : "",
                          selected ? styles.selected : "",
                        ]
                          .filter(Boolean)
                          .join(" ");
                        return (
                          <td key={day} role="gridcell" aria-selected={selected} style={{ padding: 0 }}>
                            <button
                              type="button"
                              data-day={day}
                              className={classes}
                              tabIndex={day === focusDay ? 0 : -1}
                              aria-label={spokenDate(day)}
                              aria-disabled={blocked || undefined}
                              aria-current={day === today ? "date" : undefined}
                              onClick={() => pick(day)}
                              onKeyDown={(event) => onDayKeyDown(event, day)}
                            >
                              {partsOf(day).day}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className={styles.footer}>
              <button
                type="button"
                className={styles.footerButton}
                onClick={() => {
                  onChange(undefined);
                  setText("");
                  setShownValue(undefined);
                  setInvalid(false);
                  close(true);
                }}
              >
                Clear
              </button>
              <button
                type="button"
                className={styles.footerButton}
                disabled={isBlocked(today, min, max)}
                onClick={() => pick(today)}
              >
                Today
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
