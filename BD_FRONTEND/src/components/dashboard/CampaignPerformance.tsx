"use client";

/**
 * "Campaign-wise Email Performance": each campaign's sent, not sent and failed bars (T-706, T-709).
 *
 * Needed so every campaign can be compared and opened without paging or scrolling. Each campaign is
 * one button with a bar per non-zero count, side by side on one scale from 0; the row is measured so
 * the labels fit as the slots shrink. The tooltip sits beside the hovered campaign, inside the
 * chart. Campaigns with the most leads come first. The counts come from the server's status rule.
 */
import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";

import RangeEmpty from "@/components/dashboard/RangeEmpty";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { designZoom } from "@/lib/app-zoom";
import {
  listDashboardCampaignsNotificationsDashboardCampaignsGet,
  type DashboardCampaignItem,
  type DashboardCampaignListResponse,
} from "@/lib/dashboard/api";
import {
  CHART_SERIES,
  dateQuery,
  datesPhrase,
  emptyInDates,
  leadCount,
  type DashboardDates,
} from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";

/** The server's largest page: the chart reads pages of this size until it has every campaign. */
const API_PAGE_LIMIT = 100;
/** Slot widths, in `--u` pixels, below which the labels turn vertical and then disappear. */
const NARROW_SLOT = 80;
const TINY_SLOT = 16;

/** Bars stand, and the legend reads, in this order from left to right. */
const SERIES_ORDER = ["sent", "not_sent", "failed"];
const SERIES = [...CHART_SERIES].sort((a, b) => SERIES_ORDER.indexOf(a.key) - SERIES_ORDER.indexOf(b.key));

/** Sizes in `--u` pixels, matching the stylesheet. */
const BAR_WIDTH = 24;
const BAR_GAP = 4;
/** The most of its slot a campaign's bars take, so campaigns stay clearly apart. */
const GROUP_SHARE = 0.7;
/** Estimated width of a digit and of a thousands comma in the 12px caption text. */
const DIGIT_WIDTH = 8;
const COMMA_WIDTH = 4;
/** The space between the tooltip and the campaign it describes. */
const TIP_GAP = 8;

type Fit = "wide" | "narrow" | "tiny";

/** Every visible campaign of the chosen days, page by page; one failed page fails the whole chart. */
async function loadAllCampaigns(dates: DashboardDates): Promise<{ data?: DashboardCampaignListResponse; response?: Response }> {
  const items: DashboardCampaignItem[] = [];
  for (;;) {
    const { data, response } = await listDashboardCampaignsNotificationsDashboardCampaignsGet({
      query: { limit: API_PAGE_LIMIT, offset: items.length, ...dateQuery(dates) },
    });
    if (!data) return { response };
    items.push(...data.items);
    // An empty page ends the loop even if campaigns were removed while loading.
    if (data.items.length === 0 || items.length >= data.total) return { data: { ...data, items }, response };
  }
}

/** The width in `--u` pixels of each of `count` slots of `row` (Infinity until laid out). */
function useSlotWidth(row: HTMLElement | null, count: number): number {
  const [width, setWidth] = useState(Infinity);

  useLayoutEffect(() => {
    if (!row || count === 0) return;
    const measure = () => {
      // Layout pixels times the design zoom gives `--u` pixels. A width of 0 means not laid out.
      const slot = (row.clientWidth * designZoom()) / count;
      if (slot > 0) setWidth(slot);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [row, count]);

  return width;
}

function fitOf(slot: number): Fit {
  if (slot < TINY_SLOT) return "tiny";
  return slot < NARROW_SLOT ? "narrow" : "wide";
}

/** The estimated width of a number above a bar. */
function numberWidth(text: string): number {
  return [...text].reduce((width, char) => width + (char === "," ? COMMA_WIDTH : DIGIT_WIDTH), 0);
}

/** Which numbers to leave out: the wider of two neighbours whose centres are too close. */
function overlapping(numbers: string[], pitch: number): boolean[] {
  const widths = numbers.map(numberWidth);
  return widths.map((width, index) =>
    [widths[index - 1], widths[index + 1]].some(
      (other) => other !== undefined && width >= other && (width + other) / 2 > pitch,
    ),
  );
}

/**
 * Puts the tooltip beside the labels and bars of `anchor`: right, else left, else the roomier side
 * narrowed to fit. It stays inside the chart box, so it never reaches the legend or title.
 */
function placeTip(chart: HTMLElement, anchor: HTMLElement, tip: HTMLElement) {
  const marks = [...anchor.querySelectorAll<HTMLElement>("[data-mark]")];
  const boxes = marks.length ? marks : [anchor];
  const start = Math.min(...boxes.map((box) => box.offsetLeft));
  const end = Math.max(...boxes.map((box) => box.offsetLeft + box.offsetWidth));
  const roomRight = chart.clientWidth - end - TIP_GAP;
  const roomLeft = start - TIP_GAP;

  tip.style.maxWidth = "";
  const right = tip.offsetWidth <= roomRight || (tip.offsetWidth > roomLeft && roomRight >= roomLeft);
  const room = right ? roomRight : roomLeft;
  if (room > 0 && tip.offsetWidth > room) tip.style.maxWidth = `${room}px`;
  const left = right ? end + TIP_GAP : start - TIP_GAP - tip.offsetWidth;
  const top = Math.min(...boxes.map((box) => box.offsetTop));
  tip.style.left = `${Math.max(0, left)}px`;
  tip.style.top = `${Math.max(0, Math.min(top, chart.clientHeight - tip.offsetHeight))}px`;
}

/** Everything the tooltip says about a campaign, one fact per line. */
function detailsOf(item: DashboardCampaignItem): string {
  return [
    item.name,
    leadCount(item.total_leads),
    ...SERIES.map(({ key, word }) => `${item[key].toLocaleString("en-US")} ${word}`),
  ].join("\n");
}

/** One campaign: a labelled bar per non-zero count, the name below. */
function CampaignGroup({
  item,
  top,
  slot,
  selected,
  describedBy,
  onSelect,
  onShow,
  onHide,
}: Readonly<{
  item: DashboardCampaignItem;
  top: number;
  slot: number;
  selected: boolean;
  describedBy?: string;
  onSelect: (campaignId: string) => void;
  onShow: (anchor: HTMLElement) => void;
  onHide: () => void;
}>) {
  const fit = fitOf(slot);
  const bars = SERIES.filter(({ key }) => item[key] > 0);
  const words = CHART_SERIES.filter(({ key }) => item[key] > 0).map(
    ({ key, word }) => `${item[key].toLocaleString("en-US")} ${word}`,
  );
  const tests = item.test_sends ? `, ${item.test_sends} of the sent are test sends` : "";
  const summary = item.total_leads ? `${leadCount(item.total_leads)}, ${words.join(", ")}${tests}` : "No leads yet";

  // Bars and gaps shrink together once the group would take more than its share of the slot.
  const width = bars.length * BAR_WIDTH + (bars.length - 1) * BAR_GAP;
  const scale = Math.min(1, (slot * GROUP_SHARE) / width);
  const numbers = bars.map(({ key }) => item[key].toLocaleString("en-US"));
  const single = bars.length === 1;
  const hidden = single
    ? [numberWidth(numbers[0]) > slot]
    : overlapping(numbers, (BAR_WIDTH + BAR_GAP) * scale);
  // One bar has room for the words; vertical names leave room for the number only.
  const labels = single && fit === "wide" ? [`${numbers[0]} ${bars[0].word}`] : numbers;

  return (
    <li className="dash-perf-slot">
      <button
        type="button"
        className="dash-perf-button"
        aria-pressed={selected}
        aria-label={`${item.name}: ${summary}. Show details`}
        aria-describedby={describedBy}
        onClick={() => onSelect(item.id)}
        onMouseEnter={(event) => onShow(event.currentTarget)}
        onMouseLeave={onHide}
        onFocus={(event) => onShow(event.currentTarget)}
        onBlur={onHide}
        onKeyDown={(event) => {
          if (event.key === "Escape") onHide();
        }}
      >
        <span className="dash-perf-plot">
          {fit === "wide" && item.total_leads === 0 && <span className="dash-perf-muted">No leads yet</span>}
          {bars.length > 0 && (
            <span
              className="dash-perf-bars"
              style={{
                width: `min(calc(${width} * var(--u)), ${GROUP_SHARE * 100}%)`,
                columnGap: `${(BAR_GAP / width) * 100}%`,
              }}
            >
              {bars.map(({ key }, index) => (
                <span key={key} className="dash-perf-cell">
                  {fit !== "tiny" && (single ? fit === "wide" || !hidden[0] : !hidden[index]) && (
                    <span
                      className="dash-perf-value"
                      data-mark=""
                      style={
                        single && Number.isFinite(slot) ? { maxWidth: `calc(${slot} * var(--u))` } : undefined
                      }
                    >
                      {labels[index]}
                    </span>
                  )}
                  <span
                    className="dash-perf-bar"
                    data-mark=""
                    data-series={key}
                    style={{ height: `calc(var(--dash-column-max) * ${item[key] / top})` }}
                  />
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="dash-perf-label">
          {fit !== "tiny" && <span className="dash-perf-name">{item.name}</span>}
          {fit === "wide" && item.total_leads > 0 && (
            <span className="dash-perf-muted">{leadCount(item.total_leads)}</span>
          )}
        </span>
      </button>
    </li>
  );
}

/** The one tooltip of the chart, placed beside the campaign it describes. */
function ChartTip({
  id,
  text,
  chart,
  anchor,
  slot,
}: Readonly<{
  id: string;
  text: string;
  chart: RefObject<HTMLDivElement | null>;
  anchor: HTMLElement;
  slot: number;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  // `slot` changes when the chart is resized, so the bubble is placed again.
  useLayoutEffect(() => {
    if (chart.current && ref.current) placeTip(chart.current, anchor, ref.current);
  }, [chart, anchor, text, slot]);

  return (
    <div ref={ref} id={id} role="tooltip" className="dash-perf-tip">
      {text}
    </div>
  );
}

/** Loads every campaign and draws the chart; `version` changes when Refresh is pressed. */
export default function CampaignPerformance({
  selected,
  version,
  dates,
  onSelect,
  onAllTime,
}: Readonly<{
  selected?: string;
  version: number;
  dates: DashboardDates;
  onSelect: (campaignId: string) => void;
  onAllTime: () => void;
}>) {
  const { data, error, loading, reload, stale, dates: shown } = useDashboardLoaded(
    `campaigns:${dates.from}:${dates.to}:${version}`,
    () => loadAllCampaigns(dates),
    dates,
  );
  const phrase = datesPhrase(shown.from, shown.to);
  const [row, setRow] = useState<HTMLUListElement | null>(null);
  const items = data?.items ?? [];
  const slot = useSlotWidth(row, items.length);
  // One scale for all bars: the highest single count fills the full height.
  const top = Math.max(1, ...items.flatMap((item) => SERIES.map(({ key }) => item[key])));
  const chart = useRef<HTMLDivElement>(null);
  const tipId = useId();
  const [tip, setTip] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const described = items.find((item) => item.id === tip?.id);

  return (
    <section
      className="card dash-card dash-performance"
      aria-labelledby="dash-performance-heading"
      data-stale={stale}
    >
      <h2 id="dash-performance-heading">Campaign-wise Email Performance</h2>
      <p className="dash-note">
        {phrase ? `Created ${phrase} · status now` : "Leads per campaign · Now"}
        {data?.test_mode ? " · sent includes test sends" : ""}
      </p>
      <ul className="dash-legend" aria-label="Bar colours">
        {SERIES.map(({ key, legend }) => (
          <li key={key}>
            <span className="dash-dot" data-series={key} aria-hidden="true" />
            {legend}
          </li>
        ))}
      </ul>
      {loading && <Skeleton lines={6} label="Loading campaigns…" />}
      {error && !loading && <ErrorState title="Couldn't load campaigns" message={error} onRetry={reload} />}
      {data && data.total === 0 && phrase && (
        <RangeEmpty text={emptyInDates("campaigns", phrase)} onAllTime={onAllTime} />
      )}
      {data && data.total === 0 && !phrase && (
        <EmptyState title="No campaigns yet" description="Campaigns appear here once one is created." />
      )}
      {items.length > 0 && (
        <div ref={chart} className="dash-perf-area">
          <ul ref={setRow} className="dash-perf-chart" data-fit={fitOf(slot)}>
            {items.map((item) => (
              <CampaignGroup
                key={item.id}
                item={item}
                top={top}
                slot={slot}
                selected={item.id === selected}
                describedBy={item.id === tip?.id ? tipId : undefined}
                onSelect={onSelect}
                onShow={(anchor) => setTip({ id: item.id, anchor })}
                onHide={() => setTip(null)}
              />
            ))}
          </ul>
          {tip && described && (
            <ChartTip id={tipId} text={detailsOf(described)} chart={chart} anchor={tip.anchor} slot={slot} />
          )}
        </div>
      )}
    </section>
  );
}
