/**
 * Tests for the Leads table's column choice and the Columns button (task T-733).
 *
 * Needed so the default columns, hiding and showing, "Reset to default", the choice kept after a
 * reload and kept apart for two users, the empty-value dashes, the technology "+N" and the panel's
 * keyboard behaviour cannot change unnoticed. Browser storage is faked with a plain map; every row
 * is synthetic.
 */
import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ColumnsButton from "@/components/search/ColumnsButton";
import ResultsTable from "@/components/search/ResultsTable";
import type { SearchRow } from "@/lib/api/types.gen";
import {
  columnsStorageKey,
  DEFAULT_COLUMNS,
  loadColumns,
  normalizeColumns,
  saveColumns,
  type ColumnId,
} from "@/lib/search/columns";
import { NO_SELECTION } from "@/lib/search/selection";
import { useLeadColumns } from "@/lib/search/use-columns";

// next/link needs the Next.js router at runtime; a plain anchor is enough here.
vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));

/** A synthetic lead; the company and a few fields can be overridden. */
function lead(id: string, company: SearchRow["company"], overrides: Partial<SearchRow> = {}): SearchRow {
  return {
    person_id: id,
    first_name: `First${id}`,
    last_name: "Last",
    title: "CFO",
    seniority: null,
    city: null,
    state: null,
    country: null,
    company,
    primary_email: null,
    owner: null,
    last_contacted_at: null,
    flags: [],
    badges: [],
    ...overrides,
  };
}

const ACME = {
  id: "c1",
  name: "Acme",
  industry: "Software",
  employee_count: 1200,
  hq_city: null,
  hq_state: null,
  hq_country: null,
  technologies: ["salesforce", "aws", "slack"],
  funding_stage: "Series B",
  annual_revenue: 2500000,
};

function table(rows: SearchRow[], visibleColumns?: readonly ColumnId[]) {
  return (
    <ResultsTable
      rows={rows}
      selection={NO_SELECTION}
      sort="name"
      direction="asc"
      onToggleRow={() => undefined}
      onTogglePage={() => undefined}
      onSort={() => undefined}
      visibleColumns={visibleColumns}
    />
  );
}

const headers = () => screen.getAllByRole("columnheader").map((header) => header.textContent?.trim());

beforeEach(() => {
  window.localStorage.clear();
});

describe("the columns of the table", () => {
  it("shows Name, Title, Company, Industry, Company size, Technology, Location, Email, Owner, Last contacted and Action", () => {
    render(table([lead("1", ACME)]));

    const names = headers();
    const wanted = [
      "Name",
      "Title",
      "Company",
      "Industry",
      "Company size",
      "Technology",
      "Location",
      "Email",
      "Owner",
      "Last contacted",
    ];
    // Order: each wanted column comes after the one before it, and Action is last.
    const positions = wanted.map((name) => names.findIndex((shown) => shown?.startsWith(name)));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(names[names.length - 1]).toBe("Action");
  });

  it("shows industry, the employee count, and the first two technologies with +N", () => {
    render(table([lead("1", ACME)]));

    const row = screen.getAllByRole("row")[1];
    expect(within(row).getByText("Software")).toBeInTheDocument();
    expect(within(row).getByText("1,200")).toBeInTheDocument();
    expect(within(row).getByText("salesforce, aws +1")).toBeInTheDocument();
  });

  it("shows — for an empty value, Unknown, no company and no technologies", () => {
    render(
      table([
        lead("1", { ...ACME, industry: "Unknown", employee_count: null, technologies: [] }),
        lead("2", null),
      ]),
    );

    for (const row of screen.getAllByRole("row").slice(1)) {
      // Industry, Company size and Technology cells all hold the dash.
      expect(within(row).getAllByText("—").length).toBeGreaterThanOrEqual(3);
    }
  });

  it("hides a column that is not chosen and shows an extra one that is", () => {
    render(table([lead("1", ACME)], DEFAULT_COLUMNS.filter((id) => id !== "industry").concat("funding_stage")));

    expect(headers().some((name) => name?.startsWith("Industry"))).toBe(false);
    expect(headers().some((name) => name?.startsWith("Funding stage"))).toBe(true);
    expect(screen.getByText("Series B")).toBeInTheDocument();
  });

  it("has no sort button on a column the server cannot sort", () => {
    render(table([lead("1", ACME)]));

    const industry = screen.getByRole("columnheader", { name: /Industry/ });
    expect(within(industry).queryByRole("button")).not.toBeInTheDocument();
    expect(within(screen.getByRole("columnheader", { name: /Company$/ })).getByRole("button")).toBeInTheDocument();
  });

  it("keeps the selection checkbox, Name and Action when every other column is hidden", () => {
    render(table([lead("1", ACME)], []));

    // The first header holds only the select-all checkbox, so it has no text.
    expect(headers().filter(Boolean)).toEqual(["Name", "Action"]);
  });
});

describe("saved choice", () => {
  it("drops unknown ids, restores the table's order and falls back to the default", () => {
    expect(normalizeColumns(["email", "gone", "title"])).toEqual(["title", "email"]);
    expect(normalizeColumns(["gone"])).toEqual([...DEFAULT_COLUMNS]);
    expect(normalizeColumns(undefined)).toEqual([...DEFAULT_COLUMNS]);
    expect(normalizeColumns([])).toEqual([]);
  });

  it("keeps each user's choice apart, and ignores unreadable saved text", () => {
    saveColumns("user-a", ["title"]);
    saveColumns("user-b", ["email", "city"]);

    expect(loadColumns("user-a")).toEqual(["title"]);
    expect(loadColumns("user-b")).toEqual(["email", "city"]);
    expect(loadColumns("user-c")).toEqual([...DEFAULT_COLUMNS]);
    window.localStorage.setItem(columnsStorageKey("user-d"), "{not json");
    expect(loadColumns("user-d")).toEqual([...DEFAULT_COLUMNS]);
  });

  it("the hook applies a change at once, keeps it after a reload and Reset goes back to the default", () => {
    const first = renderHook(() => useLeadColumns("user-a"));
    act(() => first.result.current.toggle("industry"));
    act(() => first.result.current.toggle("city"));
    expect(first.result.current.columns).not.toContain("industry");
    expect(first.result.current.columns).toContain("city");
    first.unmount();

    const reloaded = renderHook(() => useLeadColumns("user-a"));
    expect(reloaded.result.current.columns).not.toContain("industry");
    expect(reloaded.result.current.columns).toContain("city");
    const other = renderHook(() => useLeadColumns("user-b"));
    expect(other.result.current.columns).toEqual([...DEFAULT_COLUMNS]);

    act(() => reloaded.result.current.reset());
    expect(reloaded.result.current.columns).toEqual([...DEFAULT_COLUMNS]);
    expect(loadColumns("user-a")).toEqual([...DEFAULT_COLUMNS]);
  });
});

describe("the Columns button", () => {
  function setup(visible: readonly ColumnId[] = DEFAULT_COLUMNS) {
    const onToggle = vi.fn();
    const onReset = vi.fn();
    render(<ColumnsButton visible={visible} onToggle={onToggle} onReset={onReset} />);
    return { onToggle, onReset };
  }

  it("opens a panel with one checkbox per column; Name and Action are ticked and locked", async () => {
    setup();

    await userEvent.click(screen.getByRole("button", { name: "Columns" }));

    const panel = screen.getByRole("dialog", { name: "Choose columns" });
    expect(within(panel).getByRole("checkbox", { name: "Name" })).toBeDisabled();
    expect(within(panel).getByRole("checkbox", { name: "Action" })).toBeDisabled();
    expect(within(panel).getByRole("checkbox", { name: "Industry" })).toBeChecked();
    expect(within(panel).getByRole("checkbox", { name: "Funding stage" })).not.toBeChecked();
    for (const extra of ["Country", "State", "City", "Annual revenue", "Seniority", "Status"]) {
      expect(within(panel).getByRole("checkbox", { name: extra })).toBeInTheDocument();
    }
  });

  it("reports a ticked box, and Reset to default is off while the list is the default", async () => {
    const { onToggle, onReset } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));

    await userEvent.click(screen.getByRole("checkbox", { name: "City" }));
    expect(onToggle).toHaveBeenCalledWith("city");
    expect(screen.getByRole("button", { name: "Reset to default" })).toBeDisabled();
    expect(onReset).not.toHaveBeenCalled();
  });

  it("Reset to default works once the list differs", async () => {
    const { onReset } = setup(["title"]);
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));

    await userEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(onReset).toHaveBeenCalled();
  });

  it("moves focus into the panel, closes with Esc and returns focus to the button", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    expect(screen.getByRole("checkbox", { name: "Title" })).toHaveFocus();

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Columns" })).toHaveFocus();
  });

  it("closes on a click outside", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));

    await userEvent.click(document.body);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
