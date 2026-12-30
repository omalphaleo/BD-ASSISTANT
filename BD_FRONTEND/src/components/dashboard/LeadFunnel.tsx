"use client";

/**
 * "Lead Progress Funnel": how many leads reach each stage, for all campaigns or one (T-712).
 *
 * Needed so the dashboard shows where leads drop out between being added and becoming interested.
 * The server counts and scopes every stage; this draws each as a bar of its share of the total,
 * with the two percentages. While another campaign loads the old funnel stays, dimmed; the data
 * hook drops late answers, so the last choice wins.
 */
import { useState } from "react";

import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import Tooltip from "@/components/ui/Tooltip";
import { getDashboardFunnelNotificationsDashboardFunnelGet, type DashboardFunnelResponse } from "@/lib/dashboard/api";
import RangeEmpty from "@/components/dashboard/RangeEmpty";
import { datesPhrase, dateQuery, emptyInDates, funnelRows, type DashboardDates } from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";
import { useUnitWidth } from "@/lib/dashboard/use-unit-width";

/** Below this card width, in `--u` pixels, the "Of total" column is left to the tooltip. */
const OF_TOTAL_WIDTH = 340;
/** Longer campaign names are cut in the list. */
const NAME_LENGTH = 40;

type Funnel = DashboardFunnelResponse & Readonly<{ requested: string }>;

/** The funnel of one campaign ("" for all), remembering which one was asked for. */
async function loadFunnel(campaignId: string, dates: DashboardDates): Promise<{ data?: Funnel; response?: Response }> {
  const { data, response } = await getDashboardFunnelNotificationsDashboardFunnelGet({
    query: { campaign_id: campaignId || undefined, ...dateQuery(dates) },
  });
  return { data: data && { ...data, requested: campaignId }, response };
}

/** Loads and draws the funnel; `version` changes when Refresh is pressed. */
export default function LeadFunnel({
  version,
  dates,
  onAllTime,
}: Readonly<{ version: number; dates: DashboardDates; onAllTime: () => void }>) {
  const [campaignId, setCampaignId] = useState("");
  const [card, setCard] = useState<HTMLElement | null>(null);
  const width = useUnitWidth(card);
  const { data, error, loading, reload, stale: oldDates, dates: shown } = useDashboardLoaded(
    `funnel:${campaignId}:${dates.from}:${dates.to}:${version}`,
    () => loadFunnel(campaignId, dates),
    dates,
  );
  const phrase = datesPhrase(shown.from, shown.to);
  const showOfTotal = width === 0 || width >= OF_TOTAL_WIDTH;
  const stale = oldDates || (data !== null && data.requested !== campaignId);

  return (
    <section
      ref={setCard}
      className="card dash-card dash-funnel"
      aria-labelledby="dash-funnel-heading"
      data-of-total={showOfTotal}
    >
      <div className="dash-funnel-head">
        <div className="dash-funnel-title">
          <h2 id="dash-funnel-heading">Lead Progress Funnel</h2>
          {/* Test sends are counted only while test mode is on, as on the other cards. */}
          <p className="dash-note">
            {phrase ? `Leads added ${phrase} · progress until now` : "Leads at each stage · All time"}
            {data?.test_mode ? " · includes test sends" : ""}
          </p>
        </div>
        {data && (
          <select
            className="dash-funnel-campaign"
            aria-label="Campaign"
            value={campaignId}
            onChange={(event) => setCampaignId(event.target.value)}
          >
            <option value="">All campaigns</option>
            {data.campaigns.map((campaign) => (
              <option key={campaign.id} value={campaign.id}>
                {campaign.name.length > NAME_LENGTH ? `${campaign.name.slice(0, NAME_LENGTH)}…` : campaign.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {loading && <Skeleton lines={5} label="Loading the funnel…" />}
      {error && !loading && <ErrorState title="Couldn't load the funnel" message={error} onRetry={reload} />}
      {data && data.total === 0 && phrase && (
        <RangeEmpty text={emptyInDates(campaignId ? "funnelCampaign" : "funnel", phrase)} onAllTime={onAllTime} />
      )}
      {data && data.total === 0 && !phrase && <EmptyState title="No leads yet" />}
      {data && data.total > 0 && (
        <div className="dash-funnel-body" data-stale={stale} aria-busy={stale}>
          <div className="dash-funnel-line dash-funnel-columns" aria-hidden="true">
            <span />
            {showOfTotal && <span>Of total</span>}
            <span>From prior stage</span>
          </div>
          <ul className="dash-funnel-list">
            {funnelRows(data).map((row) => (
              <li key={row.label}>
                <Tooltip text={row.details}>
                  <div className="dash-funnel-line" role="group" tabIndex={0} aria-label={row.details}>
                    <span className="dash-funnel-bar">
                      <span className="dash-funnel-fill" style={{ width: `${row.share}%` }} />
                      <span className="dash-funnel-label">{row.label}</span>
                      <strong>{row.count.toLocaleString("en-US")}</strong>
                    </span>
                    {showOfTotal && <span className="dash-funnel-percent">{row.ofTotal}</span>}
                    <span className="dash-funnel-percent">{row.fromPrevious}</span>
                  </div>
                </Tooltip>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
