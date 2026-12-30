/**
 * The icons of the My Profile page, copied from the approved sample (task T-723).
 *
 * Needed so the page uses exactly the sample's icons. The SVG has no width or height of its own:
 * its size comes from the class (i18, i20, i24, i28 or i36 in profile.module.css). All icons are
 * decorative (aria-hidden); the text beside them carries the meaning. They use currentColor.
 */
import styles from "./profile.module.css";

type IconProps = Readonly<{ size: "i18" | "i20" | "i24" | "i28" | "i36"; tone?: "blue" | "red" | "purple" }>;

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** The classes of an icon: its size and, for the alert rows, its colour. */
function iconClass({ size, tone }: IconProps): string {
  return `${styles[size]} ${tone ? styles[tone] : ""}`.trim();
}

/** Filled shield with a tick (role badge, Account & Security tile, Campaign Approval Requests). */
export function ShieldIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z" />
    </svg>
  );
}

/** Filled person (Personal Details tile). */
export function PersonIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
    </svg>
  );
}

/** Filled gear (Preferences & Notifications tile). */
export function GearIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
    </svg>
  );
}

/** Filled warning triangle (Email Sending Failures). */
export function WarningIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" />
    </svg>
  );
}

/** Filled info circle (System Notifications). */
export function InfoIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
    </svg>
  );
}

/** Envelope (email). */
export function MailIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

/** Calendar (Member Since). */
export function CalendarIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M3 9h18M8 2v4M16 2v4" />
    </svg>
  );
}

/** Clock (Last Login). */
export function ClockIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/** Pencil (Edit Profile). */
export function PencilIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <path d="M4 20l1-5L16 4l4 4L9 19z" />
    </svg>
  );
}

/** Padlock (Change Password heading and Update Password button). */
export function LockIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** Two sheets (copy the user id). */
export function CopyIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h8" />
    </svg>
  );
}

/** Bell (Notification Preferences heading). */
export function BellIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4" />
    </svg>
  );
}

/** Down chevron on the dropdowns. */
export function ChevronIcon(props: IconProps) {
  return (
    <svg className={iconClass(props)} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** Eye: crossed out while the password is hidden, open (with a pupil) while it is shown. */
export function EyeIcon({ size, crossed }: Readonly<{ size: IconProps["size"]; crossed: boolean }>) {
  return (
    <svg className={iconClass({ size })} viewBox="0 0 24 24" {...STROKE} aria-hidden="true" focusable="false">
      {crossed ? (
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M4 4l16 16" />
      ) : (
        <>
          <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}
