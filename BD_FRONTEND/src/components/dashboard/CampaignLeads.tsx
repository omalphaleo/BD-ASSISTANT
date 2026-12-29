"use client";

/**
 * The lead list of the open campaign: name, company, email progress, email status, last activity (T-691, T-738).
 *
 * Needed so someone can find a lead by name or company, filter by status and open their emails.
 * Search, filter and paging are done by the server.
 */
import Link from "next/link";
import { useEffect, useState } from "react";

import EmailProgressDots, { StateCircle } from "@/components/dashboard/EmailProgressDots";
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
import { EMAIL_STATE_LABELS, LEAD_STATUS_LABELS } from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";
import { formatWhen } from "@/lib/outbox/outbox";

const PAGE_SIZE = 10;
const SEARCH_DELAY_MS = 300;
const TONES = { replied: "success", not_replied: "info", failed: "danger", not_sent: "warning" } as const;

/** Renders search, filter and the table; `version` changes when Refresh is pressed. */
export default function CampaignLeads({
  campaignId,
  selected,
  version,
  onSelect,
}: Readonly<{
  campaignId: string;
  selected?: string;
  version: number;
  onSelect: (personId: string) => void;
}>) {
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<DashboardLeadStatus | "">("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const { data, error, loading, reload } = useDashboardLoaded(
    `leads:${campaignId}:${search}:${status}:${page}:${version}`,
    () =>
      listDashboardLeadsNotificationsDashboardCampaignsCampaignIdLeadsGet({
        path: { campaign_id: campaignId },
        query: {
          search: search || undefined,
          status: status || undefined,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        },
      }),
  );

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
      cell: (row) => <EmailProgressDots steps={row.progress ?? []} />,
    },
    {
      key: "status",
      header: "Email status",
      cell: (row) => (
        <>
          <Badge tone={TONES[row.status]}>
            {LEAD_STATUS_LABELS[row.status]}
            {row.test_send ? " (test)" : ""}
          </Badge>
          {row.reason && <span className="dash-reason">{row.reason}</span>}
        </>
      ),
    },
    {
      key: "activity",
      header: "Last activity",
      cell: (row) => (row.last_activity ? formatWhen(row.last_activity) : "—"),
    },
  ];

  return (
    <div className="card dash-inner dash-lead-list">
      <div className="dash-list-head">
        <h3>Leads List</h3>
        <div className="dash-filters">
          <SearchField
            label="Search leads"
            hideLabel
            placeholder="Search leads…"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setPage(1);
            }}
          />
          <Select
            label="Email status"
            hideLabel
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as DashboardLeadStatus | "");
              setPage(1);
            }}
          >
            <option value="">All status</option>
            {(Object.keys(LEAD_STATUS_LABELS) as DashboardLeadStatus[]).map((key) => (
              <option key={key} value={key}>
                {LEAD_STATUS_LABELS[key]}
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
            onPageChange: setPage,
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
