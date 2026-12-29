/**
 * A reply's category as a badge: its name, with a check for a positive category and a cross for a
 * negative one (T-741).
 *
 * Needed so colour is never the only signal and so the badge and the colour of the reply text, both
 * decided by `categoryTone`, always agree. The icon is decorative; the name carries the meaning.
 */
import { categoryBadgeClass, categoryLabel, categoryTone } from "@/lib/replies/replies";

/** Renders the badge for `category`; `compact` is the small size used beside "This reply". */
export default function CategoryBadge({
  category,
  compact = false,
}: Readonly<{ category: string; compact?: boolean }>) {
  const tone = categoryTone(category);
  return (
    <span className={`${categoryBadgeClass(category)}${compact ? " badge-compact" : ""}`}>
      {tone !== "neutral" && (
        <svg
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
          style={{ marginRight: 4, verticalAlign: "-1px" }}
        >
          <path d={tone === "positive" ? "M5 12.5l4.5 4.5L19 7.5" : "M7 7l10 10M17 7L7 17"} />
        </svg>
      )}
      {categoryLabel(category)}
    </span>
  );
}
