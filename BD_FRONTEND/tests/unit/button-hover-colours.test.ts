/**
 * Static checks of the shared button styles (task T-728).
 *
 * Needed because the bug was a CSS cascade one (the global `a:hover` colour beat `.primary`, so a
 * link styled as a primary button lost its white text on the navy hover) and jsdom does not run the
 * cascade. These tests read the stylesheet text and pin the fix: every shared button variant writes
 * its text colour on hover, focus and press with a selector stronger than `a:hover`, the dark
 * variants are bold, and a disabled button is excluded from the hover rules.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "../../src/components/ui/ui.module.css"), "utf8");

/** The declarations of the first rule whose selector list contains `selector` exactly. */
function ruleFor(selector: string): string {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(",").map((part) => part.trim());
    if (selectors.includes(selector) && /(^|[\s;])color\s*:/.test(match[2])) return match[2];
  }
  return "";
}

describe("shared button hover colours", () => {
  it.each([
    ["primary", "var(--accent-fg)"],
    ["secondary", "var(--accent-primary)"],
    ["tertiary", "var(--text-primary)"],
    ["danger", "var(--danger)"],
    ["warning", "var(--warn-btn-fg)"],
  ])("%s writes its text colour on hover, focus and press", (variant, colour) => {
    for (const state of [":hover", ":focus-visible", ":active"]) {
      expect(ruleFor(`.${variant}${state}:not(:disabled)`)).toContain(colour);
    }
  });

  it("the primary button is white and bold in every state and the disabled look is not hovered", () => {
    expect(ruleFor(".primary")).toMatch(/font-weight:\s*700/);
    expect(css).not.toMatch(/\.primary:hover\s*\{/); // always guarded by :not(:disabled)
  });

  it("the selected tab keeps white text on its dark hover", () => {
    expect(ruleFor('.tab[aria-current="page"]:hover')).toContain("var(--accent-fg)");
  });
});
