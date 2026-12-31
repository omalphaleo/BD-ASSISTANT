"use client";

/**
 * The details of one campaign under the charts: cards, email progress, lead list and lead emails (T-691, T-738).
 *
 * Needed so a bar on the dashboard can be followed down to the people behind it. The open campaign
 * and lead live in the address, so reload and browser Back work; the parent owns that.
 */
import { useEffect, useRef } from "react";

import CampaignLeads, { type LeadListState } from "@/components/dashboard/CampaignLeads";
import EmailProgress from "@/components/dashboard/EmailProgress";
import LeadSteps from "@/components/dashboard/LeadSteps";
import DashboardIcon, { type DashboardIconKey } from "@/components/dashboard/DashboardIcons";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import StatCard from "@/components/ui/StatCard";
import { getDashboardCampaignNotificationsDashboardCampaignsCampaignIdGet } from "@/lib/dashboard/api";
import {
  dashboardHref,
  openedListHref,
  repliedListHref,
  testSendNote,
  type DashboardLocation,
} from "@/lib/dashboard/dashboard";
import { hasReturnScroll, restoreDashboardScroll } from "@/lib/dashboard/return-scroll";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";

const CARDS: readonly {
  key: "total_leads" | "sent" | "opened" | "replied" | "not_replied";
  label: string;
  icon: DashboardIconKey;
  tone: "info" | "ok" | "warn" | "accent";
}[] = [
  { key: "total_leads", label: "Total leads", icon: "total_leads", tone: "accent" },
  { key: "sent", label: "Leads sent", icon: "emails_sent", tone: "info" },
  // T-769: leads who opened at least one email of this campaign, replied or not.
  { key: "opened", label: "Opened", icon: "opened", tone: "warn" },
  { key: "replied", label: "Replied", icon: "replies_received", tone: "ok" },
  { key: "not_replied", label: "Not replied", icon: "follow_ups_due", tone: "warn" },
];

/** Renders the panel for `campaignId`; `version` changes when Refresh is pressed. */
export default function CampaignDetails({
  campaignId,
  leadId,
  version,
  onBack,
  onLead,
  here,
  list,
  onList,
  canOpenReplies,
}: Readonly<{
  campaignId: string;
  leadId?: string;
  version: number;
  onBack: () => void;
  onLead: (personId: string | undefined) => void;
  /** The dashboard address as it is now (dates, campaign, list state), for links and Back (T-751). */
  here: DashboardLocation;
  list: LeadListState;
  onList: (next: LeadListState) => void;
  /** False when this user may not open replies: the Replied badge is then plain text. */
  canOpenReplies: boolean;
}>) {
  const { data, error, loading, reload } = useDashboardLoaded(`campaign:${campaignId}:${version}`, () =>
    getDashboardCampaignNotificationsDashboardCampaignsCampaignIdGet({ path: { campaign_id: campaignId } }),
  );
  const panel = useRef<HTMLElement>(null);
  const loaded = data !== null;
  // Scroll the panel to the top of the view when it opens, and again once its content is in.
  // T-751: coming Back from a reply the saved scroll position is restored instead (the leads
  // list finishes it once its rows are in).
  useEffect(() => {
    if (hasReturnScroll()) restoreDashboardScroll(panel.current, false);
    else panel.current?.scrollIntoView?.({ block: "start" });
  }, [campaignId, loaded]);
  // The leads that got no email, named only when there are any.
  const unsent = data
    ? [
        data.failed > 0 && `${data.failed.toLocaleString("en-US")} failed`,
        data.not_sent > 0 && `${data.not_sent.toLocaleString("en-US")} not sent yet`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <section className="card dash-card dash-detail" ref={panel} aria-label="Campaign details">
      <div className="dash-detail-head">
        <button type="button" className="dash-back" onClick={onBack} aria-label="Back to all campaigns">
          <DashboardIcon name="back" />
        </button>
        <h2>{data?.name ?? "Campaign"}</h2>
        <p className="dash-note">Campaign insights and lead details · Now</p>
      </div>
      {loading && <Skeleton lines={5} label="Loading the campaign…" />}
      {error && !loading && <ErrorState title="Couldn't load this campaign" message={error} onRetry={reload} />}
      {data && (
        <>
          <div className="dash-grid dash-grid-five">
            {CARDS.map((card) => (
              <StatCard
                key={card.key}
                label={card.label}
                value={data[card.key] ?? 0}
                hint={card.key === "sent" && data.test_sends > 0 ? testSendNote(data.test_sends) : "Now"}
                // T-751: the Replied card shows the Replied leads of the list (test replies included).
                // T-769: the Opened card does the same for Opened; with none it is not a link.
                href={
                  card.key === "replied" && data.replied > 0
                    ? repliedListHref(here)
                    : card.key === "opened" && (data.opened ?? 0) > 0
                      ? openedListHref(here)
                      : undefined
                }
                icon={<DashboardIcon name={card.icon} />}
                tone={card.tone}
              />
            ))}
          </div>
          {unsent && <p className="dash-note dash-unsent">{unsent}</p>}
          <div className="dash-detail-body">
            <EmailProgress campaignId={campaignId} version={version} repliedHref={repliedListHref(here)} />
            <CampaignLeads
              campaignId={campaignId}
              selected={leadId}
              version={version}
              onSelect={onLead}
              list={list}
              onList={onList}
              backHref={dashboardHref(here)}
              canOpenReplies={canOpenReplies}
            />
          </div>
          {leadId && (
            <LeadSteps
              key={leadId}
              campaignId={campaignId}
              personId={leadId}
              version={version}
              onClose={() => onLead(undefined)}
            />
          )}
        </>
      )}
    </section>
  );
}
