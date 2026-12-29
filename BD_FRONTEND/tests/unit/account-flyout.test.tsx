/**
 * Tests for the sidebar account menu as a flyout to the right of the account box (task T-736).
 *
 * Needed so the menu keeps opening beside the box in a portal (never clipped by the sidebar), with
 * My profile then Sign out, the menu roles, aria-expanded, the first item focused, Up and Down,
 * Escape returning focus to the box, a click outside or on the box closing it, and the fallback
 * above the box when there is no room on the right. jsdom has no layout, so every rectangle is
 * zero; only the structure and the keyboard are checked, not pixel positions.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import NavDropdown from "@/components/NavDropdown";

// next/link needs the Next.js router at runtime; a plain anchor is enough here.
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

/** The Sign out entry: a button that takes the menuitem role from the flyout, as LogoutButton does. */
function SignOut({ menuItem = false }: Readonly<{ menuItem?: boolean }>) {
  return (
    <button type="button" className="nav-menu-action" role={menuItem ? "menuitem" : undefined}>
      Sign out
    </button>
  );
}

const ITEMS = [{ label: "My profile", path: "/profile" }];

function renderMenu(flyout = true) {
  return render(
    <div>
      <button type="button">elsewhere</button>
      <NavDropdown
        label="Account"
        buttonContent="Account box"
        items={ITEMS}
        activePath={null}
        active={false}
        footer={<SignOut />}
        flyout={flyout}
      />
    </div>,
  );
}

const originalWidth = window.innerWidth;
afterEach(() => {
  Object.defineProperty(window, "innerWidth", { value: originalWidth, configurable: true });
});

describe("the account menu flyout", () => {
  it("opens in a portal on the page body with My profile then Sign out, and focuses the first item", async () => {
    const view = renderMenu();
    const box = screen.getByRole("button", { name: "Account box" });
    expect(box).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(box);

    const menu = screen.getByRole("menu", { name: "Account" });
    expect(box).toHaveAttribute("aria-expanded", "true");
    expect(box).toHaveAttribute("aria-haspopup", "menu");
    expect(view.container.contains(menu)).toBe(false); // outside the component, so nothing can clip it
    expect(document.body.contains(menu)).toBe(true);
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["My profile", "Sign out"]);
    expect(within(menu).getByRole("menuitem", { name: "My profile" })).toHaveFocus();
    expect(box).toHaveAttribute("data-flyout", "true"); // the arrow points right
  });

  it("Enter on the box opens it, Up and Down move between the items, Escape closes and returns focus", async () => {
    renderMenu();
    const box = screen.getByRole("button", { name: "Account box" });
    box.focus();

    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("menuitem", { name: "My profile" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "My profile" })).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("aria-expanded", "false");
  });

  it("Space opens it too", async () => {
    renderMenu();
    screen.getByRole("button", { name: "Account box" }).focus();

    await userEvent.keyboard(" ");

    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("clicking the box again, clicking outside, or choosing an item closes it", async () => {
    renderMenu();
    const box = screen.getByRole("button", { name: "Account box" });

    await userEvent.click(box);
    await userEvent.click(box);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await userEvent.click(box);
    await userEvent.click(screen.getByRole("menuitem", { name: "My profile" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("with no room on the right it opens above the box, as before", async () => {
    Object.defineProperty(window, "innerWidth", { value: 100, configurable: true });
    const view = renderMenu();

    await userEvent.click(screen.getByRole("button", { name: "Account box" }));

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(view.container.querySelector(".nav-dropdown-list")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Account box" })).not.toHaveAttribute("data-flyout");
  });

  it("without the flyout prop (the top-right menu) the list stays in place and is unchanged", async () => {
    const view = renderMenu(false);

    await userEvent.click(screen.getByRole("button", { name: "Account box" }));

    expect(view.container.querySelector(".nav-dropdown-list")).not.toBeNull();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Account box" })).not.toHaveAttribute("aria-haspopup");
  });
});
