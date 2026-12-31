"use client";

/**
 * The lead list of the open campaign: name, company, email progress, email status, last activity (T-691, T-738).
 *
 * Needed so someone can find a lead by name or company, filter by status and open their emails.
 * Search, filter and paging are done by the server.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import EmailProgressDots, { StateCircle, type ReplyLink } from "@/components/dashboard/EmailProgressDots";
import Badge from "@/components/ui/Badge";
import DataTable, { type Column } from "@/components/ui/DataTable";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import SearchField from "@/components/ui/SearchField";
import Select from "@/components/ui/Select";
import {
  listDashboardLeadsNotificationsDashboardCampaignsCampaignIdLeadsGet,
  type DashboardLeadItem,
  type DashboardLeadStatus,
} from "@/lib/dashboard/api";
import {
  EMAIL_STATE_LABELS,
  LEADS_LIST_ID,
  LEAD_FILTER_LABELS,
  LEAD_STATUS_LABELS,
  type LeadFilter,
  readReplyLabel,
  replyHref,
} from "@/lib/dashboard/dashboard";
import { restoreDashboardScroll, rememberDashboardScroll } from "@/lib/dashboard/return-scroll";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";
import { formatWhen } from "@/lib/outbox/outbox";

const PAGE_SIZE = 10;
const SEARCH_DELAY_MS = 300;
const TONES = { replied: "success", not_replied: "info", failed: "danger", not_sent: "warning" } as const;

/** The list's own state, kept in the address by the parent (T-751) so Back restores it. */
export type LeadListState = Readonly<{ status?: LeadFilter; search?: string; page?: number }>;

/**
 * Renders search, filter and the table; `version` changes when Refresh is pressed.
 * T-751: status, search and page come from the address (`list`) and are written back with
 * `onList`; `backHref` is where the reply page's back link returns; without `canOpenReplies` the
 * Replied badge stays plain text.
 */
export default function CampaignLeads({
  campaignId,
  selected,
  version,
  onSelect,
  list,
  onList,
  backHref,
  canOpenReplies,
}: Readonly<{
  campaignId: string;
  selected?: string;
  version: number;
  onSelect: (personId: string) => void;
  list: LeadListState;
  onList: (next: LeadListState) => void;
  backHref: string;
  canOpenReplies: boolean;
}>) {
  const status: LeadFilter | "" = list.status ?? "";
  const search = list.search ?? "";
  const page = list.page ?? 1;
  const [typed, setTyped] = useState(search);
  const [shownSearch, setShownSearch] = useState(search);
  const card = useRef<HTMLDivElement>(null);

  // The typed text goes to the address after a short pause; a change of the address from outside
  // (the Replied card, Back) shows in the box.
  if (shownSearch !== search) {
    setShownSearch(search);
    setTyped(search);
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = typed.trim();
      if (next !== search) onList({ status: list.status, search: next || undefined, page: 1 });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new typed text starts a change
  }, [typed]);

  const { data, error, loading, reload } = useDashboardLoaded(
    `leads:${campaignId}:${search}:${status}:${page}:${version}`,
    () =>
      listDashboardLeadsNotificationsDashboardCampaignsCampaignIdLeadsGet({
        path: { campaign_id: campaignId },
        query: {
          search: search || undefined,
          // "Opened" is not a status: it asks for leads with an opened email, replied or not (T-769).
          status: status && status !== "opened" ? (status as DashboardLeadStatus) : undefined,
          opened: status === "opened" ? true : undefined,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        },
      }),
  );

  // Coming back from a reply: the list is in, so the saved scroll position can be restored now.
  useEffect(() => {
    if (data) restoreDashboardScroll(card.current, true);
  }, [data]);

  /** The Replied circle and badge open the newest reply in the Inbox (not for other statuses). */
  const replyLinkOf = (row: DashboardLeadItem): ReplyLink | undefined =>
    canOpenReplies && row.status === "replied" && row.reply_id
      ? {
          href: replyHref(row.reply_id, backHref),
          name: row.name,
          onOpen: () => rememberDashboardScroll(card.current),
        }
      : undefined;

  const columns: Column<DashboardLeadItem>[] = [
    {
      key: "name",
      header: "Lead name",
      cell: (row) => (
        <button
          type="button"
          className="dash-link"
          aria-pressed={row.person_id === selected}
          onClick={() => onSelect(row.person_id)}
        >
          {row.name}
        </button>
      ),
    },
    { key: "company", header: "Company", cell: (row) => row.company_name ?? "—" },
    {
      key: "progress",
      header: "Email progress",
      cell: (row) => <EmailProgressDots steps={row.progress ?? []} reply={replyLinkOf(row)} />,
    },
    {
      key: "status",
      header: "Email status",
      cell: (row) => {
        const badge = (
          <Badge tone={TONES[row.status]}>
            {LEAD_STATUS_LABELS[row.status]}
            {row.test_send ? " (test)" : ""}
          </Badge>
        );
        const link = replyLinkOf(row);
        return (
          <>
            {link ? (
              <Link
                href={link.href}
                className="dash-reply-link"
                aria-label={readReplyLabel(link.name)}
                onClick={(event) => {
                  if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)) link.onOpen();
                }}
              >
                {badge}
              </Link>
            ) : (
              badge
            )}
            {row.reason && <span className="dash-reason">{row.reason}</span>}
          </>
        );
      },
    },
    {
      key: "activity",
      header: "Last activity",
      cell: (row) => (row.last_activity ? formatWhen(row.last_activity) : "—"),
    },
  ];

  return (
    <div className="card dash-inner dash-lead-list" id={LEADS_LIST_ID} ref={card}>
      <div className="dash-list-head">
        <h3>Leads List</h3>
        <div className="dash-filters">
          <SearchField
            label="Search leads"
            hideLabel
            placeholder="Search leads…"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Select
            label="Email status"
            hideLabel
            value={status}
            onChange={(event) =>
              onList({ status: (event.target.value as LeadFilter | "") || undefined, search: list.search, page: 1 })
            }
          >
            <option value="">All status</option>
            {(Object.keys(LEAD_FILTER_LABELS) as LeadFilter[]).map((key) => (
              <option key={key} value={key}>
                {LEAD_FILTER_LABELS[key]}
              </option>
            ))}
          </Select>
          <Link href={`/campaigns/${campaignId}`}>View campaign →</Link>
        </div>
      </div>
      {error && !loading ? (
        <ErrorState title="Couldn't load leads" message={error} onRetry={reload} />
      ) : (
        <DataTable
          caption="Leads of the campaign"
          columns={columns}
          rows={data?.items ?? []}
          rowId={(row) => row.person_id}
          loading={loading}
          noun={["lead", "leads"]}
          hideCount
          empty={
            search || status ? (
              <EmptyState title="No matching leads" description="Change the search or the status filter." />
            ) : (
              <EmptyState title="No leads" description="This campaign has no leads." />
            )
          }
          pagination={{
            page,
            pageSize: PAGE_SIZE,
            total: data?.total ?? 0,
            onPageChange: (next) => onList({ status: list.status, search: list.search, page: next }),
            variant: "numbered",
          }}
        />
      )}
      <ul className="dash-state-legend" aria-label="What the circles mean">
        {(Object.keys(EMAIL_STATE_LABELS) as (keyof typeof EMAIL_STATE_LABELS)[]).map((state) => (
          <li key={state}>
            <StateCircle state={state} small />
            {EMAIL_STATE_LABELS[state]}
          </li>
        ))}
      </ul>
    </div>
  );
}
