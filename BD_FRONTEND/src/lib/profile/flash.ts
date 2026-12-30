/**
 * A one-line message that survives the page re-draw after a date-preference change (T-720).
 *
 * Needed because saving a new time zone or date format re-creates the page content once (so every
 * date on screen is drawn in the new style, see `lib/auth-context.tsx`), which would wipe a
 * "Preferences saved" message held in the screen's own state. The screen stores the message here
 * just before the re-draw and shows it when it mounts again. Holds no other logic.
 */

let pending: string | null = null;

/** Remembers a message for the next mount of the profile screen. */
export function setProfileFlash(message: string): void {
  pending = message;
}

/** Returns the remembered message once, then forgets it. */
export function takeProfileFlash(): string | null {
  const message = pending;
  pending = null;
  return message;
}
