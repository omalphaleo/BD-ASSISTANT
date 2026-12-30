/**
 * Tests for the colour of a lead's reply, decided only by its stored category (task T-741).
 *
 * Needed so a positive reply stays green and a negative one red, everything else (also no category
 * and an unknown one) keeps the normal colour, the badge and the text always agree, the words of the
 * reply are never searched ("not interested" contains "interested"), and the thread colours only the
 * reply it belongs to. Synthetic data; no request is sent.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ReplyThread from "@/components/replies/ReplyThread";
import { categoryBadgeClass, categoryTextClass, categoryTone } from "@/lib/replies/replies";

describe("categoryTone", () => {
  it.each([
    ["interested", "positive"],
    ["not_interested", "negative"],
    ["unsubscribe", "negative"], // an opt-out
    ["out_of_office", "neutral"],
    ["not_now", "neutral"],
    ["wrong_person", "neutral"],
    ["unclear", "neutral"],
    ["unclassified", "neutral"],
    ["other", "neutral"],
    ["something_new", "neutral"], // an unknown category is never red or green
    ["", "neutral"],
    [null, "neutral"], // no category at all
    [undefined, "neutral"],
  ] as const)("%s is %s", (category, tone) => {
    expect(categoryTone(category)).toBe(tone);
  });

  it("the text class and the badge follow the same tone", () => {
    expect(categoryTextClass("interested")).toBe("reply-text-positive");
    expect(categoryBadgeClass("interested")).toContain("badge-ok");
    expect(categoryTextClass("not_interested")).toBe("reply-text-negative");
    expect(categoryBadgeClass("not_interested")).toContain("badge-danger");
    expect(categoryTextClass("unsubscribe")).toBe("reply-text-negative");
    expect(categoryBadgeClass("unsubscribe")).toContain("badge-danger");
    for (const neutral of ["out_of_office", "unclear", "unclassified", null, "mystery"]) {
      expect(categoryTextClass(neutral)).toBe("");
    }
  });

  it("looks at the category only, never at the reply's words", () => {
    // The function takes no text: a "not interested" reply cannot turn green through its words.
    expect(categoryTone("not_interested")).toBe("negative");
    expect(categoryTone.length).toBe(1);
  });
});

function thread(text: string, extra: Record<string, unknown>[] = []) {
  return [
    { direction: "outbound", subject: "Hello", text_body: "Our pitch", occurred_at: "2031-03-09T04:00:00Z", is_selected: false },
    { direction: "inbound", subject: "Re: Hello", text_body: text, occurred_at: "2031-03-10T04:00:00Z", is_selected: true },
    ...extra,
  ] as never;
}

describe("the reply in the conversation", () => {
  it("a positive category: green new text, the category badge with a check beside 'This reply'", () => {
    render(<ReplyThread thread={thread("Intreseted")} category="interested" />);

    expect(screen.getByText("Intreseted")).toHaveClass("reply-text-positive");
    expect(screen.getByText("This reply")).toBeInTheDocument();
    const badge = screen.getByText("Interested");
    expect(badge.querySelector("svg path")?.getAttribute("d")).toContain("M5 12.5"); // the check
    expect(screen.getAllByText("Interested")).toHaveLength(1); // the badge is not shown twice
  });

  it("a negative category: red text with a cross", () => {
    render(<ReplyThread thread={thread("not intrested")} category="not_interested" />);

    expect(screen.getByText("not intrested")).toHaveClass("reply-text-negative");
    expect(screen.getByText("Not interested").querySelector("svg path")?.getAttribute("d")).toContain("M7 7l10 10");
  });

  it.each([
    ["out_of_office", "Out of office"],
    ["unclear", "Unclear"],
    ["something_new", "something_new"], // unknown: shown as it is, normal colour
  ])("%s keeps the normal colour and shows no icon", (category, label) => {
    render(<ReplyThread thread={thread("Some text")} category={category} />);

    const text = screen.getByText("Some text");
    expect(text).not.toHaveClass("reply-text-positive");
    expect(text).not.toHaveClass("reply-text-negative");
    expect(screen.getByText(label).querySelector("svg")).toBeNull();
  });

  it("no category: normal colour and no category badge", () => {
    render(<ReplyThread thread={thread("Some text")} category={null} />);

    expect(screen.getByText("Some text")).not.toHaveClass("reply-text-negative");
    expect(screen.getByText("Some text")).not.toHaveClass("reply-text-positive");
    expect(screen.queryByText("Interested")).not.toBeInTheDocument();
  });

  it("only the reply the category belongs to is coloured; our email and other replies keep their colour", () => {
    const other = {
      direction: "inbound",
      subject: "Re: Hello",
      text_body: "An earlier reply",
      occurred_at: "2031-03-09T08:00:00Z",
      is_selected: false,
    };
    render(<ReplyThread thread={thread("Intreseted", [other])} category="interested" />);

    expect(screen.getByText("Intreseted")).toHaveClass("reply-text-positive");
    expect(screen.getByText("An earlier reply")).not.toHaveClass("reply-text-positive");
    expect(screen.getByText("Our pitch")).not.toHaveClass("reply-text-positive");
  });

  it("changing the category changes the colour", () => {
    const { rerender } = render(<ReplyThread thread={thread("Maybe")} category="unclear" />);
    expect(screen.getByText("Maybe")).not.toHaveClass("reply-text-positive");

    rerender(<ReplyThread thread={thread("Maybe")} category="interested" />);

    expect(screen.getByText("Maybe")).toHaveClass("reply-text-positive");
  });
});
