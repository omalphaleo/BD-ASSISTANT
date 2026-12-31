/**
 * Tests for the Leads table's cut-off tooltip (task T-767).
 *
 * Needed so the tooltip keeps showing the full text of a heading or cell only while it is really
 * cut off, never for fully visible text or "—", never with a second browser title, and with the
 * whole Technology list whenever a name is hidden behind "+N". jsdom has no layout, so a cut-off
 * box is faked by giving an element a larger scrollWidth than clientWidth and hidden overflow.
 * Every row is synthetic.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ResultsTable from "@/components/search/ResultsTable";
import type { SearchRow } from "@/lib/api/types.gen";
import { NO_SELECTION } from "@/lib/search/selection";

// next/link needs the Next.js router at runtime; a plain anchor is enough here.
vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));

const LONG_INDUSTRY = "Information technology & services and consulting";

/** A synthetic lead with the company fields the tests change. */
function lead(company: Partial<NonNullable<SearchRow["company"]>>): SearchRow {
  return {
    person_id: "p1",
    first_name: "Ada",
    last_name: "Lovelace",
    title: "CFO",
    seniority: null,
    city: null,
    state: null,
    country: null,
    company: {
      id: "c1",
      name: "Acme",
      industry: "Retail",
      employee_count: 120,
      hq_city: null,
      hq_state: null,
      hq_country: null,
      technologies: [],
      funding_stage: null,
      annual_revenue: null,
      ...company,
    },
    primary_email: null,
    owner: null,
    last_contacted_at: null,
    flags: [],
    badges: [],
  };
}

function renderTable(row: SearchRow) {
  return render(
    <ResultsTable
      rows={[row]}
      selection={NO_SELECTION}
      sort="name"
      direction="asc"
      onToggleRow={() => undefined}
      onTogglePage={() => undefined}
      onSort={() => undefined}
      visibleColumns={["industry", "company_size", "technology"]}
    />,
  );
}

/** Makes an element look cut off: its text is wider than its box and the overflow is hidden. */
function cutOff(element: HTMLElement) {
  Object.defineProperty(element, "scrollWidth", { configurable: true, value: 300 });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: 100 });
  element.style.overflow = "hidden";
}

/** The body cell whose text starts with `text`. */
const cell = (text: string) =>
  screen.getAllByRole("cell").find((candidate) => candidate.textContent?.startsWith(text)) as HTMLElement;

/** Hovers `element` and waits out the 300 ms opening delay. */
function hover(element: HTMLElement) {
  fireEvent.mouseOver(element);
  act(() => {
    vi.advanceTimersByTime(300);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the cut-off tooltip", () => {
  it("a cut heading shows its full name after about 300 ms", () => {
    renderTable(lead({}));
    const heading = screen.getByRole("columnheader", { name: /Company size/ });
    cutOff(heading); // the heading reads "COMPANY ..." on screen

    fireEvent.mouseOver(heading);
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Company size");
  });

  it("a cut cell shows its full value; leaving the cell or pressing Escape closes it", () => {
    renderTable(lead({ industry: LONG_INDUSTRY }));
    const industry = cell(LONG_INDUSTRY);
    cutOff(industry.firstElementChild as HTMLElement); // the TruncatedText span

    hover(industry);
    expect(screen.getByRole("tooltip")).toHaveTextContent(LONG_INDUSTRY);
    // No second, browser tooltip on the cell or its text.
    expect(industry.querySelector("[title]")).toBeNull();

    fireEvent.mouseLeave(industry.closest("div") as HTMLElement);
    expect(screen.queryByRole("tooltip")).toBeNull();

    hover(industry);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("fully visible text and a dash show nothing, and no heading carries a title", () => {
    renderTable(lead({ employee_count: null }));
    hover(cell("Retail")); // fits: nothing is cut
    expect(screen.queryByRole("tooltip")).toBeNull();
    hover(screen.getByRole("columnheader", { name: /Industry/ }));
    expect(screen.queryByRole("tooltip")).toBeNull();

    const dash = cell("—");
    cutOff(dash.firstElementChild as HTMLElement);
    hover(dash);
    expect(screen.queryByRole("tooltip")).toBeNull(); // "—" never shows a tooltip

    expect(document.querySelector("th[title], th [title]")).toBeNull();
  });

  it("Technology lists every name when some are hidden behind +N, and nothing when all show", () => {
    const { unmount } = renderTable(lead({ technologies: ["salesforce", "aws", "slack"] }));
    hover(cell("salesforce, aws +1")); // nothing is clipped, yet one name is hidden
    expect(screen.getByRole("tooltip")).toHaveTextContent("salesforce, aws, slack");
    unmount();

    renderTable(lead({ technologies: ["salesforce", "aws"] }));
    hover(cell("salesforce, aws")); // both names are visible
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("two names cut by the column edge show the full list", () => {
    renderTable(lead({ technologies: ["salesforce", "amazon web services"] }));
    const technology = cell("salesforce");
    cutOff(technology.firstElementChild as HTMLElement);

    hover(technology);
    expect(screen.getByRole("tooltip")).toHaveTextContent("salesforce, amazon web services");
  });
});
