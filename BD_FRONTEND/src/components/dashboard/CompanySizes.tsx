"use client";

/**
 * "Company Size Performance": leads emailed and replied for SMB, Mid-market and Enterprise (T-713).
 *
 * Needed so the dashboard shows which company size is emailed most and which replies most. The
 * server counts, scopes and groups the leads; this draws two bars per group on one scale from 0,
 * with the saved size range and the reply rate under them.
 */
import EmptyState from "@/components/ui/EmptyState";
import Tooltip from "@/components/ui/Tooltip";
import type { DashboardCompanySizes } from "@/lib/dashboard/api";
import RangeEmpty from "@/components/dashboard/RangeEmpty";
import { emptyInDates, percentOf, sizeRange, SIZE_NAMES } from "@/lib/dashboard/dashboard";

/** The two bars of a group; the colours are those of Sent and Replies on the activity chart. */
const BARS = [
  { key: "emailed", label: "Leads emailed", line: "sent" },
  { key: "replied", label: "Leads replied", line: "replies" },
] as const;

/** Renders the card from the three groups, which arrive smallest first. */
export default function CompanySizes({
  sizes,
  testMode,
  phrase,
  onAllTime,
}: Readonly<{
  sizes: DashboardCompanySizes;
  testMode: boolean;
  /** The chosen days in words (`datesPhrase`), or null for all time. */
  phrase: string | null;
  onAllTime: () => void;
}>) {
  const { groups, unsized_emailed: unsized } = sizes;
  const emailed = groups.reduce((sum, group) => sum + group.emailed, unsized);
  const top = Math.max(1, ...groups.map((group) => group.emailed));

  return (
    <section className="card dash-card dash-sizes" aria-labelledby="dash-sizes-heading">
      <h2 id="dash-sizes-heading">Company Size Performance</h2>
      {/* Test sends are counted only while test mode is on, as on the other cards. */}
      <p className="dash-note">
        Leads emailed and replied · {phrase ?? "All time"}
        {testMode ? " · includes test sends" : ""}
      </p>
      <ul className="dash-legend" aria-label="Bar colours">
        {BARS.map(({ label, line }) => (
          <li key={line}>
            <span className="dash-dot" data-line={line} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
      {emailed === 0 ? (
        phrase ? (
          <RangeEmpty text={emptyInDates("sizes", phrase)} onAllTime={onAllTime} />
        ) : (
          <EmptyState title="No emails sent yet" />
        )
      ) : (
        <>
          <ul className="dash-size-list">
            {groups.map((group) => {
              const name = SIZE_NAMES[group.key];
              const range = sizeRange(group.min_employees, group.max_employees);
              const rate = percentOf(group.replied, group.emailed);
              const details = [
                name,
                ...BARS.map(({ key, label }) => `${label}: ${group[key].toLocaleString("en-US")}`),
                `Reply rate: ${rate}`,
              ].join("\n");
              return (
                <li key={group.key}>
                  <Tooltip text={details} placement="below">
                    <div className="dash-size-group" role="group" tabIndex={0} aria-label={details}>
                      <span className="dash-size-plot">
                        {BARS.map(({ key, line }) => (
                          <span key={key} className="dash-size-cell">
                            <span>{group[key].toLocaleString("en-US")}</span>
                            {group[key] > 0 && (
                              <span
                                className="dash-size-bar"
                                data-line={line}
                                style={{ height: `calc(160 * var(--u) * ${group[key] / top})` }}
                              />
                            )}
                          </span>
                        ))}
                      </span>
                      <strong>{name}</strong>
                      {range && <span className="dash-size-range">{range}</span>}
                      <span>{group.emailed === 0 ? rate : `${rate} replied`}</span>
                    </div>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
          {unsized > 0 && (
            <p className="dash-size-note">
              {unsized.toLocaleString("en-US")} emailed {unsized === 1 ? "lead has" : "leads have"} no company size
            </p>
          )}
        </>
      )}
    </section>
  );
}
