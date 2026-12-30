/**
 * The sentence a dated card shows instead of an empty graph (task T-731).
 *
 * Needed so a card with nothing in the chosen days says what is missing in plain words ("No emails
 * sent from 1 Dec 2026 to 29 Dec 2026") and offers "Show all time", which does the same as the All
 * time button at the top of the page. It sits in the middle of the card; the card's own controls
 * (dropdowns, buttons) stay above it.
 */

/** Renders the centred sentence and the link-style button. */
export default function RangeEmpty({ text, onAllTime }: Readonly<{ text: string; onAllTime: () => void }>) {
  return (
    <div className="dash-range-empty" role="status">
      <p>{text}</p>
      <button type="button" className="dash-link-button" onClick={onAllTime}>
        Show all time
      </button>
    </div>
  );
}
