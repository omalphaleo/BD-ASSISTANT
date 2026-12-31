/**
 * Unit tests for the dashboard display helpers (task M5-A10).
 *
 * Needed so the tile wording and links, the reply category names, the bell's badge text and the
 * failure messages cannot change unnoticed. Pure functions only; every figure below is synthetic.
 */
import { describe, expect, it } from "vitest";

import type { DashboardResponse } from "@/lib/dashboard/api";
import {
  badgeText,
  bellLabel,
  buildTiles,
  activityTipLines,
  otherCounts,
  progressStepName,
  progressText,
  buildTodoChips,
  dashboardHref,
  datesPhrase,
  emptyInDates,
  newInDates,
  rangeText,
  leadCount,
  dashboardSubtitle,
  describeDashboardFailure,
  replyLabel,
  replyRows,
  stepLabel,
  totalReplies,
} from "@/lib/dashboard/dashboard";

const figures = (overrides: Partial<DashboardResponse> = {}): DashboardResponse => ({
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
  campaign_groups: [{ group: "running", count: 1 }],
  industries: [],
  company_sizes: { groups: [], unsized_emailed: 0 },
  leads_awaiting_review: 5,
  leads_needing_attention: 1,
  replies_awaiting_handling: 0,
  unclear_replies: 0,
  missed_reply_follow_ups: 0,
  replies: [
    { category: "interested", count: 0 },
    { category: "not_now", count: 3 },
  ],
  ...overrides,
});

describe("buildTiles", () => {
  it("lists the four all-time totals with their small lines", () => {
    expect(buildTiles(figures()).map((tile) => [tile.label, tile.value, tile.hint])).toEqual([
      ["Total Campaigns", 3, "1 running"],
      ["Total Leads", 40, "5 cooling off: can't join a new campaign yet"],
      ["Total Emails Sent", 1250, "All time"],
      ["Total Replies", 6, "All time"],
    ]);
  });

  it("drops the cooling-off line when nobody is cooling off", () => {
    expect(buildTiles(figures({ cooling_off_leads: 0 }))[1].hint).toBe("All time");
  });

  it("adds the all-time test sends when there are any", () => {
    expect(buildTiles(figures({ total_test_emails_sent: 4 }))[2].hint).toBe("All time · includes 4 test sends");
  });
});

describe("rangeText", () => {
  it("words both ends, one end, and all time", () => {
    expect(rangeText("2026-12-01", "2026-12-31")).toBe("1 Dec – 31 Dec 2026");
    expect(rangeText("2025-12-01", "2026-12-31")).toBe("1 Dec 2025 – 31 Dec 2026");
    expect(rangeText("2026-12-01", undefined)).toBe("From 1 Dec 2026");
    expect(rangeText(null, "2026-12-31")).toBe("Until 31 Dec 2026");
    expect(rangeText(null, null)).toBeNull();
  });

  it("keeps the overall line on the four total cards, whatever days are chosen", () => {
    const chosen = buildTiles(figures({ date_from: "2031-03-01", date_to: "2031-03-31", cooling_off_leads: 0 }));
    const overall = buildTiles(figures({ cooling_off_leads: 0 }));

    expect(chosen.map((tile) => [tile.value, tile.hint])).toEqual(overall.map((tile) => [tile.value, tile.hint]));
    expect(chosen.slice(1).map((tile) => tile.hint)).toEqual(["All time", "All time", "All time"]);
  });
});

describe("datesPhrase (the one wording of the chosen days)", () => {
  it("words each of the five forms", () => {
    expect(datesPhrase("2026-12-01", "2026-12-29", "2026-12-29")).toBe("from 1 Dec 2026 to 29 Dec 2026");
    expect(datesPhrase("2026-12-29", "2026-12-29", "2026-12-30")).toBe("on 29 Dec 2026");
    expect(datesPhrase("2026-12-01", undefined, "2026-12-29")).toBe("from 1 Dec 2026 until today");
    expect(datesPhrase("2026-12-29", undefined, "2026-12-29")).toBe("on 29 Dec 2026");
    expect(datesPhrase(undefined, "2026-12-29", "2026-12-29")).toBe("up to 29 Dec 2026");
    expect(datesPhrase(null, null, "2026-12-29")).toBeNull();
  });
});

describe("newInDates and emptyInDates", () => {
  const phrase = "from 1 Dec 2026 to 29 Dec 2026";

  it.each([
    ["campaigns", 0, "No new campaigns created"],
    ["campaigns", 1, "1 new campaign created"],
    ["campaigns", 3, "3 new campaigns created"],
    ["leads", 0, "No new leads added"],
    ["leads", 1, "1 new lead added"],
    ["leads", 120, "120 new leads added"],
    ["emails", 0, "No emails sent"],
    ["emails", 1, "1 email sent"],
    ["emails", 2, "2 emails sent"],
    ["replies", 0, "No replies received"],
    ["replies", 1, "1 reply received"],
    ["replies", 5, "5 replies received"],
  ] as const)("%s with %i reads %s", (kind, count, start) => {
    expect(newInDates(kind, count, phrase)).toBe(`${start} ${phrase}`);
  });

  it("writes the sentence of each empty card", () => {
    expect(emptyInDates("activity", phrase)).toBe(`No emails sent, failed or replied to ${phrase}`);
    expect(emptyInDates("funnel", phrase)).toBe(`No new leads added ${phrase}`);
    expect(emptyInDates("funnelCampaign", phrase)).toBe(`No new leads added to this campaign ${phrase}`);
    expect(emptyInDates("industry", phrase)).toBe(`No emails sent ${phrase}`);
    expect(emptyInDates("sizes", phrase)).toBe(`No leads emailed ${phrase}`);
    expect(emptyInDates("campaigns", phrase)).toBe(`No new campaigns created ${phrase}`);
    expect(emptyInDates("replies", phrase)).toBe(`No replies received ${phrase}`);
  });

  it("adds the sentence to the tiles only when days are chosen", () => {
    const chosen = buildTiles(figures({ date_from: "2026-12-01", date_to: "2026-12-29", new_campaigns: 3 }), "2026-12-29");

    expect(chosen[0].inDates).toBe("3 new campaigns created from 1 Dec 2026 to 29 Dec 2026");
    expect(buildTiles(figures()).every((tile) => tile.inDates === null)).toBe(true);
  });
});

describe("buildTodoChips", () => {
  it("makes a chip only for counts above zero, each with its page", () => {
    expect(buildTodoChips(figures()).map((chip) => [chip.count, chip.label, chip.href])).toEqual([
      [5, "leads to review", "/review"],
      [2, "failed emails", "/outbox?status=failed"],
      [4, "follow-ups due", "/outbox"],
    ]);
  });

  it("is empty when nothing is waiting", () => {
    expect(buildTodoChips(figures({ leads_awaiting_review: 0, failed_sends: 0, follow_ups_due: 0 }))).toEqual([]);
  });
});

describe("replyRows", () => {
  it("lists all nine categories in their fixed order, zero included", () => {
    const rows = replyRows(figures({ replies: [{ category: "unsubscribe", count: 4 }] }));
    expect(rows.map((row) => row.category)).toEqual([
      "interested",
      "not_now",
      "not_interested",
      "out_of_office",
      "wrong_person",
      "unsubscribe",
      "unclear",
      "unclassified",
      "other",
    ]);
    expect(rows.map((row) => row.count)).toEqual([0, 0, 0, 0, 0, 4, 0, 0, 0]);
  });
});

describe("chart and address helpers", () => {
  it("counts leads in words", () => {
    expect([leadCount(1), leadCount(1200)]).toEqual(["1 lead", "1,200 leads"]);
  });

  it("names the emails of a sequence", () => {
    expect([stepLabel("first_email"), stepLabel("follow_up_2")]).toEqual(["Initial email", "Follow-up 2"]);
  });

  it("writes the open campaign and lead into the address", () => {
    expect(dashboardHref({})).toBe("/dashboard");
    expect(dashboardHref({ page: 2, campaign: "c1", lead: "p1" })).toBe("/dashboard?page=2&campaign=c1&lead=p1");
    expect(dashboardHref({ lead: "p1" })).toBe("/dashboard");
    expect(dashboardHref({ reply: "not_now", replyCampaign: "c1", replyLead: "p1" })).toBe(
      "/dashboard?reply=not_now&replyCampaign=c1&replyLead=p1",
    );
    // The open campaign and the reply category are kept side by side.
    expect(dashboardHref({ campaign: "c1", reply: "not_now" })).toBe("/dashboard?campaign=c1&reply=not_now");
  });
});

describe("labels and totals", () => {
  it("words the subtitle for the scope", () => {
    expect(dashboardSubtitle("own")).toBe("Your activity across your campaigns");
    expect(dashboardSubtitle("team")).toBe("Team activity across all campaigns");
  });

  it("names reply categories and falls back to the raw value", () => {
    expect(replyLabel("out_of_office")).toBe("Out of office");
    expect(replyLabel("something_new")).toBe("something_new");
  });

  it("sums the replies", () => {
    expect(totalReplies(figures())).toBe(3);
    expect(totalReplies(figures({ replies: [] }))).toBe(0);
  });
});

describe("the bell", () => {
  it("adds the unread count to the accessible name", () => {
    expect(bellLabel(0)).toBe("Notifications");
    expect(bellLabel(3)).toBe("Notifications, 3 unread");
  });

  it("caps the badge at 99+", () => {
    expect(badgeText(7)).toBe("7");
    expect(badgeText(99)).toBe("99");
    expect(badgeText(100)).toBe("99+");
  });
});

describe("describeDashboardFailure", () => {
  it("uses fixed plain texts without server detail", () => {
    expect(describeDashboardFailure(undefined)).toMatch(/cannot reach the server/i);
    expect(describeDashboardFailure(403)).toMatch(/not allowed/i);
    expect(describeDashboardFailure(500)).toMatch(/something went wrong/i);
  });
});

describe("activityTipLines (the email activity tooltip, T-737)", () => {
  const point = { leads_approached: 20, sent: 10, follow_ups: 2, failed: 10, opened: 0, replies: 0 };

  it("lists the counts in order, with the first emails and follow-ups inside Sent", () => {
    expect(activityTipLines(point)).toEqual([
      "Leads approached: 20",
      "Sent: 10 (8 first emails, 2 follow-ups)",
      "Failed: 10",
      "Opened: 0",
      "Replies: 0",
    ]);
  });

  it("shows Opened between Failed and Replies, even when it is higher than Sent (T-769)", () => {
    const lines = activityTipLines({ ...point, sent: 0, follow_ups: 0, opened: 2 });
    expect(lines.slice(1)).toEqual(["Sent: 0", "Failed: 10", "Opened: 2", "Replies: 0"]);
  });

  it("uses singular words, and shows only Sent: 0 when nothing was sent", () => {
    expect(activityTipLines({ ...point, sent: 2, follow_ups: 1 })[1]).toBe("Sent: 2 (1 first email, 1 follow-up)");
    expect(activityTipLines({ ...point, sent: 0, follow_ups: 0 })[1]).toBe("Sent: 0");
  });
});

describe("the campaign email progress wording (T-738)", () => {
  it("names the steps for any number of follow-ups", () => {
    expect(progressStepName("first_email")).toBe("First email");
    expect(progressStepName("follow_up_1")).toBe("Follow-up 1");
    expect(progressStepName("follow_up_7")).toBe("Follow-up 7");
    expect(progressStepName("reply")).toBe("Reply");
  });

  it("words each state with its date, scheduled time or reason", () => {
    const at = "2026-12-28T06:10:00Z";
    expect(progressText({ step: "first_email", state: "sent", at })).toBe("First email: sent 28 Dec 2026, 11:40 AM IST");
    // T-769: an opened email names both times.
    expect(
      progressText({ step: "first_email", state: "sent", at: "2026-12-31T05:14:00Z", opened_at: "2026-12-31T05:32:00Z" }),
    ).toBe("First email: sent 31 Dec 2026, 10:44 AM IST, opened 31 Dec 2026, 11:02 AM IST");
    expect(progressText({ step: "follow_up_1", state: "waiting", at: "2026-12-31T06:10:00Z" })).toBe(
      "Follow-up 1: scheduled for 31 Dec 2026",
    );
    expect(progressText({ step: "follow_up_1", state: "waiting", reason: "Waiting for review and approval" })).toBe(
      "Follow-up 1: waiting (waiting for review and approval)",
    );
    expect(progressText({ step: "follow_up_2", state: "stopped", reason: "Lead replied" })).toBe(
      "Follow-up 2: stopped, lead replied",
    );
    expect(progressText({ step: "first_email", state: "failed", reason: "No retries left" })).toBe(
      "First email: failed, no retries left",
    );
    expect(progressText({ step: "reply", state: "replied", at })).toBe("Reply: received 28 Dec 2026, 11:40 AM IST");
  });

  it("writes the other counts under a bar, only the ones above zero", () => {
    expect(otherCounts({ failed: 3, waiting: 1, stopped: 2 })).toBe("3 failed, 1 waiting, 2 stopped");
    expect(otherCounts({ failed: 0, waiting: 2, stopped: 0 })).toBe("2 waiting");
    expect(otherCounts({ failed: 0, waiting: 0, stopped: 0 })).toBe("");
  });
});
