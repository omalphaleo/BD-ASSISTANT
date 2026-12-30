"use client";

/**
 * The Dashboard's From / To fields and its "All time" button (T-719).
 *
 * Needed so one date range can be chosen for the whole page. The fields hold what was typed; the
 * range is handed up only when it is usable, so the figures never change for a half-typed year or
 * a From date after the To date. The fields use the app's own calendar (ui/DatePicker, T-725), not
 * the browser's small one: the calendar blocks To days before From and From days after To.
 */
import { useState } from "react";

import Button from "@/components/ui/Button";
import DatePicker from "@/components/ui/DatePicker";
import type { DashboardDates } from "@/lib/dashboard/dashboard";

/** A date field reports 0002, 0020 and 0202 while a year is being typed. */
const FIRST_TYPED_DAY = "1900-01-01";

/** Renders the fields for the range in `from` and `to`; `onChange` gets each usable new range. */
export default function DateRangeFields({
  from,
  to,
  onChange,
}: Readonly<DashboardDates & { onChange: (dates: DashboardDates) => void }>) {
  const [typed, setTyped] = useState<DashboardDates>({ from, to });
  const [shown, setShown] = useState<DashboardDates>({ from, to });
  const [error, setError] = useState(false);
  // All time remounts the pickers, so a half-typed or wrong date in a field is cleared too.
  const [resets, setResets] = useState(0);
  // The address can change on its own (Back button), so the fields follow it.
  if (shown.from !== from || shown.to !== to) {
    setShown({ from, to });
    setTyped({ from, to });
    setError(false);
  }

  function change(next: DashboardDates) {
    setTyped(next);
    if ([next.from, next.to].some((day) => day && day < FIRST_TYPED_DAY)) return;
    const backwards = Boolean(next.from && next.to && next.from > next.to);
    setError(backwards);
    if (!backwards) onChange(next);
  }

  return (
    <div className="dash-range">
      <div className="dash-range-row">
        <DatePicker
          key={`from-${resets}`}
          wrapperClassName="dash-date"
          label="From"
          value={typed.from}
          max={typed.to}
          rangeFrom={typed.from}
          rangeTo={typed.to}
          onChange={(day) => change({ from: day, to: typed.to })}
        />
        <DatePicker
          key={`to-${resets}`}
          wrapperClassName="dash-date"
          label="To"
          value={typed.to}
          min={typed.from}
          rangeFrom={typed.from}
          rangeTo={typed.to}
          onChange={(day) => change({ from: typed.from, to: day })}
        />
        <Button
          variant="secondary"
          aria-pressed={!from && !to}
          onClick={() => {
            setResets((count) => count + 1);
            change({});
          }}
        >
          All time
        </Button>
      </div>
      {error && (
        <p className="dash-range-error" role="alert">
          From date must be before To date
        </p>
      )}
    </div>
  );
}
