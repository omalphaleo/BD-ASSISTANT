/**
 * Component tests for the dashboard page (tasks M5-A10, T-691).
 *
 * Needed so the cards, donut, campaign columns and drill-down show what the server returned, the
 * open campaign is written to the address, and a failed load can be retried. The generated API
 * client and the router are faked, so no request is sent. Figures are synthetic.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Dashboard from "@/components/dashboard/Dashboard";
import { axisLabel, periodHeading } from "@/lib/dashboard/dashboard";

const mocks = vi.hoisted(() => ({
  dashboard: vi.fn(),
  campaigns: vi.fn(),
  campaign: vi.fn(),
  leads: vi.fn(),
  lead: vi.fn(),
  progress: vi.fn(),
  replies: vi.fn(),
  funnel: vi.fn(),
  activity: vi.fn(),
  sendingMode: vi.fn(),
  push: vi.fn(),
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
  getDashboardLeadNotificationsDashboardCampaignsCampaignIdLeadsPersonIdGet: mocks.lead,
}));
// The real sending setting; the banner must follow it and say nothing when it is unknown.
vi.mock("@/lib/outbox/api", () => ({
  getSendingModeComplianceSendingModeGet: mocks.sendingMode,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
// next/link needs the Next.js router at runtime; a plain anchor is enough to check the targets.
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const figures = (overrides: Record<string, unknown> = {}) => ({
  scope: "own",
  as_of: "2031-03-05T09:00:00Z",
  test_mode: false,
  date_from: null,
  date_to: null,
  emails_sent: 20,
  test_emails_sent: 0,
  replies_received: 6,
  total_emails_sent: 1250,
  total_test_emails_sent: 0,
  total_replies_received: 6,
  total_campaigns: 3,
  new_campaigns: 2,
  running_campaigns: 1,
  total_leads: 40,
  new_leads: 12,
  follow_ups_due: 4,
  failed_sends: 2,
  cooling_off_leads: 5,
  industries: [],
  company_sizes: { groups: [], unsized_emailed: 0 },
  campaign_groups: [
    { group: "running", count: 1 },
    { group: "draft", count: 2 },
  ],
  leads_awaiting_review: 5,
  leads_needing_attention: 1,
  replies_awaiting_handling: 0,
  unclear_replies: 0,
  missed_reply_follow_ups: 0,
  replies: [{ category: "interested", count: 0 }],
  ...overrides,
});

const campaign = {
  id: "c1",
  name: "Finance Outreach",
  total_leads: 6,
  sent: 3,
  replied: 1,
  not_replied: 2,
  not_sent: 2,
  failed: 1,
  test_sends: 0,
};

const funnel = (overrides: Record<string, unknown> = {}) => ({
  total: 400,
  eligible: 200,
  emailed: 100,
  replied: 1,
  interested: 0,
  test_mode: false,
  campaigns: [{ id: "c9", name: "Retail push" }],
  ...overrides,
});

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.sendingMode.mockResolvedValue({ data: { real_sending_enabled: true } });
  mocks.funnel.mockResolvedValue({ data: funnel() });
  mocks.activity.mockImplementation(({ query }) =>
    Promise.resolve({ data: { period: query.period, points: [], test_mode: false } }),
  );
  mocks.dashboard.mockResolvedValue({ data: figures() });
  mocks.campaigns.mockResolvedValue({ data: { items: [campaign], total: 1, largest_count: 3, test_mode: false } });
  mocks.campaign.mockResolvedValue({ data: campaign });
  mocks.replies.mockResolvedValue({
    data: {
      items: [
        {
          reply_id: "r1",
          person_id: "p1",
          campaign_id: "c1",
          name: "Ada Lovelace",
          company_name: "Acme",
          campaign_name: "Finance Outreach",
          received_at: "2031-03-03T09:00:00Z",
          preview: "Please take me off <b>the list</b>",
        },
      ],
      total: 1,
      category_replies: 1,
      category_leads: 1,
    },
  });
  mocks.leads.mockResolvedValue({
    data: {
      items: [
        {
          person_id: "p1",
          name: "Ada Lovelace",
          company_name: "Acme",
          status: "not_sent",
          reason: "Test send only",
          test_send: false,
          last_activity: null,
          progress: [
            { step: "first_email", state: "sent", at: "2031-03-02T09:00:00Z", reason: null },
            { step: "follow_up_1", state: "waiting", at: "2031-03-05T09:00:00Z", reason: null },
            { step: "follow_up_2", state: "stopped", at: null, reason: "Lead replied" },
            { step: "reply", state: "replied", at: "2031-03-03T09:00:00Z", reason: null },
          ],
        },
      ],
      total: 1,
      test_mode: false,
    },
  });
  mocks.progress.mockResolvedValue({
    data: {
      total_leads: 4,
      with_emails: 4,
      replied: 1,
      steps: [
        { step: "first_email", leads: 4, sent: 1, failed: 1, waiting: 1, stopped: 1 },
        { step: "follow_up_1", leads: 3, sent: 0, failed: 0, waiting: 2, stopped: 1 },
      ],
    },
  });
  mocks.lead.mockResolvedValue({
    data: {
      person_id: "p1",
      name: "Ada Lovelace",
      company_name: "Acme",
      status: "not_replied",
      reason: null,
      test_mode: false,
      steps: [
        { step: "first_email", status: "sent", at: "2031-03-02T09:00:00Z", reason: null, test_send: false },
        { step: "follow_up_1", status: "failed", at: null, reason: "No retries left", test_send: false },
      ],
    },
  });
});

describe("Dashboard", () => {
  it("shows the cards, the donut total and legend, and the campaign columns", async () => {
    render(<Dashboard />);

    expect(await screen.findByText("5 cooling off: can't join a new campaign yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "2 failed emails" })).toHaveAttribute("href", "/outbox?status=failed");
    const legend = screen.getByRole("list", { name: "Campaigns by status" });
    expect(within(legend).getByText("Draft")).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Finance Outreach: 6 leads, 3 sent, 1 failed, 2 not sent. Show details" }),
    ).toBeInTheDocument();
  });

  it("loads every page of campaigns into one chart without a pager", async () => {
    // Two API pages of one campaign each: both must be drawn.
    mocks.campaigns
      .mockResolvedValueOnce({ data: { items: [campaign], total: 2, test_mode: false } })
      .mockResolvedValueOnce({ data: { items: [{ ...campaign, id: "c2", name: "Retail" }], total: 2 } });
    render(<Dashboard />);

    expect(await screen.findByRole("button", { name: /^Retail:/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Finance Outreach:/ })).toBeInTheDocument();
    expect(mocks.campaigns.mock.calls).toEqual([
      [{ query: { limit: 100, offset: 0 } }],
      [{ query: { limit: 100, offset: 1 } }],
    ]);
    expect(screen.queryByText(/of 2 campaigns/)).not.toBeInTheDocument();
  });

  it("shows the name and every count when a column is focused", async () => {
    render(<Dashboard />);

    (await screen.findByRole("button", { name: /^Finance Outreach:/ })).focus();

    const bubble = await screen.findByRole("tooltip");
    expect(bubble.textContent).toBe("Finance Outreach\n6 leads\n3 sent\n2 not sent\n1 failed");
  });

  it("draws no column part and no zero for a status with no leads", async () => {
    mocks.campaigns.mockResolvedValue({
      data: { items: [{ ...campaign, sent: 0, replied: 0, not_replied: 0, failed: 0, not_sent: 6 }], total: 1 },
    });
    render(<Dashboard />);

    const row = await screen.findByRole("button", { name: /Finance Outreach/ });
    expect(within(row).getByText("6 not sent")).toBeInTheDocument();
    expect(within(row).queryByText(/^0 /)).not.toBeInTheDocument();
  });

  it("says a campaign has no leads yet", async () => {
    const empty = { ...campaign, total_leads: 0, sent: 0, replied: 0, not_replied: 0, failed: 0, not_sent: 0 };
    mocks.campaigns.mockResolvedValue({ data: { items: [empty], total: 1 } });
    render(<Dashboard />);

    const row = await screen.findByRole("button", { name: "Finance Outreach: No leads yet. Show details" });
    expect(within(row).getByText("No leads yet")).toBeInTheDocument();
    expect(within(row).queryByText("0 leads")).not.toBeInTheDocument();
  });

  it("shows the Email Progress card for the open campaign, with every count of each step", async () => {
    render(<Dashboard campaign="c1" />);

    expect(await screen.findByRole("heading", { name: "Email Progress" })).toBeInTheDocument();
    expect(screen.getByText("Leads at each step · 4 leads")).toBeInTheDocument();
    expect(screen.getByText("1 of 4 sent")).toBeInTheDocument();
    expect(screen.getByText("0 of 3 sent")).toBeInTheDocument(); // "of N" is the leads that have the step
    expect(screen.getByText("1 failed, 1 waiting, 1 stopped")).toBeInTheDocument();
    expect(screen.getByText("2 waiting, 1 stopped")).toBeInTheDocument();
    expect(screen.getByText("1 of 4")).toBeInTheDocument(); // Replied
    expect(screen.getByText("1 failed · 2 not sent yet")).toBeInTheDocument();
  });

  describe("opened emails in the campaign details (T-769)", () => {
    it("shows five cards with Opened between Leads sent and Replied; it filters the list and is not a link at 0", async () => {
      mocks.campaign.mockResolvedValue({ data: { ...campaign, opened: 2 } });
      const { unmount } = render(<Dashboard campaign="c1" />);

      await screen.findByText("Leads sent");
      const cards = [...document.querySelectorAll(".dash-grid-five > *")];
      expect(cards).toHaveLength(5);
      expect(cards.map((card) => card.textContent?.replace(/[\d,]+.*$/, "").trim())).toEqual([
        "Total leads",
        "Leads sent",
        "Opened",
        "Replied",
        "Not replied",
      ]);
      expect(cards[2]).toHaveAttribute("href", "/dashboard?campaign=c1&leadStatus=opened#campaign-leads-list");
      unmount();

      mocks.campaign.mockResolvedValue({ data: { ...campaign, opened: 0 } });
      render(<Dashboard campaign="c1" />);
      await screen.findByText("Leads sent");
      expect(document.querySelectorAll(".dash-grid-five > a[href*='leadStatus=opened']")).toHaveLength(0);
    });

    it("Email Progress adds an indented Opened row, out of the emails sent, only for steps with a sent email", async () => {
      mocks.progress.mockResolvedValue({
        data: {
          total_leads: 4,
          with_emails: 4,
          replied: 1,
          opened: 1,
          steps: [
            { step: "first_email", leads: 4, sent: 2, failed: 1, waiting: 0, stopped: 1, opened: 1 },
            { step: "follow_up_1", leads: 3, sent: 0, failed: 0, waiting: 2, stopped: 1, opened: 0 },
          ],
        },
      });
      render(<Dashboard campaign="c1" />);

      expect(await screen.findByText("1 of 2 opened")).toBeInTheDocument();
      expect(screen.getAllByText(/ opened$/)).toHaveLength(1); // none under Follow-up 1 (nothing sent)
      expect(screen.getByRole("img", { name: "First email opened: 1 of 2 sent" })).toBeInTheDocument();
    });

    it("an opened email is an amber circle with the sent and opened times for screen readers", async () => {
      mocks.leads.mockResolvedValue({
        data: {
          items: [
            {
              person_id: "p1",
              name: "Ada Lovelace",
              company_name: "Acme",
              status: "not_replied",
              reason: null,
              test_send: false,
              last_activity: null,
              progress: [
                { step: "first_email", state: "sent", at: "2026-12-31T05:14:00Z", reason: null, opened_at: "2026-12-31T05:32:00Z" },
                { step: "follow_up_1", state: "sent", at: "2026-12-31T05:20:00Z", reason: null, opened_at: null },
              ],
            },
          ],
          total: 1,
          test_mode: false,
        },
      });
      render(<Dashboard campaign="c1" />);

      const circles = within(await screen.findByRole("list", { name: "Email progress" })).getAllByRole("img");
      expect(circles.map((circle) => circle.getAttribute("data-state"))).toEqual(["opened", "sent"]);
      expect(circles[0].getAttribute("aria-label")).toBe(
        "First email: sent 31 Dec 2026, 10:44 AM IST, opened 31 Dec 2026, 11:02 AM IST",
      );
    });

    it("the Email status filter has Opened; chosen, it asks for opened leads, not a status", async () => {
      render(<Dashboard campaign="c1" leadStatus="opened" />);
      await screen.findByRole("columnheader", { name: "Email progress" });

      expect(screen.getByRole("option", { name: "Opened" })).toBeInTheDocument();
      expect((screen.getByRole("combobox", { name: "Email status" }) as HTMLSelectElement).value).toBe("opened");
      const query = mocks.leads.mock.calls.at(-1)?.[0].query;
      expect(query.opened).toBe(true);
      expect(query.status).toBeUndefined();
    });
  });

  it("says no emails are prepared yet when no lead has a sequence", async () => {
    mocks.progress.mockResolvedValue({ data: { total_leads: 4, with_emails: 0, replied: 0, steps: [] } });
    render(<Dashboard campaign="c1" />);

    expect(await screen.findByText("No emails prepared yet")).toBeInTheDocument();
  });

  it("the lead list has an Email progress column: one circle per email and the reply, read by screen readers", async () => {
    render(<Dashboard campaign="c1" />);

    expect(await screen.findByRole("columnheader", { name: "Email progress" })).toBeInTheDocument();
    const circles = within(await screen.findByRole("list", { name: "Email progress" })).getAllByRole("img");
    expect(circles.map((circle) => circle.getAttribute("aria-label"))).toEqual([
      "First email: sent 2 Mar 2031, 2:30 PM IST",
      "Follow-up 1: scheduled for 5 Mar 2031",
      "Follow-up 2: stopped, lead replied",
      "Reply: received 3 Mar 2031, 2:30 PM IST",
    ]);
    expect(circles.map((circle) => circle.getAttribute("data-state"))).toEqual(["sent", "waiting", "stopped", "replied"]);
    const legend = screen.getByRole("list", { name: "What the circles mean" });
    expect(within(legend).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Sent",
      "Opened",
      "Failed",
      "Waiting",
      "Stopped",
      "Replied",
    ]);
  });

  it("a lead with no email prepared shows a dash in the Email progress column", async () => {
    mocks.leads.mockResolvedValue({
      data: {
        items: [{ person_id: "p2", name: "Grace Hopper", company_name: null, status: "not_sent", reason: null, test_send: false, last_activity: null, progress: [] }],
        total: 1,
        test_mode: false,
      },
    });
    render(<Dashboard campaign="c1" />);

    const row = (await screen.findByRole("button", { name: "Grace Hopper" })).closest("tr")!;
    expect(within(row).getByText("–")).toBeInTheDocument();
  });

  it("says there is nothing to do when every count is zero", async () => {
    mocks.dashboard.mockResolvedValue({
      data: figures({ leads_awaiting_review: 0, failed_sends: 0, follow_ups_due: 0 }),
    });
    render(<Dashboard />);

    expect(await screen.findByText("Nothing to do right now")).toBeInTheDocument();
  });

  it("shows no lead list until a category is clicked", async () => {
    mocks.dashboard.mockResolvedValue({ data: figures({ replies: [{ category: "unsubscribe", count: 3 }] }) });
    render(<Dashboard />);

    expect(await screen.findByRole("heading", { name: "Select a category to view details" })).toBeInTheDocument();
    expect(screen.getByText("Click on any reply category from the left panel")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Replies of one category" })).not.toBeInTheDocument();
    expect(mocks.replies).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Unsubscribe: 3 replies. Show them" }));
    expect(mocks.push).toHaveBeenCalledWith("/dashboard?reply=unsubscribe", { scroll: false });
  });

  it("hides the leads on a second click of the category or with Close", async () => {
    mocks.dashboard.mockResolvedValue({ data: figures({ replies: [{ category: "unsubscribe", count: 1 }] }) });
    render(<Dashboard reply="unsubscribe" />);

    await userEvent.click(await screen.findByRole("button", { name: "Unsubscribe: 1 reply. Show them" }));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(mocks.push.mock.calls).toEqual([
      ["/dashboard", { scroll: false }],
      ["/dashboard", { scroll: false }],
    ]);
  });

  it("has no reply list while there are no replies", async () => {
    mocks.dashboard.mockResolvedValue({ data: figures({ replies: [] }) });
    render(<Dashboard reply="unsubscribe" />);

    expect(await screen.findByText("0 replies in total · All time")).toBeInTheDocument();
    expect(document.querySelectorAll(".dash-reply-slice")).toHaveLength(0);
    expect(screen.queryByRole("region", { name: "Replies of one category" })).not.toBeInTheDocument();
    expect(mocks.replies).not.toHaveBeenCalled();
  });

  it("always shows all nine categories; only those with replies can be clicked", async () => {
    mocks.dashboard.mockResolvedValue({ data: figures({ replies: [{ category: "unsubscribe", count: 1 }] }) });
    render(<Dashboard campaign="c1" />);

    const card = (await screen.findByRole("heading", { name: "Replies by category" })).closest("section")!;
    for (const name of [
      "Interested",
      "Not now",
      "Not interested",
      "Out of office",
      "Wrong person",
      "Unsubscribe",
      "Unclear",
      "Unclassified",
      "Other",
    ]) {
      expect(within(card).getByText(name)).toBeInTheDocument();
    }
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    // Every category shows its count, zero included.
    expect(within(card).getAllByText("0")).toHaveLength(8);
    const row = within(card).getByRole("button", { name: "Unsubscribe: 1 reply. Show them" });
    expect(row).toHaveTextContent("Unsubscribe1");
    // One category holds every reply, so its slice is the whole ring.
    const slices = card.querySelectorAll(".dash-reply-slice");
    expect(slices).toHaveLength(1);
    expect(slices[0]).toHaveAttribute("stroke-dasharray", "100 0");
    expect(within(card).getByText("Total")).toBeInTheDocument();

    await userEvent.click(row);

    // The open campaign stays.
    expect(mocks.push).toHaveBeenCalledWith("/dashboard?campaign=c1&reply=unsubscribe", { scroll: false });
  });

  it("lists the replies of the category in the address, as plain text", async () => {
    mocks.dashboard.mockResolvedValue({ data: figures({ replies: [{ category: "unsubscribe", count: 1 }] }) });
    render(<Dashboard reply="unsubscribe" />);

    expect(await screen.findByText("1 reply from 1 lead")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Unsubscribe" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Select a category to view details" })).not.toBeInTheDocument();
    expect(screen.getByText("Please take me off <b>the list</b>")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open in Inbox" })).toHaveAttribute("href", "/replies/r1");
    await userEvent.click(screen.getByRole("button", { name: "Ada Lovelace" }));
    expect(mocks.push).toHaveBeenCalledWith("/dashboard?reply=unsubscribe&replyCampaign=c1&replyLead=p1", {
      scroll: false,
    });
  });

  it("puts the clicked campaign in the address", async () => {
    render(<Dashboard />);

    await userEvent.click(await screen.findByRole("button", { name: /Finance Outreach/ }));

    expect(mocks.push).toHaveBeenCalledWith("/dashboard?campaign=c1", { scroll: false });
  });

  it("shows the campaign's leads and the lead's emails from the address", async () => {
    render(<Dashboard campaign="c1" lead="p1" />);

    expect(await screen.findByText("Test send only")).toBeInTheDocument();
    expect(await screen.findByText("Initial email")).toBeInTheDocument();
    // "Follow-up 1" is also a row of the Email progress card; this is the lead's own step list.
    expect(screen.getByText("Follow-up 1", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("No retries left")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to all campaigns" }));
    expect(mocks.push).toHaveBeenCalledWith("/dashboard", { scroll: false });
  });

  it("shows the test-mode banner only when the server says real sending is off", async () => {
    mocks.sendingMode.mockResolvedValue({ data: { real_sending_enabled: false } });
    render(<Dashboard />);

    expect(await screen.findByText(/Test mode:/)).toBeInTheDocument();
  });

  it("shows an empty state when there are no campaigns", async () => {
    mocks.campaigns.mockResolvedValue({ data: { items: [], total: 0, test_mode: false } });
    render(<Dashboard />);

    expect(await screen.findByText("No campaigns yet")).toBeInTheDocument();
  });

  it("shows skeletons while loading, not zeros", () => {
    mocks.dashboard.mockReturnValue(new Promise(() => {}));
    render(<Dashboard />);

    expect(screen.getByText("Loading the dashboard…")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("Refresh reloads the cards and the campaign columns", async () => {
    render(<Dashboard />);
    await screen.findByRole("button", { name: /Finance Outreach/ });

    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));

    expect(mocks.dashboard).toHaveBeenCalledTimes(2);
    expect(mocks.campaigns).toHaveBeenCalledTimes(2);
  });

  it("on failure shows the error with Retry and never zeros", async () => {
    mocks.dashboard.mockResolvedValueOnce({ response: { status: 500 } });
    render(<Dashboard />);

    expect(await screen.findByText("Couldn't load dashboard data")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("To do now")).toBeInTheDocument();
  });

  it("shows the top six industries, then Other and Not set, with shares", async () => {
    // Eight named industries and leads without one: 40 emails in total.
    const counts = [10, 8, 6, 5, 4, 3, 2, 1].map((count, index) => ({ industry: `Sector ${index + 1}`, count }));
    mocks.dashboard.mockResolvedValue({ data: figures({ industries: [...counts, { industry: null, count: 1 }] }) });
    render(<Dashboard />);

    const card = (await screen.findByRole("heading", { name: "Industry-wise Emails Sent" })).closest("section")!;
    const rows = within(card).getAllByRole("group");
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveAccessibleName("Sector 1: 10 emails, 25% of the total");
    expect(rows[6].getAttribute("aria-label")).toBe(
      "Other: 3 emails, 8% of the total\nSector 7: 2 emails\nSector 8: 1 email",
    );
    expect(rows[7]).toHaveTextContent("Not set1");
    rows[0].focus();
    expect(await within(card).findByRole("tooltip")).toHaveTextContent("25% of the total");
  });

  it("says when no email was sent yet", async () => {
    render(<Dashboard />);

    const card = (await screen.findByRole("heading", { name: "Industry-wise Emails Sent" })).closest("section")!;
    expect(within(card).getByText("No emails sent yet")).toBeInTheDocument();
  });

  /** Seven days of March with activity only on the last two. */
  function activityPoints() {
    return Array.from({ length: 7 }, (_, index) => ({
      start: `2031-03-${24 + index}`,
      leads_approached: index === 6 ? 3 : index === 5 ? 1 : 0,
      sent: index === 6 ? 4 : 0,
      follow_ups: index === 6 ? 1 : 0,
      failed: index === 5 ? 1 : 0,
      // T-769: opened on the last day (it can be higher than that day's sent).
      opened: index === 6 ? 2 : 0,
      replies: index === 5 ? 2 : 0,
    }));
  }

  it("draws the six activity lines with dots and reads a day with the arrow keys", async () => {
    const points = activityPoints();
    mocks.activity.mockResolvedValue({ data: { period: "day", points, test_mode: false } });
    render(<Dashboard />);

    const card = (await screen.findByRole("heading", { name: "Overall Email Activity" })).closest("section")!;
    const plot = await within(card).findByRole("group", { name: /Email activity per day/ });
    expect(card.querySelectorAll("polyline")).toHaveLength(6);
    // Only the plot's dots (the card also has info icons drawn with a circle).
    expect(card.querySelectorAll("circle[data-line]")).toHaveLength(7);
    // Leads approached is the first (the back-most) line.
    expect(card.querySelector("polyline")).toHaveAttribute("data-line", "leads_approached");
    expect([...card.querySelectorAll(".dash-activity-date")].map((label) => label.textContent)).toEqual(
      points.map((point) => `${point.start.slice(8)} Mar`),
    );
    plot.focus();
    expect((await within(card).findByRole("tooltip")).textContent).toBe(
      "30 Mar 2031\nLeads approached: 3\nSent: 4 (3 first emails, 1 follow-up)\nFailed: 0\nOpened: 2\nReplies: 0",
    );
    await userEvent.keyboard("{ArrowLeft}");
    expect(within(card).getByRole("tooltip").textContent).toBe(
      "29 Mar 2031\nLeads approached: 1\nSent: 0\nFailed: 1\nOpened: 0\nReplies: 2",
    );
  });

  it("the legend lists the six lines in order, and a name hides or shows its line", async () => {
    mocks.activity.mockResolvedValue({ data: { period: "day", points: activityPoints(), test_mode: false } });
    render(<Dashboard />);
    const card = (await screen.findByRole("heading", { name: "Overall Email Activity" })).closest("section")!;
    await within(card).findByRole("group", { name: /Email activity per day/ });

    const toggles = within(card).getAllByRole("button", { pressed: true }).filter((b) => b.classList.contains("dash-legend-toggle"));
    expect(toggles.map((toggle) => toggle.textContent)).toEqual([
      "Leads approached",
      "Sent",
      "Follow-ups",
      "Failed",
      "Opened",
      "Replies",
    ]);
    await userEvent.click(within(card).getByRole("button", { name: "Follow-ups" }));
    expect(within(card).getByRole("button", { name: "Follow-ups" })).toHaveAttribute("aria-pressed", "false");
    expect(card.querySelectorAll("polyline")).toHaveLength(5);
    // A hidden line still appears in the tooltip.
    within(card).getByRole("group", { name: /Email activity per day/ }).focus();
    expect((await within(card).findByRole("tooltip")).textContent).toContain("1 follow-up");
    await userEvent.click(within(card).getByRole("button", { name: "Follow-ups" }));
    expect(card.querySelectorAll("polyline")).toHaveLength(6);
    // T-769: Opened hides and shows like the others.
    await userEvent.click(within(card).getByRole("button", { name: "Opened" }));
    expect(card.querySelector('polyline[data-line="opened"]')).toBeNull();
    await userEvent.click(within(card).getByRole("button", { name: "Opened" }));
    expect(card.querySelector('polyline[data-line="opened"]')).not.toBeNull();
  });

  it("the last visible line cannot be hidden", async () => {
    mocks.activity.mockResolvedValue({ data: { period: "day", points: activityPoints(), test_mode: false } });
    render(<Dashboard />);
    const card = (await screen.findByRole("heading", { name: "Overall Email Activity" })).closest("section")!;
    await within(card).findByRole("group", { name: /Email activity per day/ });

    for (const name of ["Leads approached", "Sent", "Follow-ups", "Failed", "Opened"]) {
      await userEvent.click(within(card).getByRole("button", { name }));
    }
    await userEvent.click(within(card).getByRole("button", { name: "Replies" }));

    expect(within(card).getByRole("button", { name: "Replies" })).toHaveAttribute("aria-pressed", "true");
    expect(card.querySelectorAll("polyline")).toHaveLength(1);
  });

  it("an info icon next to Leads approached explains the count", async () => {
    mocks.activity.mockResolvedValue({ data: { period: "day", points: activityPoints(), test_mode: false } });
    render(<Dashboard />);
    const card = (await screen.findByRole("heading", { name: "Overall Email Activity" })).closest("section")!;

    const info = await within(card).findByRole("button", { name: "About Leads approached" });
    info.focus();

    expect(await within(card).findByRole("tooltip")).toHaveTextContent(
      "Each lead is counted once per period, whether the email was sent or failed.",
    );
  });

  it("an info icon next to Opened explains that it counts first opens and that some cannot be detected (T-769)", async () => {
    mocks.activity.mockResolvedValue({ data: { period: "day", points: activityPoints(), test_mode: false } });
    render(<Dashboard />);
    const card = (await screen.findByRole("heading", { name: "Overall Email Activity" })).closest("section")!;

    const info = await within(card).findByRole("button", { name: "About Opened" });
    info.focus();

    expect(await within(card).findByRole("tooltip")).toHaveTextContent(
      "Emails opened for the first time in this period. Some opens cannot be detected.",
    );
  });

  it("switches between daily, weekly, monthly and yearly, with a matching subtitle and empty message", async () => {
    render(<Dashboard />);

    const card = (await screen.findByRole("heading", { name: "Overall Email Activity" })).closest("section")!;
    expect(await within(card).findByText("No email activity in the last 7 days")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Daily" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(within(card).getByRole("button", { name: "Weekly" }));
    expect(await within(card).findByText("No email activity in the last 8 weeks")).toBeInTheDocument();
    expect(within(card).getByText("All campaigns · Last 8 weeks (7 days each)")).toBeInTheDocument();

    await userEvent.click(within(card).getByRole("button", { name: "Monthly" }));
    expect(await within(card).findByText("No email activity in the last 12 months")).toBeInTheDocument();

    await userEvent.click(within(card).getByRole("button", { name: "Yearly" }));
    expect(await within(card).findByText("No email activity yet")).toBeInTheDocument();
    expect(within(card).getByText("All campaigns · All years")).toBeInTheDocument();
    expect(mocks.activity).toHaveBeenLastCalledWith({ query: { period: "year" } });
  });

  it("words 7-day weeks and years on the axis and in the tooltip", () => {
    expect(axisLabel("week", "2026-12-22", 0, false)).toEqual(["22–28 Dec"]);
    expect(axisLabel("week", "2026-11-26", 0, false)).toEqual(["26 Nov–2 Dec"]);
    expect(axisLabel("week", "2026-11-26", 0, true)).toEqual(["26 Nov–", "2 Dec"]);
    expect(periodHeading("week", "2026-12-22", true)).toBe("22 Dec to 28 Dec 2026");
    expect(periodHeading("week", "2026-12-29", false)).toBe("29 Dec 2026 to 4 Jan 2027");
    expect(periodHeading("month", "2026-12-01", false)).toBe("December 2026");
    expect(periodHeading("year", "2026-01-01", true)).toBe("2026 (so far)");
  });

  it("shows five funnel stages with percentages, and reloads for a chosen campaign", async () => {
    render(<Dashboard />);

    const card = (await screen.findByRole("heading", { name: "Lead Progress Funnel" })).closest("section")!;
    const rows = await within(card).findAllByRole("group");
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Total leads\n400 leads\nOf total: 100%\nFrom prior stage: –",
      "Eligible leads\n200 leads\nOf total: 50%\nFrom prior stage: 50%\n200 dropped out since Total leads",
      "Emails sent\n100 leads\nOf total: 25%\nFrom prior stage: 50%\n100 dropped out since Eligible leads",
      "Replies received\n1 lead\nOf total: <1%\nFrom prior stage: 1%\n99 dropped out since Emails sent",
      "Interested leads\n0 leads\nOf total: 0%\nFrom prior stage: 0%\n1 dropped out since Replies received",
    ]);
    await userEvent.selectOptions(within(card).getByRole("combobox", { name: "Campaign" }), "c9");
    expect(mocks.funnel).toHaveBeenLastCalledWith({ query: { campaign_id: "c9" } });
  });

  it("says when there are no leads", async () => {
    mocks.funnel.mockResolvedValue({ data: funnel({ total: 0, eligible: 0, emailed: 0, replied: 0 }) });
    render(<Dashboard />);

    expect(await screen.findByText("No leads yet")).toBeInTheDocument();
  });

  it("puts the funnel in the top row and the industries above the campaign chart", async () => {
    render(<Dashboard />);

    const chart = (await screen.findByRole("heading", { name: "Campaign-wise Email Performance" })).closest("section")!;
    const titles = [...document.querySelectorAll(".dash-overview > section h2")].map((title) => title.textContent);
    expect(titles).toEqual(["Overall Campaign Status", "Overall Email Activity", "Lead Progress Funnel"]);
    const halves = [...chart.previousElementSibling!.querySelectorAll("h2")].map((title) => title.textContent);
    expect(halves).toEqual(["Industry-wise Emails Sent", "Company Size Performance"]);
  });

  it("shows the three size groups with ranges, reply rates and the unsized line", async () => {
    const groups = [
      { key: "smb", min_employees: 1, max_employees: 200, emailed: 400, replied: 1 },
      { key: "mid_market", min_employees: 201, max_employees: 1000, emailed: 20, replied: 3 },
      { key: "enterprise", min_employees: 1001, max_employees: null, emailed: 0, replied: 0 },
    ];
    mocks.dashboard.mockResolvedValue({ data: figures({ company_sizes: { groups, unsized_emailed: 2 } }) });
    render(<Dashboard />);

    const card = (await screen.findByRole("heading", { name: "Company Size Performance" })).closest("section")!;
    const [smb, mid, enterprise] = within(card).getAllByRole("group");
    expect(smb).toHaveTextContent("1–200 employees<1% replied");
    expect(mid.getAttribute("aria-label")).toBe("Mid-market\nLeads emailed: 20\nLeads replied: 3\nReply rate: 15%");
    expect(enterprise).toHaveTextContent("00Enterprise1,001+ employees–");
    expect(enterprise.querySelectorAll(".dash-size-bar")).toHaveLength(0);
    expect(within(card).getByText("2 emailed leads have no company size")).toBeInTheDocument();
  });

  it("opens on All time with empty date fields", async () => {
    render(<Dashboard />);

    expect(await screen.findByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("From")).toHaveValue("");
    expect(screen.getByLabelText("To")).toHaveValue("");
    expect(mocks.dashboard).toHaveBeenLastCalledWith({ query: { date_from: undefined, date_to: undefined } });
  });

  it("sends the chosen days to every card and says when they hold nothing", async () => {
    mocks.dashboard.mockResolvedValue({ data: figures({ date_from: "2031-03-01", date_to: "2031-03-31" }) });
    render(<Dashboard from="2031-03-01" to="2031-03-31" />);

    const dates = { date_from: "2031-03-01", date_to: "2031-03-31" };
    const industries = (await screen.findByRole("heading", { name: "Industry-wise Emails Sent" })).closest("section")!;
    expect(within(industries).getByText("No emails sent from 1 Mar 2031 to 31 Mar 2031")).toBeInTheDocument();
    expect(within(industries).getByRole("button", { name: "Show all time" })).toBeInTheDocument();
    expect(mocks.funnel).toHaveBeenLastCalledWith({ query: dates });
    expect(mocks.activity).toHaveBeenLastCalledWith({ query: { period: "day", ...dates } });
    expect(mocks.campaigns).toHaveBeenLastCalledWith({ query: { limit: 100, offset: expect.any(Number), ...dates } });
    expect(screen.getByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps the overall totals when days are chosen and explains the days in one sentence", async () => {
    mocks.dashboard.mockResolvedValue({
      data: figures({ date_from: "2031-03-01", date_to: "2031-03-31", new_campaigns: 1, new_leads: 0, emails_sent: 2 }),
    });
    render(<Dashboard from="2031-03-01" to="2031-03-31" />);

    // The sentence shows under both the campaigns tile and the status donut; check the donut's.
    expect(
      await screen.findByText("1 new campaign created from 1 Mar 2031 to 31 Mar 2031", { selector: ".dash-in-dates" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No new leads added from 1 Mar 2031 to 31 Mar 2031")).toBeInTheDocument();
    expect(screen.getByText("2 emails sent from 1 Mar 2031 to 31 Mar 2031")).toBeInTheDocument();
    // The big numbers are the overall ones, and the status donut says "All campaigns · Now".
    expect(screen.getByText("1,250")).toBeInTheDocument();
    expect(screen.getByText("All campaigns · Now")).toBeInTheDocument();
  });

  it("shows no sentence and no Show all time button for All time", async () => {
    render(<Dashboard />);

    await screen.findByRole("button", { name: "All time" });
    expect(screen.queryByText(/new campaigns? created/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show all time" })).not.toBeInTheDocument();
  });

  it("Show all time does the same as the All time button", async () => {
    mocks.dashboard.mockResolvedValue({ data: figures({ date_from: "2031-03-01", date_to: "2031-03-31" }) });
    render(<Dashboard from="2031-03-01" to="2031-03-31" />);

    const industries = (await screen.findByRole("heading", { name: "Industry-wise Emails Sent" })).closest("section")!;
    await userEvent.click(within(industries).getByRole("button", { name: "Show all time" }));

    expect(mocks.push).toHaveBeenLastCalledWith("/dashboard", { scroll: false });
  });

  it("changes one end at a time, refuses From after To and clears both with All time", async () => {
    render(<Dashboard />);
    const from = await screen.findByLabelText("From");

    await userEvent.type(from, "10-03-2031");
    expect(mocks.push).toHaveBeenLastCalledWith("/dashboard?from=2031-03-10", { scroll: false });
    await userEvent.type(screen.getByLabelText("To"), "01-03-2031");
    expect(screen.getByRole("alert")).toHaveTextContent("From date must be before To date");
    expect(mocks.push).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "All time" }));
    expect(mocks.push).toHaveBeenLastCalledWith("/dashboard", { scroll: false });
    expect(screen.getByLabelText("From")).toHaveValue(""); // the fields are re-created, so ask again
  });

  it("shows \"Enter a valid date\" for 31-02-2031 and leaves the Dashboard alone", async () => {
    render(<Dashboard />);

    await userEvent.type(await screen.findByLabelText("To"), "31-02-2031");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid date");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("takes To on its own as everything until that day", async () => {
    render(<Dashboard />);

    await userEvent.type(await screen.findByLabelText("To"), "31-03-2031");
    expect(mocks.push).toHaveBeenLastCalledWith("/dashboard?to=2031-03-31", { scroll: false });
  });
});
