/**
 * Name and initials shown for a signed-in user (task T-720).
 *
 * Needed so the sidebar, the header and My Profile all write a person's name and initials the
 * same way, and fall back to the email when no name has been saved (older and seeded users).
 * Pure functions only; they decide nothing about access.
 */

/** Up to two capital letters from the part of the email before the "@" ("ada.lovelace" gives "AL"). */
export function initialsFromEmail(email: string): string {
  const parts = email.split("@")[0].split(/[._\-\s]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/** The display name: the saved name, or the part of the email before the "@". */
export function displayName(name: string | null | undefined, email: string): string {
  const trimmed = name?.trim();
  return trimmed || email.split("@")[0] || email;
}

/**
 * Initials of the saved name (first letter of the first and last word, or the first two letters of
 * a single word); with no name, the initials of the email.
 */
export function initialsOf(name: string | null | undefined, email: string): string {
  const words = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (words.length === 0) return initialsFromEmail(email);
  const letters =
    words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}
