/**
 * The Dashboard route (tasks M5-A10, T-691).
 *
 * Needed so the activity page is reachable at /dashboard from the menu, and so the date range,
 * chart page, open campaign or reply category and open lead survive a reload: the page reads them from the address
 * and hands them to the client component. Every figure and permission is enforced by the server.
 */
import Dashboard from "@/components/dashboard/Dashboard";
import type { ReplyCategory } from "@/lib/dashboard/api";
import { LEAD_STATUS_LABELS, REPLY_LABELS } from "@/lib/dashboard/dashboard";
import type { DashboardLeadStatus } from "@/lib/dashboard/api";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/i;

/** Renders the dashboard (route search params are a promise in Next.js 16). */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // Anything malformed is ignored rather than sent to the server.
  const read = (name: string, shape: RegExp) => {
    const value = params[name];
    return typeof value === "string" && shape.test(value) ? value : undefined;
  };
  const reply = read("reply", /^[a-z_]+$/);
  const leadStatus = read("leadStatus", /^[a-z_]+$/);
  const leadSearch = typeof params.leadSearch === "string" ? params.leadSearch.slice(0, 100) : undefined;
  return (
    <Dashboard
      from={read("from", DAY)}
      to={read("to", DAY)}
      page={Number(read("page", /^[1-9]\d{0,5}$/) ?? "1")}
      campaign={read("campaign", ID)}
      lead={read("lead", ID)}
      reply={reply && Object.hasOwn(REPLY_LABELS, reply) ? (reply as ReplyCategory) : undefined}
      replyCampaign={read("replyCampaign", ID)}
      replyLead={read("replyLead", ID)}
      leadStatus={leadStatus && Object.hasOwn(LEAD_STATUS_LABELS, leadStatus) ? (leadStatus as DashboardLeadStatus) : undefined}
      leadSearch={leadSearch || undefined}
      leadPage={Number(read("leadPage", /^[1-9]\d{0,5}$/) ?? "1")}
    />
  );
}
