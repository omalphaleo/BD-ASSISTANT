/**
 * Rules and option lists of the My Profile screen (task T-720).
 *
 * Needed so the form can tell a person what is wrong before it sends anything (name required,
 * phone shape, 100-character limits, password rules). The server checks the same rules again and
 * is the authority; nothing here grants or refuses access. No password is ever stored or logged.
 */
import type { DateFormatName } from "@/lib/datetime";

export const TEXT_MAX_LENGTH = 100;
export const NAME_MAX_LENGTH = 255;
export const PASSWORD_MIN_LENGTH = 12;
const PHONE_MIN_DIGITS = 7;
const PHONE_MAX_DIGITS = 15;
const PHONE_ALLOWED = /^\+?[0-9][0-9 -]*$/;

export const NOT_ADDED = "Not added";
export const NOT_RECORDED = "Not recorded yet";

/** The editable personal fields as text boxes hold them. */
export type ProfileDraft = { name: string; phone: string; job_title: string; department: string };
export type ProfileErrors = Partial<Record<keyof ProfileDraft, string>>;

/** Messages for each rule, in plain language. */
export const MESSAGES = {
  nameRequired: "Enter your name.",
  nameTooLong: `Name can have at most ${NAME_MAX_LENGTH} characters.`,
  phone: "Enter 7 to 15 digits. You can use +, spaces and hyphens.",
  tooLong: `Use at most ${TEXT_MAX_LENGTH} characters.`,
  currentRequired: "Enter your current password.",
  newTooShort: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  newSameAsCurrent: "The new password must be different from the current password.",
  confirmMismatch: "The passwords do not match.",
  wrongCurrent: "Your current password is incorrect.",
  weak: `That password is too weak. Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  tooManyAttempts: "Too many wrong attempts. Try again in a few minutes.",
  unreachable: "Cannot reach the server. Please try again later.",
  generic: "That could not be saved. Please try again.",
} as const;

/** True for text that is the grey "Not added" hint typed or pasted into a field: it is never a value. */
function isPlaceholder(value: string): boolean {
  return value.trim().toLowerCase() === NOT_ADDED.toLowerCase();
}

/** Checks the personal fields; returns a message per field that breaks a rule. */
export function validateProfile(draft: ProfileDraft): ProfileErrors {
  const errors: ProfileErrors = {};
  const name = draft.name.trim();
  if (!name || isPlaceholder(name)) errors.name = MESSAGES.nameRequired;
  else if (name.length > NAME_MAX_LENGTH) errors.name = MESSAGES.nameTooLong;
  const phone = isPlaceholder(draft.phone) ? "" : draft.phone.trim();
  if (phone) {
    const digits = (phone.match(/\d/g) ?? []).length;
    if (!PHONE_ALLOWED.test(phone) || digits < PHONE_MIN_DIGITS || digits > PHONE_MAX_DIGITS) {
      errors.phone = MESSAGES.phone;
    }
  }
  if (draft.job_title.trim().length > TEXT_MAX_LENGTH) errors.job_title = MESSAGES.tooLong;
  if (draft.department.trim().length > TEXT_MAX_LENGTH) errors.department = MESSAGES.tooLong;
  return errors;
}

/** The body for the save call: trimmed text, an empty optional value as null (it clears the field). */
export function profileBody(draft: ProfileDraft) {
  const optional = (value: string) => (isPlaceholder(value) ? null : value.trim() || null);
  return {
    name: draft.name.trim(),
    phone: optional(draft.phone),
    job_title: optional(draft.job_title),
    department: optional(draft.department),
  };
}

/** Turns a server 422 (`detail: [{loc, msg}]`) into messages under the fields it names. */
export function serverProfileErrors(detail: unknown): ProfileErrors {
  const errors: ProfileErrors = {};
  if (!Array.isArray(detail)) return errors;
  for (const item of detail as { loc?: unknown[] }[]) {
    const field = item.loc?.[item.loc.length - 1];
    if (field === "name") errors.name = MESSAGES.nameRequired;
    else if (field === "phone") errors.phone = MESSAGES.phone;
    else if (field === "job_title") errors.job_title = MESSAGES.tooLong;
    else if (field === "department") errors.department = MESSAGES.tooLong;
  }
  return errors;
}

export type PasswordForm = { current: string; next: string; confirm: string };
export type PasswordErrors = Partial<Record<keyof PasswordForm, string>>;

/** Checks the password form before sending; the server repeats the real checks. */
export function validatePasswordForm(form: PasswordForm): PasswordErrors {
  const errors: PasswordErrors = {};
  if (!form.current) errors.current = MESSAGES.currentRequired;
  if (form.next.length < PASSWORD_MIN_LENGTH) errors.next = MESSAGES.newTooShort;
  else if (form.next === form.current) errors.next = MESSAGES.newSameAsCurrent;
  if (form.confirm !== form.next) errors.confirm = MESSAGES.confirmMismatch;
  return errors;
}

/** Maps a failed change-password answer to the field it belongs to and its message. */
export function passwordFailure(status: number | undefined): { field: keyof PasswordForm | "form"; message: string } {
  if (status === undefined) return { field: "form", message: MESSAGES.unreachable };
  if (status === 429) return { field: "form", message: MESSAGES.tooManyAttempts };
  if (status === 422) return { field: "next", message: MESSAGES.weak };
  return { field: "form", message: MESSAGES.generic };
}

/** Time zones in the dropdown (IANA name, label); Asia/Kolkata is the default. */
export const TIME_ZONES: readonly { value: string; label: string }[] = [
  { value: "Asia/Kolkata", label: "India (Asia/Kolkata)" },
  { value: "UTC", label: "UTC" },
  { value: "Asia/Dubai", label: "Dubai (Asia/Dubai)" },
  { value: "Asia/Singapore", label: "Singapore (Asia/Singapore)" },
  { value: "Asia/Hong_Kong", label: "Hong Kong (Asia/Hong_Kong)" },
  { value: "Asia/Tokyo", label: "Tokyo (Asia/Tokyo)" },
  { value: "Australia/Sydney", label: "Sydney (Australia/Sydney)" },
  { value: "Pacific/Auckland", label: "Auckland (Pacific/Auckland)" },
  { value: "Europe/London", label: "London (Europe/London)" },
  { value: "Europe/Paris", label: "Paris (Europe/Paris)" },
  { value: "Europe/Berlin", label: "Berlin (Europe/Berlin)" },
  { value: "Africa/Johannesburg", label: "Johannesburg (Africa/Johannesburg)" },
  { value: "America/Sao_Paulo", label: "São Paulo (America/Sao_Paulo)" },
  { value: "America/New_York", label: "New York (America/New_York)" },
  { value: "America/Chicago", label: "Chicago (America/Chicago)" },
  { value: "America/Denver", label: "Denver (America/Denver)" },
  { value: "America/Los_Angeles", label: "Los Angeles (America/Los_Angeles)" },
];

/** The dropdown list plus the saved zone when it is not one of the common ones. */
export function timeZoneOptions(saved: string): readonly { value: string; label: string }[] {
  return TIME_ZONES.some((zone) => zone.value === saved)
    ? TIME_ZONES
    : [...TIME_ZONES, { value: saved, label: saved }];
}

export const DATE_FORMAT_OPTIONS: readonly { value: DateFormatName; label: string }[] = [
  { value: "d_mon_yyyy", label: "28 Dec 2026 (default)" },
  { value: "dd_mm_yyyy", label: "DD/MM/YYYY" },
  { value: "mm_dd_yyyy", label: "MM/DD/YYYY" },
  { value: "yyyy_mm_dd", label: "YYYY-MM-DD" },
];

/** The id as shown: its first 8 characters when it is longer, with the full id kept for copying. */
export function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}

/** "Administrator" or "Rep". */
export function roleLabel(role: string): string {
  return role === "admin" ? "Administrator" : role === "rep" ? "Rep" : role;
}

/** The status words of an account; `active` picks the green pill, otherwise the grey one. */
export function accountStatus(status: string, isActive: boolean): { label: string; active: boolean } {
  if (!isActive || status === "inactive") return { label: "Inactive", active: false };
  if (status === "pending") return { label: "Pending first sign-in", active: false };
  if (status === "expired") return { label: "Invite expired", active: false };
  return { label: "Active", active: true };
}
