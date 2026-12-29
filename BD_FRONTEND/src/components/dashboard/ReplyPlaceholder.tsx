/**
 * What stands beside "Replies by category" until a category is chosen (T-705).
 *
 * Needed so the right-hand card keeps its place and says what to do. The envelope is a plain,
 * decorative SVG coloured by the page's tokens.
 */
export default function ReplyPlaceholder() {
  return (
    <section className="card dash-card dash-reply-placeholder" aria-label="No category chosen">
      <svg width="150" height="100" viewBox="0 0 150 100" aria-hidden="true">
        <path
          className="dash-art-blob"
          d="M22 28C36 6 68 2 90 12s44 10 52 30-6 42-32 46-36-6-58 0S4 82 6 60s6-18 16-32Z"
        />
        <rect className="dash-art-envelope" x="40" y="28" width="62" height="46" rx="6" />
        <path className="dash-art-line" d="m45 34 26 21 26-21" />
        <path className="dash-art-line" d="m110 24 6-10m0 18 12-4" />
      </svg>
      <h2>Select a category to view details</h2>
      <p>Click on any reply category from the left panel</p>
    </section>
  );
}
