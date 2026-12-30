"use client";

/**
 * A header drop-down: a button (or a link plus a small arrow button) that opens a short list of links.
 *
 * Needed for the Leads group, the Admin menu and the user menu (Phase 4). It follows the
 * disclosure pattern: the button has `aria-expanded`, Escape closes it and returns focus to the
 * button, a click or Tab outside closes it, and choosing a link closes it. Links keep normal
 * link behaviour (so keyboard, middle-click and screen readers work); it decides no access.
 *
 * T-736: with `flyout` (the sidebar account box) the list opens to the right of the button, like the
 * Leads "Filter by" flyout (components/search/FilterCascade): rendered in a portal on the page body
 * with `position: fixed`, so the sidebar's overflow cannot clip it and it floats over the page; its
 * bottom lines up with the button's bottom, so it grows upwards; it has the menu roles, Up and Down
 * move between items, and it re-measures on resize, scroll and when the button changes size (the
 * sidebar collapsing). With no room on the right it opens above the button as before.
 */
import Link from "next/link";
import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { appZoom, designZoom } from "@/lib/app-zoom";
import type { NavLinkItem } from "@/lib/nav-menu";

/** The flyout is at least this wide in screen pixels (divided by the design zoom to get page pixels). */
const FLYOUT_MIN_WIDTH_100 = 180;
/** The gap between the button and the flyout, and a margin to the window edge, in screen pixels. */
const FLYOUT_GAP_100 = 8;

type FlyoutPosition = Readonly<{ left: number; bottom: number; maxHeight: number }>;

export type NavDropdownProps = Readonly<{
  label: string;
  /** Text or markup inside the button when it differs from `label`. */
  buttonContent?: ReactNode;
  items: readonly NavLinkItem[];
  /** The path of the page being shown, to mark the current item. */
  activePath: string | null;
  /** True when the page shown belongs to this menu (underlines the trigger). */
  active: boolean;
  /** When set, the label is a link to this path and a separate arrow button opens the menu. */
  href?: string;
  /** Extra content at the end of the list, such as the Sign out button. */
  footer?: ReactNode;
  align?: "start" | "end";
  /** Opens the list to the right of the button, outside its container (the sidebar account box). */
  flyout?: boolean;
}>;

/** The small arrow shared by every trigger: down, or right for a menu that opens sideways. */
function Chevron({ right = false }: Readonly<{ right?: boolean }>) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d={right ? "m9 6 6 6-6 6" : "m6 9 6 6 6-6"} />
    </svg>
  );
}

/** Renders the trigger and, while open, the list of links. */
export default function NavDropdown({
  label,
  buttonContent,
  items,
  activePath,
  active,
  href,
  footer,
  align = "start",
  flyout = false,
}: NavDropdownProps) {
  const [open, setOpen] = useState(false);
  // Where a flyout goes: to the right of the button, or above it when there is no room.
  const [side, setSide] = useState<"right" | "above">("right");
  const [position, setPosition] = useState<FlyoutPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const focusedOnOpen = useRef(false);
  const listId = useId();
  const sideways = flyout && side === "right";

  /** Measures the button and decides whether the flyout fits on its right. */
  const measure = useCallback(() => {
    const trigger = buttonRef.current;
    if (!trigger || !flyout) return;
    // Rectangles and the window are in unzoomed pixels; the fixed flyout is placed in page pixels.
    const zoom = appZoom();
    const rect = trigger.getBoundingClientRect();
    const needed = (FLYOUT_MIN_WIDTH_100 + 2 * FLYOUT_GAP_100) / designZoom();
    if ((window.innerWidth - rect.right) / zoom < needed) {
      setSide("above");
      setPosition(null);
      return;
    }
    setSide("right");
    setPosition({
      left: rect.right / zoom,
      bottom: (window.innerHeight - rect.bottom) / zoom,
      maxHeight: rect.bottom / zoom - 12,
    });
  }, [flyout]);

  // Measuring the real button after layout, and forgetting the position on close, is the point.
  useLayoutEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (open) measure();
    else setPosition(null);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [open, measure]);

  // The flyout is fixed, so it follows the button when the window, a scroller or the sidebar changes.
  useEffect(() => {
    if (!open || !flyout) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const trigger = buttonRef.current;
    const observer = typeof ResizeObserver === "undefined" || !trigger ? null : new ResizeObserver(measure);
    if (trigger) observer?.observe(trigger);
    if (trigger?.parentElement) observer?.observe(trigger.parentElement);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      observer?.disconnect();
    };
  }, [open, flyout, measure]);

  // Opening a flyout puts the cursor on its first item, so Up and Down work at once.
  useEffect(() => {
    if (!open) {
      focusedOnOpen.current = false;
      return;
    }
    if (sideways && position && !focusedOnOpen.current) {
      focusedOnOpen.current = true;
      listRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }
  }, [open, sideways, position]);

  // A click outside both the button and the portal list closes the flyout.
  useEffect(() => {
    if (!open || !flyout) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, flyout]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    }
  }

  // Up and Down (and Home and End) move between the items of a sideways menu.
  function onListKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const entries = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    if (entries.length === 0) return;
    event.preventDefault();
    const index = entries.indexOf(document.activeElement as HTMLElement);
    const target =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? entries.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length;
    entries[target].focus();
  }

  // Close when focus leaves the whole control (Tab away or a click elsewhere); the list of a
  // flyout lives in a portal, so it counts as part of the control.
  function onBlur(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    if (!rootRef.current?.contains(next) && !listRef.current?.contains(next)) setOpen(false);
  }

  const button = (
    <button
      ref={buttonRef}
      type="button"
      className="nav-dropdown-button"
      aria-expanded={open}
      aria-haspopup={flyout ? "menu" : undefined}
      aria-controls={open ? listId : undefined}
      aria-label={href ? `${label} menu` : undefined}
      data-flyout={sideways || undefined}
      onClick={() => setOpen((value) => !value)}
    >
      {href ? null : <span>{buttonContent ?? label}</span>}
      <Chevron right={sideways} />
    </button>
  );

  return (
    <div
      ref={rootRef}
      className="nav-dropdown"
      data-active={active ? "true" : undefined}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      {href ? (
        <>
          <Link
            href={href}
            className="nav-dropdown-link"
            aria-current={activePath === href ? "page" : undefined}
          >
            {label}
          </Link>
          {button}
        </>
      ) : (
        button
      )}
      {open && sideways && position &&
        createPortal(
          <ul
            id={listId}
            ref={listRef}
            role="menu"
            aria-label={label}
            className="nav-flyout"
            style={{ left: position.left, bottom: position.bottom, maxHeight: position.maxHeight }}
            onKeyDown={onListKeyDown}
            onBlur={onBlur}
          >
            {items.map((item) => (
              <li key={item.path} role="none">
                <Link
                  href={item.path}
                  role="menuitem"
                  aria-current={item.path === activePath ? "page" : undefined}
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </Link>
              </li>
            ))}
            {footer && (
              <li role="none" onClick={() => setOpen(false)}>
                {isValidElement(footer)
                  ? cloneElement(footer as ReactElement<{ menuItem?: boolean }>, { menuItem: true })
                  : footer}
              </li>
            )}
          </ul>,
          document.body,
        )}
      {open && !sideways && (
        <ul id={listId} className={`nav-dropdown-list nav-dropdown-${align}`}>
          {items.map((item) => (
            <li key={item.path}>
              <Link
                href={item.path}
                aria-current={item.path === activePath ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            </li>
          ))}
          {footer && <li>{footer}</li>}
        </ul>
      )}
    </div>
  );
}
