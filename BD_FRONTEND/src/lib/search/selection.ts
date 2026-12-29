/**
 * Selection state for the Leads search screen (task M3-A3, page state only).
 *
 * Needed so ticked leads stay ticked while filters, views and pages change: the selection is only
 * a set of lead IDs, never tied to what is on screen. Pure functions with no API calls; the
 * screen and the results table use them, and only the user or a successful assignment clears it.
 */

/** The ticked lead IDs, including leads the current filters or page do not show. */
export type Selection = ReadonlySet<string>;

/** Nothing selected. */
export const NO_SELECTION: Selection = new Set();

/** Ticks or unticks one lead, leaving every other ID alone. */
export function toggleRow(selection: Selection, personId: string): Selection {
  const ids = new Set(selection);
  if (ids.has(personId)) ids.delete(personId);
  else ids.add(personId);
  return ids;
}

/** True when there are visible rows and all of them are ticked (the header checkbox). */
export function isPageSelected(selection: Selection, pageIds: readonly string[]): boolean {
  return pageIds.length > 0 && pageIds.every((id) => selection.has(id));
}

/** True when some, but not all, visible rows are ticked (the header's indeterminate state). */
export function isPagePartlySelected(selection: Selection, pageIds: readonly string[]): boolean {
  return pageIds.some((id) => selection.has(id)) && !isPageSelected(selection, pageIds);
}

/** Header checkbox: ticks every visible row, or unticks only those when all were ticked. */
export function togglePage(selection: Selection, pageIds: readonly string[]): Selection {
  if (!isPageSelected(selection, pageIds)) return addToSelection(selection, pageIds);
  const ids = new Set(selection);
  pageIds.forEach((id) => ids.delete(id));
  return ids;
}

/** Merges `personIds` into the selection; it never removes anything (T-203). */
export function addToSelection(selection: Selection, personIds: readonly string[]): Selection {
  return new Set([...selection, ...personIds]);
}
