"use client";

/**
 * The width of an element in `--u` pixels, kept up to date (T-711).
 *
 * Needed because CSS container queries cannot read `--u`, and an SVG needs a number to draw to:
 * the dashboard's top row and its activity chart both refit from this when the window or the
 * sidebar changes size.
 */
import { useLayoutEffect, useState } from "react";

import { designZoom } from "@/lib/app-zoom";

/** 0 until `element` is laid out. */
export function useUnitWidth(element: HTMLElement | null): number {
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    if (!element) return;
    // Layout pixels times the design zoom gives `--u` pixels.
    const measure = () => setWidth(element.clientWidth * designZoom());
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return width;
}
