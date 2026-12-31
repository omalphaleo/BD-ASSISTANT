"use client";

/**
 * The cut-off tooltip of a table: the full text of a heading or cell, shown on hover or focus only
 * while that text is really cut off.
 *
 * Needed because tables clip long values with "..." and the old per-cell Tooltip was drawn inside
 * the table, so the table edges and the pinned columns hid it, and it opened with no delay. This
 * one listens once for the whole table (event delegation), measures the hovered or focused cell at
 * that moment (so it stays right after a resize, zoom or column change), and draws one bubble in a
 * portal at the page level, kept inside the window and never in the way of clicks. DataTable turns
 * it on with its `cutOffTooltips` prop; other tables are unchanged.
 */
import {
  createContext,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import styles from "@/components/ui/ui.module.css";
import { appZoom } from "@/lib/app-zoom";

/** True inside a table that uses the cut-off tooltip, so cell parts skip their own tooltip. */
export const CutOffTooltipContext = createContext(false);

/** The pause before a hover opens the tooltip. */
export const OPEN_DELAY_MS = 300;
const EDGE = 8; // minimum screen distance to the window edge
const GAP = 6; // screen distance between the cell and the bubble
/** A cell that holds only this shows no tooltip. */
const EMPTY_CELL_TEXT = "—";

/** True when the element's text is wider than the box it is drawn in and the overflow is hidden. */
function isClipped(element: Element): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.scrollWidth - element.clientWidth <= 1) return false;
  return getComputedStyle(element).overflowX !== "visible";
}

/**
 * The full text to show for a heading or cell, or null when nothing is cut off.
 *
 * A part marked `data-tip-force` (the Technology "+N" cell) always counts as cut, because names are
 * hidden behind "+N". Otherwise the cell and everything in it is measured: full width against
 * visible width. `data-full-text` on a part replaces the cell's own text. A cell with a part that
 * has its own browser `title` is left to that title, so two tooltips never appear together.
 */
export function cutOffText(cell: HTMLElement): string | null {
  if (cell.querySelector("[title]")) return null;
  const forced = cell.querySelector<HTMLElement>("[data-tip-force]");
  const cut = forced !== null || [cell, ...Array.from(cell.querySelectorAll("*"))].some(isClipped);
  if (!cut) return null;
  const source = forced ?? cell.querySelector<HTMLElement>("[data-full-text]");
  const text = (source?.dataset.fullText ?? cell.textContent ?? "").replace(/\s+/g, " ").trim();
  return text === "" || text === EMPTY_CELL_TEXT ? null : text;
}

type OpenTip = Readonly<{ text: string; x: number; top: number; bottom: number }>;

/**
 * Event handlers for the table's scroll box plus the bubble to render next to it.
 * Hover opens after OPEN_DELAY_MS; keyboard focus opens at once. Mouse leave, blur, Escape, any
 * scroll and a window resize close it.
 */
export function useCutOffTooltip(): {
  scopeProps: {
    onMouseOver: (event: MouseEvent<HTMLElement>) => void;
    onMouseLeave: () => void;
    onFocus: (event: FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
  };
  bubble: ReactNode;
} {
  const id = useId();
  const [tip, setTip] = useState<OpenTip | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const cellRef = useRef<HTMLElement | null>(null); // the cell a tip is pending or open for
  const bubbleRef = useRef<HTMLSpanElement>(null);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    cellRef.current?.removeAttribute("aria-describedby");
    cellRef.current = null;
    setTip(null);
  }, []);

  /** Starts the wait for `cell`; the cell is measured only when the wait is over. */
  const start = useCallback(
    (cell: HTMLElement, delay: number, pointerX: number | null) => {
      if (cellRef.current === cell) return;
      close();
      cellRef.current = cell;
      timer.current = window.setTimeout(() => {
        const text = cutOffText(cell);
        if (text === null) return;
        const rect = cell.getBoundingClientRect();
        cell.setAttribute("aria-describedby", id);
        setTip({ text, x: pointerX ?? rect.left, top: rect.top, bottom: rect.bottom });
      }, delay);
    },
    [close, id],
  );

  // Escape, any scroll (also inside the table) and a resize all close the tip.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.clearTimeout(timer.current);
    };
  }, [close]);

  // Places the bubble above the cell (below it when there is no room), inside the window. It is
  // done on the element itself, after it is measured, so the first paint is already in place.
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!tip || !bubble) return;
    const size = bubble.getBoundingClientRect();
    const zoom = appZoom();
    const left = Math.min(Math.max(tip.x, EDGE), Math.max(EDGE, window.innerWidth - size.width - EDGE));
    const above = tip.top - size.height - GAP;
    const top = above >= EDGE ? above : tip.bottom + GAP;
    // Fixed positions are in page pixels inside the zoomed page; measured ones are on the screen.
    bubble.style.left = `${left / zoom}px`;
    bubble.style.top = `${top / zoom}px`;
    bubble.style.visibility = "visible";
  }, [tip]);

  const cellOf = (event: { target: EventTarget; currentTarget: HTMLElement }): HTMLElement | null => {
    const cell = (event.target as Element).closest<HTMLElement>("th, td");
    return cell && event.currentTarget.contains(cell) ? cell : null;
  };

  return {
    scopeProps: {
      onMouseOver: (event) => {
        const cell = cellOf(event);
        if (cell) start(cell, OPEN_DELAY_MS, event.clientX);
        else close();
      },
      onMouseLeave: close,
      onFocus: (event) => {
        const cell = cellOf(event);
        if (cell) start(cell, 0, null);
      },
      onBlur: close,
    },
    bubble:
      tip &&
      createPortal(
        <span
          ref={bubbleRef}
          id={id}
          role="tooltip"
          className={`${styles.tooltip} ${styles.cutOffTip}`}
          style={{ visibility: "hidden" }}
        >
          {tip.text}
        </span>,
        document.body,
      ),
  };
}
