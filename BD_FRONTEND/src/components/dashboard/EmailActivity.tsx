"use client";

/**
 * "Overall Email Activity": leads approached, sent, follow-ups, failed, opened and replies per day, 7-day
 * week, month or year, as SVG lines (T-711, T-714, T-716, T-737). The legend names are buttons that
 * hide or show a line (one line always stays); the tooltip always lists every count.
 *
 * Needed so the dashboard shows how email activity changes over time. The server counts, scopes
 * and zero-fills the periods; this draws them to the measured width and shows one period's counts
 * on hover or with the arrow keys. While another choice loads the old chart stays, dimmed; the
 * data hook drops late answers, so the last choice wins.
 */
import { useState, type KeyboardEvent, type MouseEvent } from "react";

import RangeEmpty from "@/components/dashboard/RangeEmpty";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import {
  getDashboardActivityNotificationsDashboardActivityGet,
  type ActivityPeriod,
  type DashboardActivityPoint,
} from "@/lib/dashboard/api";
import Tooltip from "@/components/ui/Tooltip";
import {
  activityTipLines,
  axisLabel,
  axisStep,
  dateQuery,
  datesPhrase,
  emptyInDates,
  periodHeading,
  spanHeading,
  type DashboardDates,
} from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";
import { useUnitWidth } from "@/lib/dashboard/use-unit-width";

/** The lines in legend and tooltip order; Leads approached comes first so it is drawn at the back. */
const LINES = [
  { key: "leads_approached", label: "Leads approached" },
  { key: "sent", label: "Sent" },
  { key: "follow_ups", label: "Follow-ups" },
  { key: "failed", label: "Failed" },
  { key: "opened", label: "Opened" },
  { key: "replies", label: "Replies" },
] as const;

type LineKey = (typeof LINES)[number]["key"];

const LEADS_APPROACHED_NOTE = "Each lead is counted once per period, whether the email was sent or failed.";
// T-769: opens are first opens, so one email is counted once, on the day it was first opened.
const OPENED_NOTE = "Emails opened for the first time in this period. Some opens cannot be detected.";
/** The note under the info icon of a legend entry; only some lines have one. */
const LINE_NOTES: Partial<Record<LineKey, string>> = {
  leads_approached: LEADS_APPROACHED_NOTE,
  opened: OPENED_NOTE,
};

/** One point's count for a line; an answer without `opened` (an older server) counts as 0. */
const countOf = (point: DashboardActivityPoint, key: LineKey): number => point[key] ?? 0;

const PERIODS = [
  { key: "day", label: "Daily", range: "Last 7 days", empty: "No email activity in the last 7 days" },
  { key: "week", label: "Weekly", range: "Last 8 weeks (7 days each)", empty: "No email activity in the last 8 weeks" },
  { key: "month", label: "Monthly", range: "Last 12 months", empty: "No email activity in the last 12 months" },
  { key: "year", label: "Yearly", range: "All years", empty: "No email activity yet" },
] as const;

// The SVG's units are `--u` pixels: its box is measured, so the view box matches it.
const HEIGHT = 220;
const PLOT_TOP = 8;
const DEFAULT_WIDTH = 600; // until measured
const GRID_LINES = 4; // above the baseline
const CHAR_WIDTH = 6.5; // of the 12px axis text, a little generous
const LINE_HEIGHT = 14;
const LABEL_GAP = 6; // least space between two labels
const DOT_RADIUS = 4;
const MAX_DOTTED_POINTS = 60; // beyond this, a dot shows only under the pointer

/** The plot of a range with activity. */
function ActivityPlot({
  period,
  points,
  shown,
}: Readonly<{ period: ActivityPeriod; points: DashboardActivityPoint[]; shown: ReadonlySet<LineKey> }>) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const width = useUnitWidth(box) || DEFAULT_WIDTH;

  // The left axis fits the highest line that is shown.
  const drawn = LINES.filter(({ key }) => shown.has(key));
  const step = axisStep(Math.max(...points.flatMap((point) => drawn.map(({ key }) => countOf(point, key)))), GRID_LINES);
  const top = step * GRID_LINES;
  const axis = Math.max(32, top.toLocaleString("en-US").length * 8 + 12);
  const last = points.length - 1;

  // The ends leave room for half a label; when one line each does not fit between two points, all
  // labels break into two.
  function layout(compact: boolean) {
    const labels = points.map((point, index) => {
      // A week cut short by the chosen dates is labelled with the days it really counts.
      const cut = period === "week" && point.partial;
      return axisLabel(period, cut ? point.first_day : point.start, index, compact, cut ? point.last_day : undefined);
    });
    const widest = Math.max(...labels.flat().map((line) => line.length)) * CHAR_WIDTH;
    const left = Math.max(axis, widest / 2 + 2);
    const right = Math.max(12, widest / 2 + 2);
    const gap = (width - left - right) / Math.max(1, last);
    return { labels, left, right, gap, room: widest + LABEL_GAP, fits: widest + LABEL_GAP <= gap };
  }
  const single = layout(false);
  const double = single.fits ? single : layout(true);
  // Too many points even for two lines: some are labelled, one line each, always both ends.
  const thinned = !double.fits && last > 0;
  const { labels, left, right, gap, room } = thinned ? single : double;
  const shownLabels = thinned ? Math.max(2, Math.floor(last / Math.ceil(room / gap)) + 1) : points.length;
  const labelled = new Set(
    thinned
      ? Array.from({ length: shownLabels }, (_, i) => Math.round((i * last) / (shownLabels - 1)))
      : points.keys(),
  );
  const bottom = HEIGHT - 10 - LINE_HEIGHT * Math.max(...labels.map((lines) => lines.length));
  const x = (index: number) => left + index * gap;
  const y = (value: number) => bottom - (value / top) * (bottom - PLOT_TOP);
  const clamp = (index: number) => Math.min(last, Math.max(0, index));

  function onMouseMove(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    // A share of the box, so page zoom does not matter.
    const at = ((event.clientX - rect.left) / rect.width) * width;
    setActive(clamp(Math.round((at - left) / gap)));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") setActive(null);
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const move = event.key === "ArrowLeft" ? -1 : 1;
    setActive((index) => clamp((index ?? last) + move));
  }

  const point = active === null ? null : points[active];

  return (
    <div
      ref={setBox}
      className="dash-activity-plot"
      role="group"
      aria-label={`Email activity per ${period}. Use the left and right arrow keys to read a ${period}.`}
      tabIndex={0}
      onMouseMove={onMouseMove}
      onMouseLeave={() => setActive(null)}
      onFocus={() => setActive((index) => index ?? last)}
      onBlur={() => setActive(null)}
      onKeyDown={onKeyDown}
    >
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true">
        {Array.from({ length: GRID_LINES + 1 }, (_, i) => i * step).map((value) => (
          <g key={value}>
            <line className="dash-activity-grid" x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
            <text x={left - 8} y={y(value) + 4} textAnchor="end">
              {value.toLocaleString("en-US")}
            </text>
          </g>
        ))}
        {labels.map((lines, index) => !labelled.has(index) ? null : (
          <text key={points[index].start} className="dash-activity-date" x={x(index)} y={bottom + 18} textAnchor="middle">
            {lines.map((line, row) => (
              <tspan key={line} x={x(index)} dy={row ? LINE_HEIGHT : 0}>
                {line}
              </tspan>
            ))}
          </text>
        ))}
        {drawn.map(({ key }) => (
          <polyline
            key={key}
            className="dash-activity-line"
            data-line={key}
            points={points.map((item, index) => `${x(index)},${y(countOf(item, key))}`).join(" ")}
          />
        ))}
        {drawn.map(({ key }) =>
          points.map((item, index) =>
            countOf(item, key) > 0 && (points.length <= MAX_DOTTED_POINTS || index === active) ? (
              <circle key={`${key}${item.start}`} data-line={key} cx={x(index)} cy={y(countOf(item, key))} r={DOT_RADIUS} />
            ) : null,
          ),
        )}
        {active !== null && (
          <line className="dash-activity-cursor" x1={x(active)} x2={x(active)} y1={PLOT_TOP} y2={bottom} />
        )}
      </svg>
      {point && active !== null && (
        // Inside the chart, on the side of the line with more room.
        <div
          className="dash-activity-tip"
          role="tooltip"
          aria-live="polite"
          data-side={x(active) < width / 2 ? "right" : "left"}
          style={{ left: `${(x(active) / width) * 100}%` }}
        >
          {[
            point.partial
              ? spanHeading(point.first_day, point.last_day)
              : periodHeading(period, point.start, point.current),
            ...activityTipLines(point),
          ].join("\n")}
        </div>
      )}
    </div>
  );
}

/** Loads and draws the chosen period; `version` changes when Refresh is pressed. */
export default function EmailActivity({
  version,
  dates,
  onAllTime,
}: Readonly<{ version: number; dates: DashboardDates; onAllTime: () => void }>) {
  const [period, setPeriod] = useState<ActivityPeriod>("day");
  // The lines the legend has switched off; all are shown when the page opens.
  const [hidden, setHidden] = useState<ReadonlySet<LineKey>>(new Set());
  const visible = new Set(LINES.map(({ key }) => key).filter((key) => !hidden.has(key)));
  const toggle = (key: LineKey) => {
    // The last visible line cannot be switched off.
    if (visible.size === 1 && visible.has(key)) return;
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const { data, error, loading, reload, stale: oldDates, dates: shown } = useDashboardLoaded(
    `activity:${period}:${dates.from}:${dates.to}:${version}`,
    () => getDashboardActivityNotificationsDashboardActivityGet({ query: { period, ...dateQuery(dates) } }),
    dates,
  );
  const phrase = datesPhrase(shown.from, shown.to);
  const chosen = PERIODS.find(({ key }) => key === period)!;
  const stale = oldDates || (data !== null && data.period !== period);
  const empty = data?.points.every((point) => LINES.every(({ key }) => countOf(point, key) === 0));

  return (
    <section className="card dash-card dash-activity" aria-labelledby="dash-activity-heading">
      <div className="dash-activity-head">
        <div className="dash-activity-title">
          <h2 id="dash-activity-heading">Overall Email Activity</h2>
          {/* Test sends are counted only while test mode is on, as on the other cards. */}
          <p className="dash-note">
            All campaigns · {phrase ?? chosen.range}
            {data?.test_mode ? " · sent includes test sends" : ""}
          </p>
        </div>
        <div className="dash-periods" role="group" aria-label="Period">
          {PERIODS.map(({ key, label }) => (
            <button key={key} type="button" aria-pressed={key === period} onClick={() => setPeriod(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <ul className="dash-legend" aria-label="Lines: choose a name to show or hide its line">
        {LINES.map(({ key, label }) => (
          <li key={key}>
            <button
              type="button"
              className="dash-legend-toggle"
              aria-pressed={visible.has(key)}
              aria-disabled={visible.size === 1 && visible.has(key) ? true : undefined}
              onClick={() => toggle(key)}
            >
              <svg className="dash-line-mark" data-line={key} viewBox="0 0 24 4" aria-hidden="true">
                <line x1="0" x2="24" y1="2" y2="2" />
              </svg>
              {label}
            </button>
            {LINE_NOTES[key] && (
              <Tooltip text={LINE_NOTES[key]} placement="below">
                <button type="button" className="dash-info" aria-label={`About ${label}`}>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 11v6M12 7.5h.01" />
                  </svg>
                </button>
              </Tooltip>
            )}
          </li>
        ))}
      </ul>
      {loading && <Skeleton lines={5} label="Loading the email activity…" />}
      {error && !loading && <ErrorState title="Couldn't load the email activity" message={error} onRetry={reload} />}
      {data && (
        <div className="dash-activity-body" data-stale={stale} aria-busy={stale}>
          {/* The shown data's own period, which lags the buttons while loading. */}
          {empty ? (
            phrase ? (
              <RangeEmpty text={emptyInDates("activity", phrase)} onAllTime={onAllTime} />
            ) : (
              <EmptyState title={PERIODS.find(({ key }) => key === data.period)!.empty} />
            )
          ) : (
            <ActivityPlot key={data.period} period={data.period} points={data.points} shown={visible} />
          )}
        </div>
      )}
    </section>
  );
}
