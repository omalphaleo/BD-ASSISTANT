/**
 * Remembers the scroll position of the Dashboard while a reply is open, and gives it back (T-751).
 *
 * Needed so the browser's Back button (or the reply page's own back link) returns to the campaign
 * details exactly where the person was: the details scroll themselves into view when they open,
 * which would otherwise throw the position away. The position is kept in sessionStorage for one
 * address only and is used once. Display only.
 */

const KEY = "dashboard-return-scroll";

/** The nearest ancestor that scrolls (the page itself when none does). */
function scroller(from: HTMLElement | null): HTMLElement {
  for (let node = from?.parentElement ?? null; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** Saves where the page is scrolled, for the current address; call when a reply link is used. */
export function rememberDashboardScroll(from: HTMLElement | null): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ href: window.location.href, top: scroller(from).scrollTop }));
  } catch {
    // Storage may be unavailable (private mode); going back then simply starts at the top.
  }
}

/** The saved position when it belongs to the current address, else null. */
function pending(): number | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { href: string; top: number } | null;
    return saved && saved.href === window.location.href ? saved.top : null;
  } catch {
    return null;
  }
}

/** True while a saved position for this address is waiting to be restored. */
export function hasReturnScroll(): boolean {
  return pending() !== null;
}

/**
 * Scrolls back to the saved position; with `done` the saved position is used up. Call it once the
 * content is in (the page is too short to scroll before that), and with `done` after the last part.
 */
export function restoreDashboardScroll(from: HTMLElement | null, done: boolean): void {
  const top = pending();
  if (top === null) return;
  scroller(from).scrollTop = top;
  if (done) {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // Nothing to clean up.
    }
  }
}
