/**
 * Unit tests for the pure "Choose columns" helpers (tasks M2-A2 UI, T-734).
 *
 * Needed so the default ticks, the PUT body, the missing-required and used-twice checks and the
 * field grouping cannot regress. No rendering and no API calls; the data is synthetic.
 */
import { describe, expect, it } from "vitest";

import type { MappingColumnResponse } from "@/lib/api/types.gen";
import {
  choicesFromColumns,
  defaultChoices,
  duplicateTargets,
  groupFields,
  missingNotedFields,
  missingRequired,
  toEntries,
} from "@/lib/import/mapping-form";

function column(
  index: number,
  header: string,
  target: string | null,
  overrides: Partial<MappingColumnResponse> = {},
): MappingColumnResponse {
  return {
    column_index: index,
    source_header: header,
    target_field: target,
    origin: target ? "builtin" : "unmapped",
    is_reassigned: false,
    samples: [],
    suggested_field: target,
    ...overrides,
  };
}

const COLUMNS = [
  column(0, "First Name", "first_name"),
  column(1, "Email", "email"),
  column(2, "Industry", "industry"),
  column(3, "Seniority", "seniority"), // matched, but not a main field
  column(4, "Mystery", null),
];

describe("choicesFromColumns", () => {
  it("ticks the main matched fields, leaves other matched fields unticked and shows them", () => {
    const choices = choicesFromColumns(COLUMNS);

    expect(choices[0]).toEqual({ include: true, field: "first_name" });
    expect(choices[2]).toEqual({ include: true, field: "industry" });
    expect(choices[3]).toEqual({ include: false, field: "seniority" });
    expect(choices[4]).toEqual({ include: false, field: null });
  });

  it("shows a saved mapping as saved: ticked exactly where a field was saved", () => {
    const saved = [
      column(0, "First Name", "first_name", { origin: "saved" }),
      column(1, "Seniority", "seniority", { origin: "saved" }),
      column(2, "Industry", null, { origin: "unmapped", suggested_field: "industry" }),
    ];

    expect(choicesFromColumns(saved)).toEqual({
      0: { include: true, field: "first_name" },
      1: { include: true, field: "seniority" },
      2: { include: false, field: "industry" },
    });
  });

  it("a source profile's columns are all ticked", () => {
    const columns = [column(0, "Seniority", "seniority", { origin: "profile" })];

    expect(choicesFromColumns(columns)[0].include).toBe(true);
  });
});

describe("defaultChoices", () => {
  it("one column per field, main fields ticked, and the first column keeps a shared field", () => {
    const columns = [
      column(0, "Industry", null, { suggested_field: "industry" }),
      column(1, "Sector", null, { suggested_field: "industry" }),
      column(2, "Seniority", null, { suggested_field: "seniority" }),
    ];

    expect(defaultChoices(columns)).toEqual({
      0: { include: true, field: "industry" },
      1: { include: false, field: "industry" },
      2: { include: false, field: "seniority" },
    });
  });
});

describe("toEntries", () => {
  it("sends the field of ticked columns and no field for the rest", () => {
    const entries = toEntries({
      0: { include: true, field: "email" },
      1: { include: false, field: "industry" },
      2: { include: true, field: null },
    });

    expect(entries).toEqual([
      { column_index: 0, target_field: "email" },
      { column_index: 1, target_field: null },
      { column_index: 2, target_field: null },
    ]);
  });
});

describe("checks", () => {
  it("duplicateTargets: a field used by two ticked columns, unticked ones do not count", () => {
    const twice = { 0: { include: true, field: "email" }, 1: { include: true, field: "email" } };
    const oneTicked = { 0: { include: true, field: "email" }, 1: { include: false, field: "email" } };

    expect([...duplicateTargets(twice)]).toEqual(["email"]);
    expect(duplicateTargets(oneTicked).size).toBe(0);
  });

  it("missingRequired: names the required fields that no ticked column fills", () => {
    const choices = { 0: { include: true, field: "email" }, 1: { include: false, field: "first_name" } };

    expect(missingRequired(choices, ["first_name", "email"])).toEqual(["first_name"]);
  });

  it("missingNotedFields: industry, company size and technology that are not imported", () => {
    const choices = { 0: { include: true, field: "industry" }, 1: { include: false, field: "technologies" } };

    expect(missingNotedFields(choices).map((field) => field.label)).toEqual(["Company size", "Technology"]);
  });
});

describe("groupFields", () => {
  it("keeps the server order inside each group", () => {
    const grouped = groupFields([
      { key: "a", group: "person" },
      { key: "b", group: "email" },
      { key: "c", group: "person" },
    ]);

    expect(grouped.map(([group]) => group)).toEqual(["person", "email"]);
    expect(grouped[0][1].map((f) => f.key)).toEqual(["a", "c"]);
  });
});
