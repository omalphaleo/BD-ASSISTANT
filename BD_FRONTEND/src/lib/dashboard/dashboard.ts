/**
 * Display helpers for the dashboard and the notification bell (tasks M5-A10, T-691).
 *
 * Needed so the tile wording, the reply category names, the links of the tiles, the bell's badge
 * text and the failure messages live in one tested place instead of inside the components.
 * Presentation only: the server decides which figures a role sees and counts them (D-102); the
 * browser never counts or filters anything itself.
 */
import type {
  CampaignGroup,
  DashboardLeadStatus,
  DashboardResponse,
  DashboardStepStatus,
  ReplyCategory,
} from "@/lib/dashboard/api";
import { formatDateIST, formatDateTimeIST, todayIstIso } from "@/lib/datetime";
import { NAV_ITEMS } from "@/lib/nav-items";

/** Readable names of the reply categories (D-030, D-094). */
export const REPLY_LABELS: Record<ReplyCategory, string> = {
  interested: "Interested",
  not_now: "Not now",
  not_interested: "Not interested",
  out_of_office: "Out of office",
  wrong_person: "Wrong person",
  unsubscribe: "Unsubscribe",
  unclear: "Unclear",
  unclassified: "Unclassified",
  other: "Other",
};

/** One main card: its label, the number, a small line under it and where it leads. */
export type Tile = Readonly<{
  key: "total_campaigns" | "total_leads" | "emails_sent" | "replies_received";
  label: string;
  value: number;
  hint: string;
  /** In-app path with more detail, or undefined when there is nowhere useful to go. */
  href?: string;
  /** With dates chosen: what happened in them ("3 new campaigns created ..."); null for all time. */
  inDates: string | null;
}>;

/** One "To do now" chip: a count, what is counted and the page where it is done. */
export type TodoChip = Readonly<{
  key: string;
  count: number;
  label: string;
  tone: "info" | "warn" | "danger";
  href: string;
}>;

/** The label of a reply category, or the raw value if this build does not know it. */
export function replyLabel(category: string): string {
  return REPLY_LABELS[category as ReplyCategory] ?? category;
}

/** "includes 1 test send" / "includes 3 test sends". */
export function testSendNote(count: number): string {
  return `includes ${count.toLocaleString("en-US")} test ${count === 1 ? "send" : "sends"}`;
}

/** The chosen From / To days ("2026-12-01"); neither set means all time. */
export type DashboardDates = Readonly<{ from?: string; to?: string }>;

/** The chosen days as query parameters of the dashboard endpoints. */
export function dateQuery(dates: DashboardDates): { date_from?: string; date_to?: string } {
  return { date_from: dates.from, date_to: dates.to };
}

/** "28 Dec 2026" from "2026-12-28". */
function fullDay(day: string): string {
  return `${dayLabel(day)} ${day.slice(0, 4)}`;
}

/** "1 Dec – 31 Dec 2026", "From 1 Dec 2026" or "Until 31 Dec 2026"; null for all time. */
export function rangeText(from?: string | null, to?: string | null): string | null {
  if (from && to) {
    const start = from.slice(0, 4) === to.slice(0, 4) ? dayLabel(from) : fullDay(from);
    return `${start} – ${fullDay(to)}`;
  }
  if (from) return `From ${fullDay(from)}`;
  return to ? `Until ${fullDay(to)}` : null;
}

/**
 * The chosen days in words, the one wording used everywhere on the Dashboard (T-731):
 * "from 1 Dec 2026 to 29 Dec 2026", "on 29 Dec 2026", "from 1 Dec 2026 until today",
 * "up to 29 Dec 2026"; null for all time. `today` is a parameter so tests can fix the clock.
 */
export function datesPhrase(from?: string | null, to?: string | null, today: string = todayIstIso()): string | null {
  if (from && to) return from === to ? `on ${fullDay(from)}` : `from ${fullDay(from)} to ${fullDay(to)}`;
  if (from) return from === today ? `on ${fullDay(from)}` : `from ${fullDay(from)} until today`;
  return to ? `up to ${fullDay(to)}` : null;
}

/** What the "in these dates" sentence of a card counts. */
export type NewKind = "campaigns" | "leads" | "emails" | "replies";

const NEW_WORDS: Record<NewKind, { one: string; many: string; verb: string; none: string }> = {
  campaigns: { one: "new campaign", many: "new campaigns", verb: "created", none: "No new campaigns created" },
  leads: { one: "new lead", many: "new leads", verb: "added", none: "No new leads added" },
  emails: { one: "email", many: "emails", verb: "sent", none: "No emails sent" },
  replies: { one: "reply", many: "replies", verb: "received", none: "No replies received" },
};

/** "3 new campaigns created from 1 Dec 2026 to 29 Dec 2026" or "No new campaigns created on 29 Dec 2026". */
export function newInDates(kind: NewKind, count: number, phrase: string): string {
  const words = NEW_WORDS[kind];
  if (count <= 0) return `${words.none} ${phrase}`;
  return `${count.toLocaleString("en-US")} ${count === 1 ? words.one : words.many} ${words.verb} ${phrase}`;
}

/** The centred sentence of a card with nothing to draw in the chosen days. */
export type EmptyKind = "activity" | "funnel" | "funnelCampaign" | "industry" | "sizes" | "campaigns" | "replies";

const EMPTY_WORDS: Record<EmptyKind, string> = {
  activity: "No emails sent, failed or replied to",
  funnel: "No new leads added",
  funnelCampaign: "No new leads added to this campaign",
  industry: "No emails sent",
  sizes: "No leads emailed",
  campaigns: "No new campaigns created",
  replies: "No replies received",
};

/** "No emails sent from 1 Dec 2026 to 29 Dec 2026" and the like. */
export function emptyInDates(kind: EmptyKind, phrase: string): string {
  return `${EMPTY_WORDS[kind]} ${phrase}`;
}

/**
 * The four main cards. The number and the small line are always overall (all time); with dates
 * chosen, `inDates` adds what happened in them.
 */
export function buildTiles(data: DashboardResponse, today?: string): Tile[] {
  const phrase = datesPhrase(data.date_from, data.date_to, today);
  const coolingOff = data.cooling_off_leads
    ? `${data.cooling_off_leads.toLocaleString("en-US")} cooling off: can't join a new campaign yet`
    : "All time";
  const tests = data.total_test_emails_sent;
  return [
    {
      key: "total_campaigns",
      label: "Total Campaigns",
      value: data.total_campaigns,
      hint: `${data.running_campaigns.toLocaleString("en-US")} running`,
      href: "/campaigns",
      inDates: phrase && newInDates("campaigns", data.new_campaigns, phrase),
    },
    {
      key: "total_leads",
      label: "Total Leads",
      value: data.total_leads,
      hint: coolingOff,
      inDates: phrase && newInDates("leads", data.new_leads, phrase),
    },
    {
      key: "emails_sent",
      label: "Total Emails Sent",
      value: data.total_emails_sent,
      hint: tests ? `All time · ${testSendNote(tests)}` : "All time",
      href: "/outbox?status=sent",
      inDates: phrase && newInDates("emails", data.emails_sent, phrase),
    },
    {
      key: "replies_received",
      label: "Total Replies",
      value: data.total_replies_received,
      hint: "All time",
      href: "/replies",
      inDates: phrase && newInDates("replies", data.replies_received, phrase),
    },
  ];
}

/** The work waiting right now; a count of zero makes no chip. */
export function buildTodoChips(data: DashboardResponse): TodoChip[] {
  const chips: TodoChip[] = [
    { key: "review", count: data.leads_awaiting_review, label: "leads to review", tone: "info", href: "/review" },
    // The reply list has no overdue-only filter, so "overdue" opens the open replies.
    { key: "handle", count: data.replies_awaiting_handling, label: "replies to handle", tone: "info", href: "/replies?status=open" },
    { key: "unclear", count: data.unclear_replies, label: "unclear replies", tone: "warn", href: "/replies?needs_label=1" },
    { key: "overdue", count: data.missed_reply_follow_ups, label: "replies overdue", tone: "danger", href: "/replies?status=open" },
    { key: "failed", count: data.failed_sends, label: "failed emails", tone: "danger", href: "/outbox?status=failed" },
    { key: "follow_ups", count: data.follow_ups_due, label: "follow-ups due", tone: "info", href: "/outbox" },
  ];
  return chips.filter((chip) => chip.count > 0);
}

/** Every category in its fixed order (the order of `REPLY_LABELS`) with its count, zero included. */
export function replyRows(data: DashboardResponse): { category: ReplyCategory; count: number }[] {
  const counts = new Map(data.replies.map((item) => [item.category, item.count]));
  return (Object.keys(REPLY_LABELS) as ReplyCategory[]).map((category) => ({
    category,
    count: counts.get(category) ?? 0,
  }));
}

/** "1 reply", "3 replies". */
export function replyCount(count: number): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "reply" : "replies"}`;
}

/** Donut slice names, keyed by the server's group. */
export const GROUP_LABELS: Record<CampaignGroup, string> = {
  running: "Running",
  completed: "Completed",
  paused: "Paused",
  not_started: "Not started",
  draft: "Draft",
  cancelled: "Cancelled",
};

/** Lead status names, in the order of the chart bars. */
export const LEAD_STATUS_LABELS: Record<DashboardLeadStatus, string> = {
  replied: "Replied",
  not_replied: "Not replied",
  failed: "Failed",
  not_sent: "Not sent yet",
};

/**
 * What the lead list's "Email status" filter offers: the four statuses plus "Opened" (T-769), the
 * leads with at least one opened email, replied or not. "Opened" is a filter only, never a status.
 */
export type LeadFilter = DashboardLeadStatus | "opened";

/** The filter's names, in the order of its menu (Opened sits after the two sent statuses). */
export const LEAD_FILTER_LABELS: Record<LeadFilter, string> = {
  replied: "Replied",
  not_replied: "Not replied",
  opened: "Opened",
  failed: "Failed",
  not_sent: "Not sent yet",
};

/** The status of one email step. */
export const STEP_STATUS_LABELS: Record<DashboardStepStatus, string> = {
  sent: "Sent",
  planned: "Planned",
  waiting: "Waiting",
  failed: "Failed",
  not_sent: "Not sent",
  bounced: "Bounced",
};

/** The name of an email of the sequence: the first is the initial email, the rest follow-ups. */
export function stepLabel(step: string): string {
  if (step === "first_email") return "Initial email";
  return `Follow-up ${step.replace("follow_up_", "")}`;
}

/** The campaign chart's bars, in the order they are drawn, with the word written beside each. */
export const CHART_SERIES = [
  { key: "sent", word: "sent", legend: "Sent" },
  { key: "failed", word: "failed", legend: "Failed" },
  { key: "not_sent", word: "not sent", legend: "Not sent" },
] as const;

/** A share as a whole percentage; "<1%" above 0, "–" when there is nothing to share. */
export function percentOf(part: number, whole: number): string {
  if (whole === 0) return "–";
  const share = Math.round((part / whole) * 100);
  return part > 0 && share === 0 ? "<1%" : `${share}%`;
}

/** One stage of the funnel; `share` is the bar's width in percent of all leads. */
export type FunnelRow = Readonly<{
  label: string;
  count: number;
  share: number;
  ofTotal: string;
  fromPrevious: string;
  details: string;
}>;

/** The five funnel stages in order, with their percentages and tooltip text. */
export function funnelRows(
  funnel: Readonly<{ total: number; eligible: number; emailed: number; replied: number; interested: number }>,
): FunnelRow[] {
  const stages = [
    ["Total leads", funnel.total],
    ["Eligible leads", funnel.eligible],
    ["Emails sent", funnel.emailed],
    ["Replies received", funnel.replied],
    ["Interested leads", funnel.interested],
  ] as const;
  return stages.map(([label, count], index) => {
    const previous = index === 0 ? null : stages[index - 1];
    const ofTotal = percentOf(count, funnel.total);
    const fromPrevious = previous ? percentOf(count, previous[1]) : "–";
    const lines = [
      label,
      leadCount(count),
      `Of total: ${ofTotal}`,
      `From prior stage: ${fromPrevious}`,
    ];
    if (previous) lines.push(`${(previous[1] - count).toLocaleString("en-US")} dropped out since ${previous[0]}`);
    const share = funnel.total ? (count / funnel.total) * 100 : 0;
    return { label, count, share, ofTotal, fromPrevious, details: lines.join("\n") };
  });
}

/** The names of the company-size groups, by the server's key. */
export const SIZE_NAMES = { smb: "SMB", mid_market: "Mid-market", enterprise: "Enterprise" } as const;

/** "1–200 employees", or "1,001+ employees" without a maximum; empty when no range is saved. */
export function sizeRange(min: number | null, max: number | null): string {
  if (min === null) return "";
  const from = min.toLocaleString("en-US");
  return max === null ? `${from}+ employees` : `${from}–${max.toLocaleString("en-US")} employees`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "28 Dec" from "2026-12-28", without turning the day into a time in the browser's zone. */
export function dayLabel(day: string): string {
  const [, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[month - 1]}`;
}

const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

type Period = "day" | "week" | "month" | "year";

/** The last day of a 7-day week. UTC on both sides, so it never shifts with the browser's zone. */
function weekEnd(start: string): string {
  const [year, month, date] = start.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + 6)).toISOString().slice(0, 10);
}

/**
 * The label under a point of the activity chart, one string per line.
 *
 * `compact` is for points too close for one line: two lines, and for months the year only on the
 * first point and each January. `end` is the last day of a week cut short by the chosen dates.
 */
export function axisLabel(period: Period, start: string, index: number, compact: boolean, end?: string): string[] {
  const [year, month, date] = start.split("-").map(Number);
  const name = MONTHS[month - 1];
  if (period === "year") return [`${year}`];
  if (period === "month") {
    if (!compact) return [`${name} ${year}`];
    return index === 0 || month === 1 ? [name, `${year}`] : [name];
  }
  const last = end ?? weekEnd(start);
  if (period === "day" || last === start) return compact ? [`${date}`, name] : [dayLabel(start)];
  const [, endMonth, endDate] = last.split("-").map(Number);
  if (endMonth === month) return compact ? [`${date}–${endDate}`, name] : [`${date}–${endDate} ${name}`];
  const lines = [`${dayLabel(start)}–`, dayLabel(last)];
  return compact ? lines : [lines.join("")];
}

/** "22 Dec to 28 Dec 2026"; the first day carries its year only when the two differ. */
export function spanHeading(first: string, last: string): string {
  if (first === last) return fullDay(first);
  return `${first.slice(0, 4) === last.slice(0, 4) ? dayLabel(first) : fullDay(first)} to ${fullDay(last)}`;
}

/** The tooltip heading of a point; the unfinished month or year says "(so far)". */
export function periodHeading(period: Period, start: string, current: boolean): string {
  const [year, month] = start.split("-").map(Number);
  if (period === "day") return `${dayLabel(start)} ${year}`;
  if (period === "week") return spanHeading(start, weekEnd(start));
  const soFar = current ? " (so far)" : "";
  return period === "month" ? `${FULL_MONTHS[month - 1]} ${year}${soFar}` : `${year}${soFar}`;
}

/**
 * The counts of one point of the email activity chart, one string per line, after the heading
 * (T-737): leads approached, then sent with its split into first emails and follow-ups (only
 * "Sent: 0" when nothing was sent), failed, opened and replies. Every line is here whichever lines the
 * legend has hidden.
 */
export function activityTipLines(
  point: Readonly<{
    leads_approached: number;
    sent: number;
    follow_ups: number;
    failed: number;
    opened?: number;
    replies: number;
  }>,
): string[] {
  const n = (count: number) => count.toLocaleString("en-US");
  const firstEmails = point.sent - point.follow_ups;
  const split =
    point.sent > 0
      ? ` (${n(firstEmails)} first ${firstEmails === 1 ? "email" : "emails"}, ${n(point.follow_ups)} ${point.follow_ups === 1 ? "follow-up" : "follow-ups"})`
      : "";
  return [
    `Leads approached: ${n(point.leads_approached)}`,
    `Sent: ${n(point.sent)}${split}`,
    `Failed: ${n(point.failed)}`,
    // T-769: emails first opened in this period; it may be higher than Sent.
    `Opened: ${n(point.opened ?? 0)}`,
    `Replies: ${n(point.replies)}`,
  ];
}

/** The smallest whole step of 1, 2 or 5 (times a power of ten) whose `lines` steps reach `max`. */
export function axisStep(max: number, lines: number): number {
  const least = Math.max(1, Math.ceil(max / lines));
  const power = 10 ** Math.floor(Math.log10(least));
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= least) ?? least;
}

/** How many industries get their own bar; the rest are added together as "Other". */
const TOP_INDUSTRIES = 6;

/** One bar of the industry card; `details` is its tooltip and accessible name. */
export type IndustryRow = Readonly<{ key: string; name: string; count: number; details: string }>;

/**
 * The industry bars: the top six, then "Other" and "Not set", each left out when it would be 0.
 * `counts` arrive most first; a null industry means the lead has none. `total` is every email.
 */
export function industryRows(
  counts: ReadonlyArray<{ industry: string | null; count: number }>,
): Readonly<{ rows: IndustryRow[]; total: number }> {
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  const emails = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "email" : "emails"}`;
  const row = (key: string, name: string, count: number, inside: string[] = []): IndustryRow => {
    const share = Math.round((count / total) * 100);
    const line = `${name}: ${emails(count)}, ${share || "<1"}% of the total`;
    return { key, name, count, details: [line, ...inside].join("\n") };
  };
  const named = counts.flatMap(({ industry, count }) => (industry === null ? [] : [{ industry, count }]));
  const rows = named.slice(0, TOP_INDUSTRIES).map(({ industry, count }) => row(`industry:${industry}`, industry, count));
  const rest = named.slice(TOP_INDUSTRIES);
  const other = rest.reduce((sum, item) => sum + item.count, 0);
  if (other > 0) {
    rows.push(row("other", "Other", other, rest.map((item) => `${item.industry}: ${emails(item.count)}`)));
  }
  const notSet = counts.find((item) => item.industry === null)?.count ?? 0;
  if (notSet > 0) rows.push(row("not-set", "Not set", notSet));
  return { rows, total };
}

/** The states of the campaign details, named in the legend ("opened" is a sent email that was opened, T-769). */
export const EMAIL_STATE_LABELS = {
  sent: "Sent",
  opened: "Opened",
  failed: "Failed",
  waiting: "Waiting",
  stopped: "Stopped",
  replied: "Replied",
} as const;

/** The name of an email of the sequence for the campaign details: "First email", "Follow-up 2", "Reply". */
export function progressStepName(step: string): string {
  if (step === "first_email") return "First email";
  if (step === "reply") return "Reply";
  const match = /^follow_up_(\d+)$/.exec(step);
  return match ? `Follow-up ${match[1]}` : step;
}

/** A reason in the middle of a sentence: its first letter in lower case. */
function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * What a circle says on hover and to a screen reader, for example "First email: sent 28 Dec 2026,
 * 11:40 AM IST", "Follow-up 1: scheduled for 31 Dec 2026" or "Follow-up 2: stopped, lead replied".
 * Dates follow the user's time zone and date format (the shared date helper).
 */
export function progressText(
  step: Readonly<{
    step: string;
    state: string;
    at?: string | null;
    reason?: string | null;
    opened_at?: string | null;
  }>,
): string {
  const name = progressStepName(step.step);
  const reason = step.reason ? lowerFirst(step.reason) : null;
  switch (step.state) {
    case "sent": {
      const sent = `${name}: sent ${step.at ? formatDateTimeIST(step.at) : ""}`.trim();
      // T-769: "First email: sent 31 Dec 2026, 10:44 AM IST, opened 31 Dec 2026, 11:02 AM IST".
      return step.opened_at ? `${sent}, opened ${formatDateTimeIST(step.opened_at)}` : sent;
    }
    case "replied":
      return step.at ? `${name}: received ${formatDateTimeIST(step.at)}` : `${name}: received`;
    case "failed":
      return reason ? `${name}: failed, ${reason}` : `${name}: failed`;
    case "stopped":
      return reason ? `${name}: stopped, ${reason}` : `${name}: stopped`;
    default: {
      const when = step.at ? `scheduled for ${formatDateIST(step.at)}` : "waiting";
      return reason ? `${name}: ${when} (${reason})` : `${name}: ${when}`;
    }
  }
}

/** "1 of 2 opened": the opened share of the emails SENT in one step (T-769). */
export function openedText(opened: number, sent: number): string {
  return `${opened.toLocaleString("en-US")} of ${sent.toLocaleString("en-US")} opened`;
}

/** The "other counts" line under an email bar: "3 failed, 1 waiting, 2 stopped" (only counts above 0). */
export function otherCounts(row: Readonly<{ failed: number; waiting: number; stopped: number }>): string {
  return (
    [
      row.failed > 0 && `${row.failed.toLocaleString("en-US")} failed`,
      row.waiting > 0 && `${row.waiting.toLocaleString("en-US")} waiting`,
      row.stopped > 0 && `${row.stopped.toLocaleString("en-US")} stopped`,
    ]
      .filter(Boolean)
      .join(", ")
  );
}

/** "1 lead", "100 leads". */
export function leadCount(count: number): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "lead" : "leads"}`;
}

/**
 * The Dashboard address for a view. An opened campaign (with its lead) and the reply category
 * beside the chart (with its lead) are independent of each other.
 */
export type DashboardLocation = Readonly<{
  from?: string;
  to?: string;
  page?: number;
  campaign?: string;
  lead?: string;
  reply?: ReplyCategory;
  replyCampaign?: string;
  replyLead?: string;
  // T-751: the open campaign's Leads List (status filter, search text, page) lives in the address
  // too, so coming Back from a reply restores it. Written only while a campaign is open.
  leadStatus?: LeadFilter;
  leadSearch?: string;
  leadPage?: number;
}>;

/** Writes a location as a path, leaving out what is at its default. */
export function dashboardHref(location: DashboardLocation): string {
  const { from, to, page, campaign, lead, reply, replyCampaign, replyLead } = location;
  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  if (page && page > 1) query.set("page", String(page));
  if (campaign) query.set("campaign", campaign);
  if (campaign && lead) query.set("lead", lead);
  if (campaign && location.leadStatus) query.set("leadStatus", location.leadStatus);
  if (campaign && location.leadSearch) query.set("leadSearch", location.leadSearch);
  if (campaign && location.leadPage && location.leadPage > 1) {
    query.set("leadPage", String(location.leadPage));
  }
  if (reply) query.set("reply", reply);
  if (reply && replyCampaign && replyLead) {
    query.set("replyCampaign", replyCampaign);
    query.set("replyLead", replyLead);
  }
  const text = query.toString();
  return text ? `/dashboard?${text}` : "/dashboard";
}

/** The id of the Leads List card; a link ending in `#` + this scrolls the list into view (T-751). */
export const LEADS_LIST_ID = "campaign-leads-list";

/**
 * The link of the "Replied" card and the "Replied" row of Email Progress: the same campaign with
 * the Leads List filtered to Replied, back on page 1 and scrolled to the list (T-751). The status
 * filter includes test replies, because the server counts them in the Replied number.
 */
export function repliedListHref(location: DashboardLocation): string {
  return `${dashboardHref({ ...location, lead: undefined, leadStatus: "replied", leadPage: 1 })}#${LEADS_LIST_ID}`;
}

/** The same for the Opened card: the Leads List filtered to leads with an opened email (T-769). */
export function openedListHref(location: DashboardLocation): string {
  return `${dashboardHref({ ...location, lead: undefined, leadStatus: "opened", leadPage: 1 })}#${LEADS_LIST_ID}`;
}

/**
 * The Inbox's own address for one reply, remembering the dashboard view to come back to (T-751).
 * The Inbox page shows its "Back" button to `backHref` when it is a dashboard address.
 */
export function replyHref(replyId: string, backHref: string): string {
  return `/replies/${replyId}?from=${encodeURIComponent(backHref)}`;
}

/** The reply circle's text: "Replied 28 Dec 2026, 11:43 AM IST. Click to read" (T-751). */
export function repliedCircleText(at: string | null | undefined): string {
  return at ? `Replied ${formatDateTimeIST(at)}. Click to read` : "Replied. Click to read";
}

/** The accessible name of a reply link, with the lead's real name (T-751). */
export function readReplyLabel(name: string): string {
  return `Read reply from ${name}`;
}

/** Whether a user of this role may open replies in the Inbox (mirrors the menu; the server decides). */
export function canOpenReplies(role: string): boolean {
  return NAV_ITEMS.some((item) => item.path === "/replies" && (item.roles as readonly string[]).includes(role));
}

/** The one-line subtitle of the page for the scope the server applied. */
export function dashboardSubtitle(scope: DashboardResponse["scope"]): string {
  return scope === "team"
    ? "Team activity across all campaigns"
    : "Your activity across your campaigns";
}

/** Total replies across categories (the chart shows an empty state while this is zero). */
export function totalReplies(data: DashboardResponse): number {
  return data.replies.reduce((sum, item) => sum + item.count, 0);
}

/** The bell's accessible name, with the unread count. */
export function bellLabel(unread: number): string {
  return unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
}

/** The number on the bell's badge: capped so it never grows wider than two digits and a plus. */
export function badgeText(unread: number): string {
  return unread > 99 ? "99+" : String(unread);
}

/** A fixed, plain failure text for the dashboard and the bell (no server detail is shown). */
export function describeDashboardFailure(status: number | undefined): string {
  if (status === undefined) return "Cannot reach the server. Please try again later.";
  if (status === 401 || status === 403) return "You are not allowed to see this.";
  if (status === 404) return "Not found, or you are not allowed to see it.";
  if (status === 422) return "The start date must not be after the end date.";
  return "Something went wrong. Try again, and tell an admin if it keeps happening.";
}
