/**
 * The small line icons of the Dashboard page (cards, reply categories, Refresh and Back).
 *
 * Needed because the shared NavIcons only cover navigation pages; the Dashboard cards each carry a
 * soft-tinted icon. They are decorative (aria-hidden) and take their colour from `currentColor`,
 * so the tint comes from the page's tokens. Every KPI key the
dashboard figures can return needs an entry here (a missing one draws an empty circle).
 */
import type { ReactNode } from "react";

import type { ReplyCategory } from "@/lib/dashboard/api";

/** The icon keys: one per card and reply category, plus buttons and links. */
export type DashboardIconKey =
  | "total_campaigns"
  | "total_leads"
  | "emails_sent"
  | "replies_received"
  | "follow_ups_due"
  | "opened"
  | "refresh"
  | "back"
  | "external"
  | ReplyCategory;

const PATHS: Record<DashboardIconKey, ReactNode> = {
  total_campaigns: <path d="M4 10v4h3l8 5V5L7 10H4Zm14-1a4 4 0 0 1 0 6" />,
  total_leads: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20a6 6 0 0 1 12 0M16 5a3.5 3.5 0 0 1 0 7M18 15a6 6 0 0 1 3 5" />
    </>
  ),
  emails_sent: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3.5 7 8.5 6 8.5-6" />
    </>
  ),
  replies_received: <path d="m5 12.5 4.5 4.5L19 7" />,
  follow_ups_due: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  // T-769: an eye, for emails opened.
  opened: (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  back: <path d="M20 12H4m8-8-8 8 8 8" />,
  external: <path d="M14 4h6v6m0-6-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  interested: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" />,
  not_now: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2" />,
  not_interested: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9 9l6 6m0-6-6 6" />,
  out_of_office: <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v12A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-12A1.5 1.5 0 0 1 5 5Zm-1.5 5h17M8 3v4m8-4v4" />,
  wrong_person: <path d="M9 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM3 20a6 6 0 0 1 12 0m1-12 5 5m0-5-5 5" />,
  unsubscribe: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM5.6 5.6l12.8 12.8" />,
  unclear: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7m0 3v.1" />,
  unclassified: <path d="M4 4h8l8 8-8 8-8-8Zm4 4v.1" />,
  other: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12h.1m3.9 0h.1m3.9 0h.1" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.3-4.5L4 8.5M4 4v4.5h4.5" />
      <path d="M4 13a8 8 0 0 0 14.3 4.5L20 15.5M20 20v-4.5h-4.5" />
    </>
  ),
};

/** Renders the icon for `name` at `size` pixels. */
export default function DashboardIcon({ name, size = 22 }: Readonly<{ name: DashboardIconKey; size?: number }>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
