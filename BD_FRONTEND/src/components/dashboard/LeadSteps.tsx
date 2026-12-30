"use client";

/**
 * One lead's initial email and follow-ups, in order, with what happened to each (T-691).
 *
 * Needed so "sent" or "not sent" can be explained email by email: status, date and reason. The
 * server decides which emails exist, so the number of follow-ups is never assumed here.
 */
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { getDashboardLeadNotificationsDashboardCampaignsCampaignIdLeadsPersonIdGet } from "@/lib/dashboard/api";
import { STEP_STATUS_LABELS, stepLabel } from "@/lib/dashboard/dashboard";
import { useDashboardLoaded } from "@/lib/dashboard/use-dashboard";
import { formatWhen } from "@/lib/outbox/outbox";

const TONES = {
  sent: "success",
  planned: "info",
  waiting: "neutral",
  failed: "danger",
  not_sent: "warning",
  bounced: "danger",
} as const;

/** Renders the emails of `personId`; `version` changes when Refresh is pressed. */
export default function LeadSteps({
  campaignId,
  personId,
  version,
  onClose,
}: Readonly<{ campaignId: string; personId: string; version: number; onClose: () => void }>) {
  const { data, error, loading, reload } = useDashboardLoaded(`lead:${campaignId}:${personId}:${version}`, () =>
    getDashboardLeadNotificationsDashboardCampaignsCampaignIdLeadsPersonIdGet({
      path: { campaign_id: campaignId, person_id: personId },
    }),
  );

  return (
    <section className="card dash-inner dash-steps" aria-label="Lead emails">
      <div className="dash-card-head">
        <div>
          <h3>{data?.name ?? "Lead"}</h3>
          {data && <p className="dash-note">{data.company_name ?? "No company"}</p>}
        </div>
        <Button size="sm" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
      {loading && <Skeleton lines={4} label="Loading emails…" />}
      {error && !loading && <ErrorState title="Couldn't load this lead" message={error} onRetry={reload} />}
      {data && data.steps.length === 0 && (
        <EmptyState title="No emails yet" description={data.reason ?? "Nothing has been drafted for this lead."} />
      )}
      {data && data.steps.length > 0 && (
        <ol className="dash-step-list">
          {data.steps.map((step) => (
            <li key={step.step}>
              <strong>{stepLabel(step.step)}</strong>
              <Badge tone={TONES[step.status]}>
                {STEP_STATUS_LABELS[step.status]}
                {step.test_send && step.status !== "not_sent" ? " (test)" : ""}
              </Badge>
              <span>{step.at ? formatWhen(step.at) : "No date"}</span>
              {step.reason && <span className="dash-reason">{step.reason}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
