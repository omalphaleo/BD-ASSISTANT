/**
 * Component tests for reading a reply from the Dashboard's campaign details (T-751).
 *
 * Needed so the Replied circle and badge open the lead's reply in the Inbox (with a way back to
 * the same dashboard view), the Replied card and Email Progress row filter the Leads List, other
 * states and users without access get no link, and the list's filter lives in the address. The
 * generated API client and the router are faked; all data is synthetic.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Dashboard from "@/components/dashboard/Dashboard";
import ReplyDetail from "@/components/replies/ReplyDetail";
import { AuthProvider } from "@/lib/auth-context";
import { dashboardHref, repliedListHref, replyHref } from "@/lib/dashboard/dashboard";
import { hasReturnScroll, rememberDashboardScroll, restoreDashboardScroll } from "@/lib/dashboard/return-scroll";

const mocks = vi.hoisted(() => ({
  dashboard: vi.fn(),
  campaigns: vi.fn(),
  campaign: vi.fn(),
  leads: vi.fn(),
  progress: vi.fn(),
  funnel: vi.fn(),
  activity: vi.fn(),
  sendingMode: vi.fn(),
  replies: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  getReply: vi.fn(),
}));

vi.mock("@/lib/dashboard/api", () => ({
  getDashboardNotificationsDashboardGet: mocks.dashboard,
  getDashboardProgressNotificationsDashboardCampaignsCampaignIdProgressGet: mocks.progress,
  getDashboardFunnelNotificationsDashboardFunnelGet: mocks.funnel,
  getDashboardActivityNotificationsDashboardActivityGet: mocks.activity,
  listDashboardRepliesNotificationsDashboardRepliesGet: mocks.replies,
  listDashboardCampaignsNotificationsDashboardCampaignsGet: mocks.campaigns,
  getDashboardCampaignNotificationsDashboardCampaignsCampaignIdGet: mocks.campaign,
  listDashboardLeadsNotificationsDashboardCampaignsCampaignIdLeadsGet: mocks.leads,
  getDashboardLeadNotificationsDashboardCampaignsCampaignIdLeadsPersonIdGet: vi.fn(),
}));
vi.mock("@/lib/outbox/api", () => ({ getSendingModeComplianceSendingModeGet: mocks.sendingMode }));
vi.mock("@/lib/replies/api", () => ({
  getReplyRepliesReplyIdGet: mocks.getReply,
  markReplyHandledRepliesReplyIdHandledPost: vi.fn(),
  labelReplyRepliesReplyIdLabelPost: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, replace: mocks.replace }) }));
// A plain anchor is enough to check where a link leads.
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const USER = { id: "1", email: "rep@example.test", role: "rep", must_change_password: false, time_zone: "Asia/Kolkata", date_format: "d_mon_yyyy" } as const;

const campaign = { id: "c1", name: "Finance Outreach", total_leads: 6, sent: 3, replied: 1, not_replied: 2, not_sent: 2, failed: 1, test_sends: 0 };

const REPLIED_STEPS = [
  { step: "first_email", state: "sent", at: "2031-03-02T09:00:00Z", reason: null },
  { step: "reply", state: "replied", at: "2031-03-03T09:00:00Z", reason: null },
];

/** One lead row; `replied` rows carry the reply id the server sends for the newest real reply. */
const lead = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) => ({
  person_id: id,
  name,
  company_name: "Acme",
  status,
  reason: null,
  test_send: false,
  last_activity: null,
  progress: status === "replied" ? REPLIED_STEPS : [{ step: "first_email", state: "sent", at: "2031-03-02T09:00:00Z", reason: null }],
  ...extra,
});

function renderDashboard(props: Record<string, unknown> = {}, signedIn = true) {
  const page = <Dashboard campaign="c1" {...props} />;
  return render(signedIn ? <AuthProvider user={USER} csrfToken="t">{page}</AuthProvider> : page);
}

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.sendingMode.mockResolvedValue({ data: { real_sending_enabled: true } });
  mocks.funnel.mockResolvedValue({ data: { total: 4, eligible: 2, emailed: 1, replied: 1, interested: 0, test_mode: false, campaigns: [] } });
  mocks.activity.mockResolvedValue({ data: { period: "weekly", points: [], test_mode: false } });
  mocks.replies.mockResolvedValue({ data: { items: [], total: 0, category_replies: 0, category_leads: 0 } });
  mocks.dashboard.mockResolvedValue({
    data: {
      scope: "own", as_of: "2031-03-05T09:00:00Z", test_mode: false, date_from: null, date_to: null,
      emails_sent: 20, test_emails_sent: 0, replies_received: 6, total_emails_sent: 1250, total_test_emails_sent: 0,
      total_replies_received: 6, total_campaigns: 3, new_campaigns: 2, running_campaigns: 1, total_leads: 40,
      new_leads: 12, follow_ups_due: 0, failed_sends: 0, cooling_off_leads: 0, industries: [],
      company_sizes: { groups: [], unsized_emailed: 0 }, campaign_groups: [{ group: "running", count: 1 }],
      leads_awaiting_review: 0, leads_needing_attention: 0, replies_awaiting_handling: 0, unclear_replies: 0,
      missed_reply_follow_ups: 0, replies: [{ category: "interested", count: 0 }],
    },
  });
  mocks.campaigns.mockResolvedValue({ data: { items: [campaign], total: 1, largest_count: 3, test_mode: false } });
  mocks.campaign.mockResolvedValue({ data: campaign });
  mocks.progress.mockResolvedValue({
    data: { total_leads: 4, with_emails: 4, replied: 1, steps: [{ step: "first_email", leads: 4, sent: 1, failed: 1, waiting: 1, stopped: 1 }] },
  });
  mocks.leads.mockResolvedValue({
    data: {
      items: [
        lead("p1", "Om Saraswat", "replied", { reply_id: "r-newest" }),
        lead("p2", "Grace Hopper", "not_replied"),
        lead("p3", "Test Replier", "replied", { reply_id: "r-test", test_send: true }),
      ],
      total: 3,
      test_mode: false,
    },
  });
});

describe("reading a reply from the campaign details", () => {
  it("the Replied circle and badge open the newest reply, with a way back to this dashboard view", async () => {
    renderDashboard({ from: "2031-03-01", to: "2031-03-05", leadStatus: "replied", leadSearch: "om", leadPage: 2 });

    const links = await screen.findAllByRole("link", { name: "Read reply from Om Saraswat" });
    const back = encodeURIComponent("/dashboard?from=2031-03-01&to=2031-03-05&campaign=c1&leadStatus=replied&leadSearch=om&leadPage=2");
    expect(links).toHaveLength(2); // the circle and the badge
    for (const link of links) expect(link).toHaveAttribute("href", `/replies/r-newest?from=${back}`);
    expect(within(links[1]).getByText("Replied")).toBeInTheDocument();
    // A test reply shows "Replied (test)" and opens its own reply the same way.
    expect(screen.getAllByRole("link", { name: "Read reply from Test Replier" })[1]).toHaveTextContent("Replied (test)");
    // The lead's name keeps its current behaviour (a button that opens the lead's emails).
    expect(screen.getByRole("button", { name: "Om Saraswat" })).toBeInTheDocument();
  });

  it("the circle's tooltip has the real date and 'Click to read'", async () => {
    renderDashboard();

    (await screen.findAllByRole("link", { name: "Read reply from Om Saraswat" }))[0].focus();

    expect(await screen.findByRole("tooltip")).toHaveTextContent("Replied 3 Mar 2031, 2:30 PM IST. Click to read");
  });

  it("other states get no link, and a user without access sees plain text", async () => {
    const { unmount } = renderDashboard();
    await screen.findAllByRole("link", { name: /^Read reply from/ });
    expect(screen.queryByRole("link", { name: "Read reply from Grace Hopper" })).not.toBeInTheDocument();
    unmount();

    renderDashboard({}, false); // no signed-in user: no access, so no reply links at all
    expect(await screen.findByRole("button", { name: "Om Saraswat" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Read reply from/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("Replied").length).toBeGreaterThan(0);
  });

  it("a replied lead whose reply id is unknown stays plain text", async () => {
    mocks.leads.mockResolvedValue({ data: { items: [lead("p1", "Om Saraswat", "replied", { reply_id: null })], total: 1, test_mode: false } });
    renderDashboard();

    expect(await screen.findByRole("button", { name: "Om Saraswat" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Read reply from/ })).not.toBeInTheDocument();
  });
});

describe("the Replied card and the Replied row filter the leads list", () => {
  it("both link to the same campaign with the status Replied, page 1, scrolled to the list", async () => {
    renderDashboard({ leadPage: 3, leadSearch: "x" });

    const target = "/dashboard?campaign=c1&leadStatus=replied&leadSearch=x#campaign-leads-list";
    await screen.findByRole("link", { name: /Replied: 1 of 4/ });
    // The top card and the Email Progress row: exactly two links, both to the same filtered list.
    const both = screen.getAllByRole("link", { name: /Replied/ });
    expect(both).toHaveLength(2);
    for (const link of both) expect(link).toHaveAttribute("href", target);
    expect(repliedListHref({ campaign: "c1", leadPage: 3, leadSearch: "x" })).toBe(target);
  });

  it("with no replies neither the card nor the row is a link", async () => {
    mocks.campaign.mockResolvedValue({ data: { ...campaign, replied: 0 } });
    mocks.progress.mockResolvedValue({ data: { total_leads: 4, with_emails: 4, replied: 0, steps: [] } });
    renderDashboard();

    expect(await screen.findByText("0 of 4")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Replied/ })).not.toBeInTheDocument();
  });

  it("the list asks the server for the status in the address, and 'All status' clears it", async () => {
    renderDashboard({ leadStatus: "replied" });
    await screen.findByRole("button", { name: "Om Saraswat" });
    expect(mocks.leads).toHaveBeenCalledWith({
      path: { campaign_id: "c1" },
      query: { search: undefined, status: "replied", limit: 10, offset: 0 },
    });

    await userEvent.selectOptions(screen.getByLabelText("Email status"), "");

    expect(mocks.replace).toHaveBeenCalledWith("/dashboard?campaign=c1", { scroll: false });
  });
});

describe("going back", () => {
  it("the reply page's back link returns to the dashboard view it was opened from", async () => {
    mocks.getReply.mockResolvedValue({
      data: {
        reply_id: "r1", campaign_id: "c1", campaign_name: "Q1", lead_name: "Om Saraswat", from_address: "om@example.com",
        subject: "Re: Hi", category: "interested", method: "ai", confidence: 0.9, received_at: "2031-03-10T04:00:00Z",
        handled_at: "2031-03-11T04:00:00Z", handled_via: "manual", handled_by_name: "Asha", handled_note: null,
        needs_attention: false, is_simulated: false, can_act: false, ai_result: "interested", ai_unavailable_reason: null,
        lead_opted_out: false, auto_opted_out: false, thread: [],
      },
    });
    const from = dashboardHref({ campaign: "c1", leadStatus: "replied", leadPage: 2 });

    render(<ReplyDetail replyId="r1" backHref={from} />);

    // An already handled reply (and one a read-only user cannot act on) still opens.
    const back = await screen.findByRole("link", { name: "Back to Dashboard" });
    expect(back).toHaveAttribute("href", "/dashboard?campaign=c1&leadStatus=replied&leadPage=2");
    expect(screen.queryByRole("button", { name: "Mark handled" })).not.toBeInTheDocument();
  });

  it("a reply that no longer exists shows the Inbox's not-found message with the same back link", async () => {
    mocks.getReply.mockResolvedValue({ response: { status: 404 } });

    render(<ReplyDetail replyId="gone" backHref="/dashboard?campaign=c1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("not found");
    expect(screen.getByRole("link", { name: "Back to Dashboard" })).toHaveAttribute("href", "/dashboard?campaign=c1");
  });

  it("remembers the scroll position for this address only, and gives it back once", () => {
    window.history.replaceState(null, "", "/dashboard?campaign=c1");
    const panel = document.createElement("div");
    document.body.append(panel);
    expect(hasReturnScroll()).toBe(false);

    rememberDashboardScroll(panel);
    expect(hasReturnScroll()).toBe(true);
    restoreDashboardScroll(panel, true);
    expect(hasReturnScroll()).toBe(false);

    window.history.replaceState(null, "", "/dashboard?campaign=c1");
    rememberDashboardScroll(panel);
    window.history.replaceState(null, "", "/dashboard?campaign=c2");
    expect(hasReturnScroll()).toBe(false); // another address: not used
    panel.remove();
  });

  it("builds the reply address with the way back encoded", () => {
    expect(replyHref("r1", "/dashboard?campaign=c1&leadPage=2")).toBe(
      "/replies/r1?from=%2Fdashboard%3Fcampaign%3Dc1%26leadPage%3D2",
    );
  });
});
