"use client";

/**
 * The "..." menu of a saved segment: Rename, Share with the team / Make private, Delete (T-743).
 *
 * Needed so the menu opens to the RIGHT of its button, outside the Saved Segments card, like the
 * "Filter by" flyout (FilterCascade): it is drawn in a portal on the page body with
 * `position: fixed` (the filter panel's scrolling box cannot clip it, and it floats over the
 * leads table without pushing anything), uses the same classes as that flyout (background, border,
 * corners, shadow, text size, hover) and the same zoom conversion (window pixels divided by `appZoom()`). Its left
 * edge is 8px outside the card's right edge. T-746: its top is the same distance above its own
 * button as the "Your segments" heading is above the first segment's button (so for the first
 * segment it lines up with that heading), then moved up just enough to stay 8px inside the
 * window. The menu is never shrunk and never scrolls: it is as wide and tall as its items need. It follows its button when the window or any scroller moves. With no room on
 * the right (a narrow screen) it opens above the button as before. Keyboard: Enter or Space opens
 * it and focuses the first item, Up, Down, Home and End move, Escape closes it and returns focus to
 * the button; a click on the button, outside it or on an item closes it. What each item does is
 * decided by the caller.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import styles from "@/components/search/search.module.css";
import { appZoom, designZoom } from "@/lib/app-zoom";

/** One entry of the menu; `ariaLabel` names it for screen readers (it includes the segment's name). */
export type SegmentMenuItem = Readonly<{
  key: string;
  label: string;
  ariaLabel: string;
  disabled: boolean;
  onSelect: () => void;
}>;

/** Where the menu wants to be, in page pixels (the page is zoomed, so these are not window pixels). */
type Anchor = Readonly<{ left: number; top: number }>;

/**
 * The gap between the card and the menu and the least distance to the window edge are real screen
 * pixels (8): they are added to measured window pixels before dividing by the page zoom, so they
 * stay 8px at every zoom. The least menu width is in design pixels, like `--u` in the stylesheet.
 */
const GAP_PX = 8;
const EDGE_PX = 8;
const MIN_WIDTH_100 = 180;

/** Renders the "..." button and, while open, its menu. */
export default function SegmentMenu({
  segmentName,
  items,
}: Readonly<{ segmentName: string; items: readonly SegmentMenuItem[] }>) {
  const [open, setOpen] = useState(false);
  // Where the menu wants to be, in page pixels, before it is measured and fitted.
  const [position, setPosition] = useState<Anchor | null>(null);
  // The top after fitting the measured height into the window (null until measured).
  const [fitTop, setFitTop] = useState<number | null>(null);
  // "right" = the flyout; "above" = no room on the right, so the menu sits above the button.
  const [side, setSide] = useState<"right" | "above">("right");
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const listId = useId();
  const sideways = side === "right";

  /** Measures the button and the card, and decides where the menu goes. */
  const measure = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const card = button.closest("section") ?? button;
    // Rectangles and the window are in unzoomed pixels; the fixed menu is placed in page pixels.
    const zoom = appZoom();
    const cardRect = card.getBoundingClientRect();
    // The menu's least width is in design pixels (like `--u`); the gaps are real screen pixels.
    const needed = MIN_WIDTH_100 / designZoom() + (2 * GAP_PX) / zoom;
    if ((window.innerWidth - cardRect.right) / zoom < needed) {
      setSide("above");
      setPosition(null);
      return;
    }
    setSide("right");
    // The menu starts as far above its button as the heading is above the first segment's button.
    const heading = card.querySelector("[data-segments-heading]");
    const firstButton = card.querySelector("[data-segment-menu-button]");
    const lift =
      heading && firstButton
        ? firstButton.getBoundingClientRect().top - heading.getBoundingClientRect().top
        : 0;
    // Rectangles are unzoomed window pixels; dividing by the zoom gives the page pixels of a
    // fixed element (the same conversion as the "Filter by" flyout).
    setPosition({
      left: (cardRect.right + GAP_PX) / zoom,
      top: (button.getBoundingClientRect().top - Math.max(lift, 0)) / zoom,
    });
  }, []);

  useLayoutEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (open) measure();
    else {
      setPosition(null);
      setFitTop(null);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [open, measure]);

  // Fits the menu's real height into the window: if its bottom would pass the window's bottom
  // edge (less 8px) it moves up, never shrinks or scrolls; it keeps 8px from the top too.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !sideways || !position || !list) return;
    const zoom = appZoom();
    const edge = EDGE_PX / zoom;
    const height = list.getBoundingClientRect().height / zoom;
    const lowest = window.innerHeight / zoom - height - edge;
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setFitTop(Math.max(edge, Math.min(position.top, lowest)));
  }, [open, sideways, position, items]);

  // The menu is fixed, so it follows its button when the window or any scroller moves.
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  // Opening puts the cursor on the first item, so Up and Down work at once.
  useEffect(() => {
    if (!open) {
      focused.current = false;
      return;
    }
    if (!focused.current && (sideways ? position : true)) {
      focused.current = true;
      listRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
    }
  }, [open, sideways, position]);

  // A click outside the button and the menu closes it (so only one menu is open at a time).
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (!open || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const entries = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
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

  const entries = items.map((item) => (
    <button
      key={item.key}
      type="button"
      role="menuitem"
      className={sideways ? styles.cascadeItem : undefined}
      disabled={item.disabled}
      aria-label={item.ariaLabel}
      onClick={() => {
        setOpen(false);
        item.onSelect();
      }}
    >
      {item.label}
    </button>
  ));

  return (
    <span className={styles.menu} ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.menuButton}
        data-segment-menu-button=""
        aria-label={`More actions for ${segmentName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        •••
      </button>
      {open && sideways && position &&
        createPortal(
          <div
            id={listId}
            ref={listRef}
            role="menu"
            aria-label={`Actions for ${segmentName}`}
            className={`${styles.cascadeFlyout} ${styles.segmentFlyout}`}
            style={{ left: position.left, top: fitTop ?? position.top }}
          >
            {entries}
          </div>,
          document.body,
        )}
      {open && !sideways && (
        <div id={listId} ref={listRef} role="menu" aria-label={`Actions for ${segmentName}`} className={styles.menuList}>
          {entries}
        </div>
      )}
    </span>
  );
}
