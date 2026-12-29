"use client";

/**
 * The details of one campaign under the charts: cards, email progress, lead list and lead emails (T-691, T-738).
 *
 * Needed so a bar on the dashboard can be followed down to the people behind it. The open campaign
 * and lead live in the address, so reload and browser Back work; the parent owns that.
 */
import { useEffect, useRef } from "react";

import CampaignLeads from "@/components/dashboard/CampaignLeads";
import EmailProgress from "@/components/dashboard/EmailProgress";
import LeadSteps from "@/components/dashboard/LeadSteps";
import DashboardIcon, { type DashboardIconKey } from "@/components/dashboard/DashboardIcons";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import StatCard from "@/components/ui/StatCard";
import { getDashboardCampaignNotificationsDashboardCampaignsCampaignIdGet } from "@/lib/dashboard/api";
import { testSendNote } from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";

const CARDS: readonly {
  key: "total_leads" | "sent" | "replied" | "not_replied";
  label: string;
  icon: DashboardIconKey;
  tone: "info" | "ok" | "warn" | "accent";
}[] = [
  { key: "total_leads", label: "Total leads", icon: "total_leads", tone: "accent" },
  { key: "sent", label: "Leads sent", icon: "emails_sent", tone: "info" },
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
}: Readonly<{
  campaignId: string;
  leadId?: string;
  version: number;
  onBack: () => void;
  onLead: (personId: string | undefined) => void;
}>) {
  const { data, error, loading, reload } = useDashboardLoaded(`campaign:${campaignId}:${version}`, () =>
    getDashboardCampaignNotificationsDashboardCampaignsCampaignIdGet({ path: { campaign_id: campaignId } }),
  );
  const panel = useRef<HTMLElement>(null);
  const loaded = data !== null;
  // Scroll the panel to the top of the view when it opens, and again once its content is in.
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: "start" });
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
          <div className="dash-grid dash-grid-four">
            {CARDS.map((card) => (
              <StatCard
                key={card.key}
                label={card.label}
                value={data[card.key]}
                hint={card.key === "sent" && data.test_sends > 0 ? testSendNote(data.test_sends) : "Now"}
                icon={<DashboardIcon name={card.icon} />}
                tone={card.tone}
              />
            ))}
          </div>
          {unsent && <p className="dash-note dash-unsent">{unsent}</p>}
          <div className="dash-detail-body">
            <EmailProgress campaignId={campaignId} version={version} />
            <CampaignLeads campaignId={campaignId} selected={leadId} version={version} onSelect={onLead} />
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
