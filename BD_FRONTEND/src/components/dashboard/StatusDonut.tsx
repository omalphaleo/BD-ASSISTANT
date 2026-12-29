/**
 * The "Overall Campaign Status" donut with its total and legend (T-691).
 *
 * Needed so the dashboard shows at a glance how many campaigns are in each state. The server
 * groups the statuses and counts them; this only draws each slice in proportion to its count.
 */
import EmptyState from "@/components/ui/EmptyState";
import type { CampaignGroupCount } from "@/lib/dashboard/api";
import { GROUP_LABELS } from "@/lib/dashboard/dashboard";

// With this radius the circle's circumference is 100, so a dash length is a percentage.
const RADIUS = 100 / (2 * Math.PI);

/**
 * Renders the card: always every campaign with today's status (the centre number is Total
 * Campaigns). With days chosen, `inDates` is the sentence about the campaigns created in them.
 */
export default function StatusDonut({
  groups,
  total,
  inDates,
}: Readonly<{ groups: CampaignGroupCount[]; total: number; inDates: string | null }>) {
  const slices = groups.map((item, index) => ({
    ...item,
    share: total > 0 ? (item.count / total) * 100 : 0,
    before: total > 0 ? (groups.slice(0, index).reduce((sum, other) => sum + other.count, 0) / total) * 100 : 0,
  }));
  return (
    <section className="card dash-card dash-donut-card" aria-labelledby="dash-status-heading">
      <h2 id="dash-status-heading">Overall Campaign Status</h2>
      <p className="dash-note">All campaigns · Now</p>
      {total === 0 && (
        <EmptyState title="No campaigns yet" description="Campaigns appear here once one is created." />
      )}
      {total === 0 ? null : (
        <div className="dash-donut-body">
          <div className="dash-donut">
            {/* The box ends at the ring's outer edge (radius plus half the 6.45 stroke). */}
            <svg viewBox="1.86 1.86 38.28 38.28" aria-hidden="true">
              <circle className="dash-donut-track" cx="21" cy="21" r={RADIUS} />
              {slices
                .filter((slice) => slice.count > 0)
                .map((slice) => (
                  <circle
                    key={slice.group}
                    className="dash-donut-slice"
                    data-group={slice.group}
                    cx="21"
                    cy="21"
                    r={RADIUS}
                    strokeDasharray={`${slice.share} ${100 - slice.share}`}
                    // 25 starts the first slice at twelve o'clock.
                    strokeDashoffset={25 - slice.before}
                  />
                ))}
            </svg>
            <p className="dash-donut-total">
              <strong>{total.toLocaleString("en-US")}</strong>
              <span>{total === 1 ? "Campaign" : "Campaigns"}</span>
            </p>
          </div>
          <ul className="dash-legend-list" aria-label="Campaigns by status">
            {slices.map((slice) => (
              <li key={slice.group}>
                <span className="dash-dot" data-group={slice.group} aria-hidden="true" />
                <span>{GROUP_LABELS[slice.group]}</span>
                <strong>{slice.count.toLocaleString("en-US")}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {inDates && <p className="dash-in-dates">{inDates}</p>}
    </section>
  );
}
