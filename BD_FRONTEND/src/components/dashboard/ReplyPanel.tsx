"use client";

/**
 * The replies of one category: who wrote, in which campaign, when and how it starts (T-697).
 *
 * Needed so a row on "Replies by category" can be followed to the replies themselves. It sits
 * beside that chart once a category is clicked. The chosen category and lead live
 * in the address, so reload and Back work; the parent owns that. Search, paging and access are
 * decided by the server. The preview is shown as plain text, on two lines at most (T-705).
 */
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import DashboardIcon from "@/components/dashboard/DashboardIcons";
import LeadSteps from "@/components/dashboard/LeadSteps";
import Button from "@/components/ui/Button";
import DataTable, { type Column } from "@/components/ui/DataTable";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import SearchField from "@/components/ui/SearchField";
import Tooltip from "@/components/ui/Tooltip";
import {
  listDashboardRepliesNotificationsDashboardRepliesGet,
  type DashboardReplyItem,
  type ReplyCategory,
} from "@/lib/dashboard/api";
import { categoryTextClass } from "@/lib/replies/replies";
import { dateQuery, datesPhrase, leadCount, replyCount, replyLabel, type DashboardDates } from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";
import { formatWhen } from "@/lib/outbox/outbox";

// Few rows, so the card stays close to the height of the chart beside it.
const PAGE_SIZE = 5;
const SEARCH_DELAY_MS = 300;

/**
 * The preview on two lines at most; the tooltip and tab stop exist only while it is cut off.
 * (The shared TruncatedText is for one line.)
 */
function ReplyPreview({ text, category }: Readonly<{ text: string; category: string }>) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setCut(element.scrollHeight > element.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  return (
    <Tooltip text={text} disabled={!cut}>
      <span ref={ref} className={`dash-preview ${categoryTextClass(category)}`.trim()} tabIndex={cut ? 0 : undefined}>
        {text}
      </span>
    </Tooltip>
  );
}

/** Renders the panel for `category`; `version` changes when Refresh is pressed. */
export default function ReplyPanel({
  category,
  dates,
  campaignId,
  leadId,
  version,
  onClose,
  onLead,
}: Readonly<{
  category: ReplyCategory;
  dates: DashboardDates;
  campaignId?: string;
  leadId?: string;
  version: number;
  onClose: () => void;
  onLead: (lead: { campaignId: string; personId: string } | undefined) => void;
}>) {
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  // The page number belongs to the range it was chosen in.
  const range = `${dates.from}:${dates.to}`;
  const [paged, setPaged] = useState({ range, page: 1 });
  const page = paged.range === range ? paged.page : 1;
  const setPage = (next: number) => setPaged({ range, page: next });

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const { data, error, loading, reload, stale, dates: shown } = useDashboardLoaded(
    `replies:${category}:${search}:${page}:${range}:${version}`,
    () =>
      listDashboardRepliesNotificationsDashboardRepliesGet({
        query: {
          category,
          search: search || undefined,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
          ...dateQuery(dates),
        },
      }),
    dates,
  );
  const shownRange = datesPhrase(shown.from, shown.to);

  const columns: Column<DashboardReplyItem>[] = [
    {
      key: "name",
      header: "Lead name",
      cell: (row) => (
        <button
          type="button"
          className="dash-link"
          aria-pressed={row.person_id === leadId && row.campaign_id === campaignId}
          onClick={() => onLead({ campaignId: row.campaign_id, personId: row.person_id })}
        >
          {row.name}
        </button>
      ),
    },
    { key: "company", header: "Company", cell: (row) => row.company_name ?? "—" },
    { key: "campaign", header: "Campaign", cell: (row) => row.campaign_name },
    { key: "date", header: "Reply date", cell: (row) => formatWhen(row.received_at) },
    { key: "preview", header: "Reply", cell: (row) => <ReplyPreview text={row.preview || "—"} category={category} /> },
    {
      key: "open",
      header: "Full reply",
      cell: (row) => (
        <Link className="dash-open-reply" href={`/replies/${row.reply_id}`}>
          Open in Inbox
          <DashboardIcon name="external" size={14} />
        </Link>
      ),
    },
  ];

  return (
    <section
      className="card dash-card dash-reply-card dash-detail"
      aria-label="Replies of one category"
      data-stale={stale}
    >
      <div className="dash-band dash-list-head">
        <div className="dash-band-title">
          <span className="dash-category-icon" data-category={category}>
            <DashboardIcon name={category} size={32} />
          </span>
          <div>
            <h2>{replyLabel(category)}</h2>
            {data && (
              <p className="dash-note">
                {`${replyCount(data.category_replies)} from ${leadCount(data.category_leads)}${shownRange ? ` · ${shownRange}` : ""}`}
              </p>
            )}
          </div>
        </div>
        <div className="dash-filters">
          <SearchField
            label="Search replies"
            hideLabel
            placeholder="Search leads…"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setPage(1);
            }}
          />
          <Button size="sm" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      <div className="dash-reply-content">
        {error && !loading ? (
          <ErrorState title="Couldn't load replies" message={error} onRetry={reload} />
        ) : (
          <div className="dash-reply-table">
            <DataTable
              caption="Replies of the category"
              columns={columns}
              rows={data?.items ?? []}
              rowId={(row) => row.reply_id}
              loading={loading}
              noun={["reply", "replies"]}
              hideCount
              empty={
                <EmptyState
                  title={search ? "No matching replies" : "No replies"}
                  description={search ? "Change the search." : "There are no replies in this category."}
                />
              }
              pagination={{ page, pageSize: PAGE_SIZE, total: data?.total ?? 0, onPageChange: setPage, variant: "numbered" }}
            />
          </div>
        )}
        {campaignId && leadId && (
          <LeadSteps
            key={`${campaignId}:${leadId}`}
            campaignId={campaignId}
            personId={leadId}
            version={version}
            onClose={() => onLead(undefined)}
          />
        )}
      </div>
    </section>
  );
}
