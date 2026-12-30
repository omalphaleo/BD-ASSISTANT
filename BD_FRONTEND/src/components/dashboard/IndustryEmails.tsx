"use client";

/**
 * "Industry-wise Emails Sent": one horizontal bar per lead industry (T-707).
 *
 * Needed so the dashboard shows which industries our emails went to. The server counts and scopes
 * the emails; this draws the top six, "Other" and "Not set" on one scale from 0, with the share of
 * the total in a tooltip.
 */
import EmptyState from "@/components/ui/EmptyState";
import Tooltip from "@/components/ui/Tooltip";
import type { DashboardIndustryCount } from "@/lib/dashboard/api";
import RangeEmpty from "@/components/dashboard/RangeEmpty";
import { emptyInDates, industryRows } from "@/lib/dashboard/dashboard";

/** Renders the card from the counts, which arrive most emails first. */
export default function IndustryEmails({
  industries,
  testMode,
  phrase,
  onAllTime,
}: Readonly<{
  industries: DashboardIndustryCount[];
  testMode: boolean;
  /** The chosen days in words (`datesPhrase`), or null for all time. */
  phrase: string | null;
  onAllTime: () => void;
}>) {
  const { rows, total } = industryRows(industries);
  const top = Math.max(1, ...rows.map((row) => row.count));

  return (
    <section className="card dash-card dash-industries" aria-labelledby="dash-industry-heading">
      <h2 id="dash-industry-heading">Industry-wise Emails Sent</h2>
      {/* Test sends are counted only while test mode is on, as on the campaign chart. */}
      <p className="dash-note">
        Emails sent per lead industry · {phrase ?? "All time"}
        {testMode ? " · includes test sends" : ""}
      </p>
      {total === 0 && phrase && <RangeEmpty text={emptyInDates("industry", phrase)} onAllTime={onAllTime} />}
      {total === 0 && !phrase && (
        <EmptyState title="No emails sent yet" description="Industries appear here once an email is sent." />
      )}
      {total === 0 ? null : (
        <ul className="dash-industry-list">
          {rows.map((row) => (
            <li key={row.key}>
              <Tooltip text={row.details}>
                <div className="dash-industry-row" role="group" tabIndex={0} aria-label={row.details}>
                  <span className="dash-industry-name">{row.name}</span>
                  <span>{row.count.toLocaleString("en-US")}</span>
                  <span className="dash-industry-track" aria-hidden="true">
                    <span className="dash-industry-bar" style={{ width: `${(row.count / top) * 100}%` }} />
                  </span>
                </div>
              </Tooltip>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
