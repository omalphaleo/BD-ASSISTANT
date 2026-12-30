/**
 * Pure helpers behind the "Choose columns" step of the import wizard (tasks M2-A2, T-734).
 *
 * Needed so the step's logic (which columns are ticked by default, what is sent to the server,
 * which required fields are missing, which fields are used twice) is testable without rendering.
 * The hints are for the user only; the server still refuses a field used by two columns (422),
 * reports a missing required field, and is the source of truth. A column that is not ticked is
 * sent as "no field", so it is stored as unmapped and the import job never reads it.
 */
import type { MappingColumnResponse, MappingEntry } from "@/lib/api/types.gen";

/** What the user chose for one file column: whether it is imported, and as which lead field. */
export type ColumnChoice = Readonly<{ include: boolean; field: string | null }>;

/** The choice per column index. */
export type Choices = Record<number, ColumnChoice>;

/**
 * The fields ticked by default when the file has a matching column: name (first and last), title,
 * company, industry, company size, technology, location (city, state, country) and email. The
 * required fields are always added by the step itself.
 */
export const MAIN_FIELDS: ReadonlySet<string> = new Set([
  "first_name",
  "last_name",
  "title",
  "company_name",
  "industry",
  "employee_count",
  "technologies",
  "city",
  "state",
  "country",
  "email",
]);

/** The three company fields the step tells the user about when the file has none of them. */
export const NOTED_FIELDS: readonly { key: string; label: string }[] = [
  { key: "industry", label: "Industry" },
  { key: "employee_count", label: "Company size" },
  { key: "technologies", label: "Technology" },
];

/** The field a column shows in "Import as": its mapping, or what its header would suggest. */
function shownField(column: MappingColumnResponse): string | null {
  return column.target_field ?? column.suggested_field ?? null;
}

/**
 * The starting choices. A saved mapping is shown as saved (a column is ticked when it has a
 * field). Otherwise a column is ticked when it has a suggested field that is a main field, or
 * when a source profile supplied it (the profile says what to import).
 */
export function choicesFromColumns(columns: MappingColumnResponse[]): Choices {
  return Object.fromEntries(
    columns.map((column) => {
      const mapped = column.target_field !== null;
      const include =
        column.origin === "saved" || column.origin === "profile" ? mapped : mapped && MAIN_FIELDS.has(column.target_field!);
      return [column.column_index, { include, field: shownField(column) }];
    }),
  );
}

/**
 * The default choices ("Reset to default"): the suggestion for each header, one column per field
 * (the first column that suggests a field keeps it), ticked when it is a main field.
 */
export function defaultChoices(columns: MappingColumnResponse[]): Choices {
  const claimed = new Set<string>();
  return Object.fromEntries(
    columns.map((column) => {
      const field = column.suggested_field ?? null;
      const free = field !== null && !claimed.has(field);
      if (field !== null && free) claimed.add(field);
      return [column.column_index, { include: free && MAIN_FIELDS.has(field), field }];
    }),
  );
}

/** Body of `PUT /imports/{id}/mapping`: one entry per column; a column left out has no field. */
export function toEntries(choices: Choices): MappingEntry[] {
  return Object.entries(choices).map(([index, choice]) => ({
    column_index: Number(index),
    target_field: choice.include ? choice.field : null,
  }));
}

/** Fields chosen by more than one ticked column (UI hint only; unticked columns do not count). */
export function duplicateTargets(choices: Choices): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { include, field } of Object.values(choices)) {
    if (!include || field === null) continue;
    if (seen.has(field)) repeated.add(field);
    seen.add(field);
  }
  return repeated;
}

/** The fields that ticked columns will fill. */
export function importedFields(choices: Choices): Set<string> {
  return new Set(
    Object.values(choices).flatMap(({ include, field }) => (include && field !== null ? [field] : [])),
  );
}

/** Keys of the required fields that no ticked column fills. */
export function missingRequired(choices: Choices, requiredKeys: readonly string[]): string[] {
  const filled = importedFields(choices);
  return requiredKeys.filter((key) => !filled.has(key));
}

/** The company fields (industry, company size, technology) that no ticked column fills. */
export function missingNotedFields(choices: Choices): { key: string; label: string }[] {
  const filled = importedFields(choices);
  return NOTED_FIELDS.filter((field) => !filled.has(field.key));
}

/** Splits target fields into groups, keeping the server's order. */
export function groupFields<T extends { group: string }>(fields: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const field of fields) {
    groups.set(field.group, [...(groups.get(field.group) ?? []), field]);
  }
  return [...groups.entries()];
}
