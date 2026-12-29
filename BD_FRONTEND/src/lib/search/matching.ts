/**
 * Loads every lead matching the applied filters, page by page (task T-727).
 *
 * Needed so "Select all N leads" can add real lead IDs to the selection, which then survives
 * filter changes. SearchScreen calls it; it only calls the search API and holds no eligibility
 * rule (the server re-checks every ID when it is used).
 */
import { searchLeadsSearchLeadsPost } from "@/lib/api-client";
import type { SearchRow, SortDirection, SortField } from "@/lib/api/types.gen";
import type { FilterSet } from "@/lib/search/filters";
import { describeSearchFailure } from "@/lib/search/format";

/** The server's limit on leads in one campaign (MAX_CAMPAIGN_LEADS); also the Select all limit. */
export const MAX_SELECTABLE_LEADS = 10_000;

const PAGE_LIMIT = 200;
const RETRY_TEXT = "Could not load the matching leads. Refresh the list and try again.";
const CHANGED_TEXT = "The matching leads changed while loading. Try Select all again.";

/** Either every matching lead, or the message to show the user. */
export type MatchingLeads =
  | Readonly<{ leads: readonly SearchRow[] }>
  | Readonly<{ error: string }>;

/**
 * Fetches all leads matching `filters`.
 *
 * Returns an error instead of a partial list when a request fails, the matches exceed
 * MAX_SELECTABLE_LEADS, or the matches change between pages, so a selection is never silently
 * short of what "all" promised.
 */
export async function fetchMatchingLeads(
  filters: FilterSet,
  sort: SortField,
  direction: SortDirection,
): Promise<MatchingLeads> {
  const leads = new Map<string, SearchRow>();
  let total: number | null = null;
  for (let offset = 0; total === null || offset < total; offset += PAGE_LIMIT) {
    const page = await searchLeadsSearchLeadsPost({
      body: { filters, sort, direction, limit: PAGE_LIMIT, offset },
    }).catch(() => null);
    if (!page) return { error: RETRY_TEXT };
    if (!page.data) {
      return {
        error: `Could not load the matching leads. ${describeSearchFailure(page.response?.status)}`,
      };
    }
    if (page.data.total > MAX_SELECTABLE_LEADS) {
      return {
        error: `Select all supports up to ${MAX_SELECTABLE_LEADS.toLocaleString("en-US")} leads at once. Narrow the filters and try again.`,
      };
    }
    if (total !== null && page.data.total !== total) return { error: CHANGED_TEXT };
    total = page.data.total;
    page.data.items.forEach((item) => leads.set(item.person_id, item));
  }
  return leads.size === total ? { leads: [...leads.values()] } : { error: CHANGED_TEXT };
}
