/**
 * "Replies by category": a donut of the replies beside all nine categories (T-695, T-697, T-705).
 *
 * Needed so the mix of answers can be seen and a category opened. A row with replies is a button;
 * the chosen one is tinted in its colour. The server counts; this draws each slice in proportion,
 * and every name and number is written, so colour is never the only cue.
 */
import DashboardIcon from "@/components/dashboard/DashboardIcons";
import type { DashboardResponse, ReplyCategory } from "@/lib/dashboard/api";
import RangeEmpty from "@/components/dashboard/RangeEmpty";
import { datesPhrase, emptyInDates, replyCount, replyLabel, replyRows, totalReplies } from "@/lib/dashboard/dashboard";

// With this radius the circle's circumference is 100, so a dash length is a percentage.
const RADIUS = 100 / (2 * Math.PI);

/** Renders the card for the replies received on the chosen days. */
export default function ReplyCategories({
  data,
  selected,
  onSelect,
  onAllTime,
}: Readonly<{
  data: DashboardResponse;
  selected?: ReplyCategory;
  onSelect: (category: ReplyCategory) => void;
  onAllTime: () => void;
}>) {
  const rows = replyRows(data);
  const total = totalReplies(data);
  const phrase = datesPhrase(data.date_from, data.date_to);
  const slices = rows.map((row, index) => ({
    ...row,
    share: total > 0 ? (row.count / total) * 100 : 0,
    before: total > 0 ? (rows.slice(0, index).reduce((sum, other) => sum + other.count, 0) / total) * 100 : 0,
  }));
  return (
    <section className="card dash-card dash-reply-card" aria-labelledby="dash-replies-heading">
      <div className="dash-band">
        <span className="dash-band-icon">
          <DashboardIcon name="emails_sent" />
        </span>
        <div>
          <h2 id="dash-replies-heading">Replies by category</h2>
          <p className="dash-note">{`${replyCount(total)} in total · ${phrase ?? "All time"}`}</p>
        </div>
      </div>
      {total === 0 && phrase && <RangeEmpty text={emptyInDates("replies", phrase)} onAllTime={onAllTime} />}
      {total === 0 && phrase ? null : (
      <div className="dash-reply-body">
        <div className="dash-donut">
          {/* The box ends at the ring's outer edge (radius plus half the 6.45 stroke). */}
          <svg viewBox="1.86 1.86 38.28 38.28" aria-hidden="true">
            <circle className="dash-donut-track" cx="21" cy="21" r={RADIUS} />
            {slices
              .filter((slice) => slice.count > 0)
              .map((slice) => (
                <circle
                  key={slice.category}
                  className="dash-reply-slice"
                  data-category={slice.category}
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
            <span>Total</span>
          </p>
        </div>
        <ul className="dash-reply-legend">
          {rows.map(({ category, count }) => {
            const content = (
              <>
                <span className="dash-reply-dot" aria-hidden="true" />
                <span>{replyLabel(category)}</span>
                <span>{count.toLocaleString("en-US")}</span>
              </>
            );
            return (
              <li key={category}>
                {count > 0 ? (
                  <button
                    type="button"
                    className="dash-reply-row"
                    data-category={category}
                    aria-pressed={category === selected}
                    aria-label={`${replyLabel(category)}: ${replyCount(count)}. Show them`}
                    onClick={() => onSelect(category)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="dash-reply-row" data-category={category}>
                    {content}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      )}
    </section>
  );
}
