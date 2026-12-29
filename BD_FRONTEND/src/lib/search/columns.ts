/**
 * The columns of the Leads table and which of them a user sees (task T-733).
 *
 * Needed so the table can show Industry, Company size and Technology by default and let each user
 * choose other stored fields with the "Columns" button. This file holds the list of columns, the
 * default choice, and reading and writing the saved choice. The choice is kept in the browser
 * (localStorage), under a key that includes the user id, because the user record has no preferences
 * column and a new one would need a migration. Hiding a column only hides it: filters, the
 * selection and the CSV export never read this choice.
 */

/** Every column the user can switch; "name" and "action" are always shown and not in this list. */
export type ColumnId =
  | "title"
  | "company"
  | "industry"
  | "company_size"
  | "technology"
  | "location"
  | "email"
  | "owner"
  | "last_contacted_at"
  | "status"
  | "campaign"
  | "seniority"
  | "country"
  | "state"
  | "city"
  | "funding_stage"
  | "annual_revenue";

/** The two columns that are pinned to the sides and cannot be hidden. */
export const LOCKED_COLUMNS = [
  { id: "name", label: "Name" },
  { id: "action", label: "Action" },
] as const;

/** Every switchable column in table order, with its label in the panel and in the header. */
export const COLUMN_CHOICES: readonly { id: ColumnId; label: string }[] = [
  { id: "title", label: "Title" },
  { id: "company", label: "Company" },
  { id: "industry", label: "Industry" },
  { id: "company_size", label: "Company size" },
  { id: "technology", label: "Technology" },
  { id: "location", label: "Location" },
  { id: "email", label: "Email" },
  { id: "owner", label: "Owner" },
  { id: "last_contacted_at", label: "Last contacted" },
  { id: "status", label: "Status" },
  { id: "campaign", label: "Active campaign" },
  { id: "seniority", label: "Seniority" },
  { id: "country", label: "Country" },
  { id: "state", label: "State" },
  { id: "city", label: "City" },
  { id: "funding_stage", label: "Funding stage" },
  { id: "annual_revenue", label: "Annual revenue" },
];

/**
 * The default columns, in the order of the table: Name, Title, Company, Industry, Company size,
 * Technology, Location, Email, Owner, Last contacted, Action. Status and Active campaign were
 * already on the page (cooling-off, opted-out and campaign badges), so they stay on by default.
 */
export const DEFAULT_COLUMNS: readonly ColumnId[] = [
  "title",
  "company",
  "industry",
  "company_size",
  "technology",
  "location",
  "email",
  "owner",
  "last_contacted_at",
  "status",
  "campaign",
];

const KNOWN = new Set<string>(COLUMN_CHOICES.map((choice) => choice.id));

/** The saved ids with unknown ones dropped, duplicates removed and the table's own order restored. */
export function normalizeColumns(saved: unknown): ColumnId[] {
  if (!Array.isArray(saved)) return [...DEFAULT_COLUMNS];
  const wanted = new Set(saved.filter((id): id is string => typeof id === "string" && KNOWN.has(id)));
  // A saved list with nothing usable in it (every column was removed from the app) means "default".
  if (wanted.size === 0 && saved.length > 0) return [...DEFAULT_COLUMNS];
  return COLUMN_CHOICES.filter((choice) => wanted.has(choice.id)).map((choice) => choice.id);
}

/** The browser-storage key of one user's choice. */
export function columnsStorageKey(userId: string): string {
  return `alphaleo.leads.columns.v1.${userId}`;
}

/** The user's saved columns, or the default when nothing (or something unreadable) is saved. */
export function loadColumns(userId: string, storage: Pick<Storage, "getItem"> | null = browserStorage()): ColumnId[] {
  try {
    const raw = storage?.getItem(columnsStorageKey(userId));
    return raw ? normalizeColumns(JSON.parse(raw)) : [...DEFAULT_COLUMNS];
  } catch {
    return [...DEFAULT_COLUMNS];
  }
}

/** Saves the user's columns; a full or blocked storage is ignored (the choice then lasts until reload). */
export function saveColumns(
  userId: string,
  columns: readonly ColumnId[],
  storage: Pick<Storage, "setItem"> | null = browserStorage(),
): void {
  try {
    storage?.setItem(columnsStorageKey(userId), JSON.stringify(columns));
  } catch {
    // Nothing to do: the choice is still applied on screen.
  }
}

/** True when the list is exactly the default one (the Reset button is then not needed). */
export function isDefaultColumns(columns: readonly ColumnId[]): boolean {
  return columns.length === DEFAULT_COLUMNS.length && DEFAULT_COLUMNS.every((id, index) => columns[index] === id);
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
