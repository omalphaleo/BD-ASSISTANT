"use client";

/**
 * The dashboard: headline cards, campaign status, industries, campaign results and drill-down (T-691).
 *
 * Needed so a rep starts the day on their own figures and an admin sees team totals. The server
 * decides the scope and counts every figure; this screen only shows what it returns. The one date
 * range for every card, the open campaign and the open lead live in the address, so reload and Back
 * work. While a new range loads, the old figures stay, dimmed.
 * Refresh reloads everything (no polling) and keeps the old figures visible meanwhile. A failed
 * load shows an error with Retry, never zeros. The test-mode banner reads the real sending setting.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

import CampaignDetails from "@/components/dashboard/CampaignDetails";
import type { LeadListState } from "@/components/dashboard/CampaignLeads";
import CampaignPerformance from "@/components/dashboard/CampaignPerformance";
import CompanySizes from "@/components/dashboard/CompanySizes";
import DashboardIcon from "@/components/dashboard/DashboardIcons";
import DateRangeFields from "@/components/dashboard/DateRangeFields";
import EmailActivity from "@/components/dashboard/EmailActivity";
import IndustryEmails from "@/components/dashboard/IndustryEmails";
import LeadFunnel from "@/components/dashboard/LeadFunnel";
import ReplyCategories from "@/components/dashboard/ReplyCategories";
import ReplyPanel from "@/components/dashboard/ReplyPanel";
import ReplyPlaceholder from "@/components/dashboard/ReplyPlaceholder";
import StatusDonut from "@/components/dashboard/StatusDonut";
import TodoChips from "@/components/dashboard/TodoChips";
import Button from "@/components/ui/Button";
import ErrorState from "@/components/ui/ErrorState";
import PageContainer from "@/components/ui/PageContainer";
import PageHeader from "@/components/ui/PageHeader";
import Skeleton from "@/components/ui/Skeleton";
import StatCard from "@/components/ui/StatCard";
import TestModeBanner from "@/components/ui/TestModeBanner";
import { getDashboardNotificationsDashboardGet } from "@/lib/dashboard/api";
import {
  buildTiles,
  buildTodoChips,
  canOpenReplies,
  dashboardHref,
  dashboardSubtitle,
  dateQuery,
  datesPhrase,
  totalReplies,
  type DashboardLocation,
  type Tile,
} from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";
import { useUnitWidth } from "@/lib/dashboard/use-unit-width";
import { formatWhen } from "@/lib/outbox/outbox";
import { useRealSendingEnabled } from "@/lib/use-sending-mode";
import { useOptionalCurrentUser } from "@/lib/auth-context";

/** The tint of each main card's icon (existing status tokens, see `.stat-icon` in globals.css). */
const TILE_TONES = {
  total_campaigns: "info",
  total_leads: "accent",
  emails_sent: "info",
  replies_received: "ok",
} as const;

// Top row widths in `--u` pixels: below these a side card would be narrower than 360.
const THREE_ACROSS_WIDTH = 4 * 360 + 2 * 16;
const TWO_ACROSS_WIDTH = 2 * 360 + 16;

/** How the three top cards fit `width`; 0 (not measured yet) counts as wide. */
function overviewLayout(width: number): "wide" | "pair" | "stack" {
  if (width === 0 || width >= THREE_ACROSS_WIDTH) return "wide";
  return width >= TWO_ACROSS_WIDTH ? "pair" : "stack";
}

/** The four main cards. */
function Tiles({ tiles }: Readonly<{ tiles: Tile[] }>) {
  return (
    <div className="dash-grid dash-grid-four dash-main">
      {tiles.map((tile) => (
        <StatCard
          key={tile.key}
          label={tile.label}
          value={tile.value}
          hint={
            <>
              {tile.hint}
              {/* With days chosen: what happened in them (the number above stays overall). */}
              {tile.inDates && <span className="dash-tile-dates">{tile.inDates}</span>}
            </>
          }
          href={tile.href}
          icon={<DashboardIcon name={tile.key} />}
          tone={TILE_TONES[tile.key]}
        />
      ))}
    </div>
  );
}

/** Loads the figures and lays out the page for the view the address asks for. */
export default function Dashboard({
  from,
  to,
  campaign,
  lead,
  reply,
  replyCampaign,
  replyLead,
  leadStatus,
  leadSearch,
  leadPage,
}: Readonly<DashboardLocation>) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const dates = { from, to };
  const { data, error, loading, refreshing, stale, reload } = useDashboardLoaded(
    `dashboard:${from}:${to}`,
    () => getDashboardNotificationsDashboardGet({ query: dateQuery(dates) }),
    dates,
  );
  const realSending = useRealSendingEnabled();
  const [overview, setOverview] = useState<HTMLDivElement | null>(null);
  const overviewWidth = useUnitWidth(overview);
  const banner = <TestModeBanner testMode={realSending === null ? null : !realSending} />;
  // Display only: without a signed-in user (or without access) the Replied badge stays plain text.
  const role = useOptionalCurrentUser()?.role ?? "";
  const here: DashboardLocation = {
    from,
    to,
    campaign,
    lead,
    reply,
    replyCampaign,
    replyLead,
    leadStatus,
    leadSearch,
    leadPage,
  };
  const go = (next: DashboardLocation) => router.push(dashboardHref(next), { scroll: false });
  // Search, status and page of the Leads List replace the address (no new history entry per key).
  const changeList = (list: LeadListState) =>
    router.replace(dashboardHref({ ...here, leadStatus: list.status, leadSearch: list.search, leadPage: list.page }), {
      scroll: false,
    });
  // The cards reload in place; `version` makes the chart and the details below reload too.
  const refresh = () => {
    reload();
    setVersion((value) => value + 1);
  };

  if (loading) {
    return (
      <PageContainer width="wide">
        <div className="dash-page">
          <PageHeader title="Dashboard" />
          {banner}
          <div className="dash-grid dash-grid-four" aria-busy="true">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} lines={3} label={index === 0 ? "Loading the dashboard…" : ""} />
            ))}
          </div>
        </div>
      </PageContainer>
    );
  }
  if (error || !data) {
    return (
      <PageContainer width="wide">
        <div className="dash-page">
          <PageHeader title="Dashboard" />
          {banner}
          <ErrorState title="Couldn't load dashboard data" message={error ?? undefined} onRetry={reload} />
        </div>
      </PageContainer>
    );
  }

  // The days of the figures on screen, which lag the fields while a new range loads.
  const phrase = datesPhrase(data.date_from, data.date_to);
  // The same as the All time button at the top: both ends cleared.
  const showAllTime = () => go({ ...here, from: undefined, to: undefined });
  const newCampaigns = phrase ? buildTiles(data)[0].inDates : null;

  // The reply leads show only for a category named in the address, and only while there are replies.
  const shownReply = totalReplies(data) > 0 ? reply : undefined;
  const closeReplies = () => go({ ...here, reply: undefined, replyCampaign: undefined, replyLead: undefined });

  return (
    <PageContainer width="wide">
      <div className="dash-page" data-stale={stale} aria-busy={stale}>
        <PageHeader
          title="Dashboard"
          description={dashboardSubtitle(data.scope)}
          actions={
            <div className="dash-actions">
              <span className="dash-updated">Updated {formatWhen(data.as_of)}</span>
              <DateRangeFields from={from} to={to} onChange={(next) => go({ ...here, from: next.from, to: next.to })} />
              <Button variant="secondary" loading={refreshing} disabled={refreshing} onClick={refresh}>
                <DashboardIcon name="refresh" size={16} />
                Refresh
              </Button>
            </div>
          }
        />
        {banner}
        <Tiles tiles={buildTiles(data)} />
        <TodoChips chips={buildTodoChips(data)} />

        {/* 1 : 2 : 1; when a side card would be too narrow, one card per line in this order. */}
        <div ref={setOverview} className="dash-overview" data-layout={overviewLayout(overviewWidth)}>
          <StatusDonut groups={data.campaign_groups} total={data.total_campaigns} inDates={newCampaigns} />
          <EmailActivity version={version} dates={dates} onAllTime={showAllTime} />
          <LeadFunnel version={version} dates={dates} onAllTime={showAllTime} />
        </div>
        <div className="dash-halves">
          <IndustryEmails industries={data.industries} testMode={data.test_mode} phrase={phrase} onAllTime={showAllTime} />
          <CompanySizes sizes={data.company_sizes} testMode={data.test_mode} phrase={phrase} onAllTime={showAllTime} />
        </div>
        <CampaignPerformance
          selected={campaign}
          dates={dates}
          version={version}
          onSelect={(id) =>
            go({ ...here, campaign: id, lead: undefined, leadStatus: undefined, leadSearch: undefined, leadPage: undefined })
          }
          onAllTime={showAllTime}
        />

        {campaign && (
          <CampaignDetails
            key={campaign}
            campaignId={campaign}
            leadId={lead}
            version={version}
            onBack={() =>
              go({ ...here, campaign: undefined, lead: undefined, leadStatus: undefined, leadSearch: undefined, leadPage: undefined })
            }
            onLead={(personId) => go({ ...here, lead: personId })}
            here={here}
            list={{ status: leadStatus, search: leadSearch, page: leadPage }}
            onList={changeList}
            canOpenReplies={canOpenReplies(role)}
          />
        )}

        <div className="dash-pair">
          <ReplyCategories
            data={data}
            selected={shownReply}
            onAllTime={showAllTime}
            // Clicking the open category again hides its leads.
            onSelect={(category) =>
              category === shownReply
                ? closeReplies()
                : go({ ...here, reply: category, replyCampaign: undefined, replyLead: undefined })
            }
          />
          {shownReply ? (
            <ReplyPanel
              key={shownReply}
              category={shownReply}
              dates={dates}
              campaignId={replyCampaign}
              leadId={replyLead}
              version={version}
              onClose={closeReplies}
              onLead={(next) =>
                go({ ...here, reply: shownReply, replyCampaign: next?.campaignId, replyLead: next?.personId })
              }
            />
          ) : (
            <ReplyPlaceholder />
          )}
        </div>
      </div>
    </PageContainer>
  );
}
