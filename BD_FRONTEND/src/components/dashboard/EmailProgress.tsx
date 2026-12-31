"use client";

/**
 * The "Email Progress" card of the campaign details (T-738).
 *
 * Needed so someone sees how far the campaign's leads have got: one row per email step (First
 * email, Follow-up 1, ...) with "N of M sent" and a bar for the sent share of all leads, a muted
 * line with the failed, waiting and stopped counts under it, an indented "Opened" row (T-769: "1 of
 * 2 opened" and a thin amber bar, out of the emails SENT in that step, only for a step with sent
 * emails), and a Replied row. The server counts
 * every lead of the campaign in the database, not only the page of the table; sent, failed,
 * waiting and stopped add up to the leads that have the step ("of M"). Display only.
 */
import Link from "next/link";

import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { getDashboardProgressNotificationsDashboardCampaignsCampaignIdProgressGet } from "@/lib/dashboard/api";
import { leadCount, openedText, otherCounts, progressStepName } from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";

/** Width of a bar as a percentage of all leads. */
function share(count: number, total: number): string {
  return `${total > 0 ? Math.min(100, (count / total) * 100) : 0}%`;
}

/** Renders the card for `campaignId`; `version` changes when Refresh is pressed. */
export default function EmailProgress({
  campaignId,
  version,
  repliedHref,
}: Readonly<{
  campaignId: string;
  version: number;
  /** Where the Replied row leads (the leads list filtered to Replied); not a link when no one replied (T-751). */
  repliedHref?: string;
}>) {
  const { data, error, loading, reload } = useDashboardLoaded(`progress:${campaignId}:${version}`, () =>
    getDashboardProgressNotificationsDashboardCampaignsCampaignIdProgressGet({ path: { campaign_id: campaignId } }),
  );
  return (
    <div className="card dash-inner dash-progress-card">
      <h3>Email Progress</h3>
      {loading && <Skeleton lines={4} label="Loading the email progress…" />}
      {error && !loading && <ErrorState title="Couldn't load the email progress" message={error} onRetry={reload} />}
      {data && data.with_emails === 0 && <p className="dash-note">No emails prepared yet</p>}
      {data && data.with_emails > 0 && (
        <>
          <p className="dash-note">Leads at each step · {leadCount(data.total_leads)}</p>
          <ul className="dash-steps">
            {data.steps.map((row) => {
              const name = progressStepName(row.step);
              const others = otherCounts(row);
              return (
                <li key={row.step}>
                  <div className="dash-step-line">
                    <span>{name}</span>
                    <span>
                      {row.sent.toLocaleString("en-US")} of {row.leads.toLocaleString("en-US")} sent
                    </span>
                  </div>
                  <div
                    className="dash-bar"
                    role="img"
                    aria-label={`${name}: ${row.sent} of ${row.leads} sent${others ? `, ${others}` : ""}`}
                  >
                    <span data-kind="sent" style={{ width: share(row.sent, data.total_leads) }} />
                  </div>
                  {others && <p className="dash-bar-note">{others}</p>}
                  {row.sent > 0 && (
                    <div className="dash-opened-row">
                      <div className="dash-step-line">
                        <span>Opened</span>
                        <span>{openedText(row.opened ?? 0, row.sent)}</span>
                      </div>
                      <div
                        className="dash-bar dash-bar-thin"
                        role="img"
                        aria-label={`${name} opened: ${row.opened ?? 0} of ${row.sent} sent`}
                      >
                        <span data-kind="opened" style={{ width: share(row.opened ?? 0, row.sent) }} />
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
            <li>
              {/* T-751: with replies the whole row is a link that filters the leads list to Replied. */}
              {(() => {
                const row = (
                  <>
                    <div className="dash-step-line">
                      <span>Replied</span>
                      <span>
                        {data.replied.toLocaleString("en-US")} of {data.total_leads.toLocaleString("en-US")}
                      </span>
                    </div>
                    <div
                      className="dash-bar"
                      role="img"
                      aria-label={`Replied: ${data.replied} of ${data.total_leads}`}
                    >
                      <span data-kind="replied" style={{ width: share(data.replied, data.total_leads) }} />
                    </div>
                  </>
                );
                return repliedHref && data.replied > 0 ? (
                  <Link href={repliedHref} className="dash-step-link" aria-label={`Replied: ${data.replied} of ${data.total_leads}. Show these leads`}>
                    {row}
                  </Link>
                ) : (
                  row
                );
              })()}
            </li>
          </ul>
        </>
      )}
    </div>
  );
}
