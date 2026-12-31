"""Which emails each lead of a campaign got: sent, failed, waiting, stopped, replied (T-738).

Needed for the campaign details on the Dashboard: the "Email progress" column of the lead list and
the "Email Progress" card. One query (`step_states`) turns every email of every lead's sequence
into one of four states, and both the card (counts, made in the database over every lead of the
campaign) and the lead list (the page's leads) read that same query, so they can never disagree.
Display only: nothing here changes sending, retrying or follow-up rules. The states:

- sent: the queue row is `sent` and counts as sent in the current mode (the Sent rule of the other
  cards), and no bounce came after it. A failed email that a retry then sent is the same row, so
  it is sent.
- failed: the row is `failed` (retries used up), or a bounce notice came after the send.
- stopped: the row is `cancelled` (reply, bounce, opt-out, qualified), or only a test send went
  out while test mode is off, or the email has no queue row and never will (the lead is excluded,
  the campaign is cancelled, the sequence was rejected, or the lead replied).
- waiting: every other case, scheduled or not: planned, scheduled, sending, deferred, held, or not
  yet created.

A reply is not a step; it is added at the end of a lead's list when the lead replied.
"""

import uuid
from datetime import datetime
from typing import Final

from sqlalchemy import Subquery, and_, case, exists, func, not_, or_, select
from sqlalchemy.orm import Session

from app.campaigns.models import (
    Campaign,
    CampaignLead,
    CampaignStatus,
    EligibilityResult,
    EmailDraft,
    EmailSequence,
    SequenceStatus,
)
from app.content.models import EmailStructureStep
from app.core.models import User
from app.mail.models import (
    CONTINUES_SEQUENCE_CATEGORIES,
    BounceRecord,
    InboundMessage,
    MailThread,
    ReplyClassification,
    first_human_open_subquery,
)
from app.notifications.dashboard_leads import (
    TEST_ONLY_REASON,
    SendMode,
    _load_visible,
    count_opened_leads,
    counts_as_sent,
    is_real_reply,
    read_send_mode,
    reason_label,
)
from app.notifications.schemas import (
    DashboardEmailState,
    DashboardLeadListResponse,
    DashboardLeadStatus,
    DashboardProgressCount,
    DashboardProgressResponse,
    DashboardProgressStep,
)
from app.outreach.models import OutreachMessage, OutreachMessageStatus

# The order of the emails of a sequence: the enum's own order (first email, follow-up 1, ...).
STEP_ORDER: Final = {step: index for index, step in enumerate(EmailStructureStep)}
REPLY_STEP: Final = "reply"
SENDING_NOW: Final = "Sending now"
CAMPAIGN_PAUSED: Final = "Campaign paused"
REPLIED_REASON: Final = "Lead replied"


def step_states(mode: SendMode, campaign: Campaign) -> Subquery:
    """One row per email of each lead's sequence in the campaign, with its state.

    Columns: person_id, step, state (`DashboardEmailState` value), at (when it was sent, or the
    time it is planned for), plus what the wording of a reason needs: has_message, message_status,
    defer_reason, bounced, test_only, excluded_reason, sequence_status, replied, and `opened_at`
    (the first open of a sent email by the shared Inbox rule; empty when not sent or not opened).
    """
    bounced = exists().where(
        BounceRecord.outreach_message_id == OutreachMessage.id,
        or_(OutreachMessage.sent_at.is_(None), BounceRecord.created_at >= OutreachMessage.sent_at),
    )
    has_message = OutreachMessage.id.is_not(None)
    sent_ok = and_(OutreachMessage.status == OutreachMessageStatus.SENT, counts_as_sent(mode))
    test_only = and_(OutreachMessage.status == OutreachMessageStatus.SENT, not_(counts_as_sent(mode)))
    replied = is_real_reply(mode, CampaignLead.campaign_id, CampaignLead.person_id)
    never = or_(
        CampaignLead.eligibility_result == EligibilityResult.EXCLUDED,
        EmailSequence.status == SequenceStatus.REJECTED,
        replied,
        campaign.status == CampaignStatus.CANCELLED,
    )
    first_open = first_human_open_subquery()
    state = case(
        (and_(has_message, bounced), DashboardEmailState.FAILED.value),
        (sent_ok, DashboardEmailState.SENT.value),
        (OutreachMessage.status == OutreachMessageStatus.FAILED, DashboardEmailState.FAILED.value),
        (
            or_(OutreachMessage.status == OutreachMessageStatus.CANCELLED, test_only),
            DashboardEmailState.STOPPED.value,
        ),
        (has_message, DashboardEmailState.WAITING.value),
        (never, DashboardEmailState.STOPPED.value),
        else_=DashboardEmailState.WAITING.value,
    )
    return (
        select(
            CampaignLead.person_id,
            EmailDraft.step.label("step"),
            state.label("state"),
            case(
                (sent_ok, OutreachMessage.sent_at),
                else_=func.coalesce(OutreachMessage.scheduled_for, OutreachMessage.planned_for),
            ).label("at"),
            has_message.label("has_message"),
            OutreachMessage.status.label("message_status"),
            OutreachMessage.defer_reason.label("defer_reason"),
            and_(has_message, bounced).label("bounced"),
            test_only.label("test_only"),
            CampaignLead.exclusion_reason.label("excluded_reason"),
            EmailSequence.status.label("sequence_status"),
            replied.label("replied"),
            case((sent_ok, first_open.c.first_open), else_=None).label("opened_at"),
        )
        .select_from(CampaignLead)
        .join(EmailSequence, EmailSequence.campaign_lead_id == CampaignLead.id)
        .join(EmailDraft, EmailDraft.sequence_id == EmailSequence.id)
        .outerjoin(OutreachMessage, OutreachMessage.draft_id == EmailDraft.id)
        .outerjoin(first_open, first_open.c.message_id == OutreachMessage.id)
        .where(CampaignLead.campaign_id == campaign.id)
        .subquery()
    )


def _reason(row: object, campaign: Campaign) -> str | None:
    """The words for why an email is in its state, from the records that say so; else None."""
    state = row.state  # type: ignore[attr-defined]
    if state == DashboardEmailState.FAILED:
        return "Bounced" if row.bounced else "No retries left"  # type: ignore[attr-defined]
    if state == DashboardEmailState.SENT:
        return None
    if state == DashboardEmailState.STOPPED:
        if row.test_only:  # type: ignore[attr-defined]
            return TEST_ONLY_REASON
        if campaign.status == CampaignStatus.CANCELLED:
            return "Campaign cancelled"
        if row.replied:  # type: ignore[attr-defined]
            return REPLIED_REASON
        if row.excluded_reason:  # type: ignore[attr-defined]
            return reason_label(row.excluded_reason)  # type: ignore[attr-defined]
        if row.sequence_status == SequenceStatus.REJECTED:  # type: ignore[attr-defined]
            return "Rejected in review"
        return None
    # Waiting.
    if row.message_status == OutreachMessageStatus.SENDING:  # type: ignore[attr-defined]
        return SENDING_NOW
    if row.defer_reason:  # type: ignore[attr-defined]
        return reason_label(row.defer_reason)  # type: ignore[attr-defined]
    if row.has_message:  # type: ignore[attr-defined]
        if campaign.status in (CampaignStatus.PAUSED, CampaignStatus.PENDING_ADMIN_APPROVAL):
            return CAMPAIGN_PAUSED
        return None
    if row.sequence_status == SequenceStatus.APPROVED:  # type: ignore[attr-defined]
        return "Sending not started yet"
    return "Waiting for review and approval"


def _newest_real_replies(
    db: Session, mode: SendMode, campaign_id: uuid.UUID, person_ids: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[uuid.UUID, datetime]]:
    """The newest real reply of each person in this campaign only: (reply id, received_at).

    "Real" is the dashboard's own rule (`is_real_reply`): sorted, not out-of-office or "other", and
    not simulated while test mode is off. The reply id is the inbound message id the Inbox opens.
    """
    conditions = [
        MailThread.campaign_id == campaign_id,
        MailThread.person_id.in_(person_ids),
        ReplyClassification.category.not_in(CONTINUES_SEQUENCE_CATEGORIES),
    ]
    if not mode.test_mode:
        conditions.append(InboundMessage.is_simulated.is_(False))
    rows = db.execute(
        select(MailThread.person_id, InboundMessage.id, InboundMessage.received_at)
        .join(MailThread, MailThread.id == InboundMessage.thread_id)
        .join(ReplyClassification, ReplyClassification.inbound_message_id == InboundMessage.id)
        .where(*conditions)
        .order_by(InboundMessage.received_at.asc(), InboundMessage.id.asc())
    ).all()
    # Ascending order, so the last row seen for a person is their newest reply.
    return {person_id: (reply_id, received_at) for person_id, reply_id, received_at in rows}


def attach_progress(
    db: Session, actor: User, campaign_id: uuid.UUID, page: DashboardLeadListResponse
) -> DashboardLeadListResponse:
    """Fill `progress` of every lead of one page: its emails in order, and the reply if any.

    Raises:
        CampaignNotFoundError: no such campaign, or it is another rep's.
    """
    campaign = _load_visible(db, actor, campaign_id)
    mode = read_send_mode(db)
    ids = [item.person_id for item in page.items]
    if not ids:
        return page
    states = step_states(mode, campaign)
    by_person: dict[uuid.UUID, list[DashboardProgressStep]] = {person_id: [] for person_id in ids}
    rows = db.execute(select(states).where(states.c.person_id.in_(ids))).all()
    for row in sorted(rows, key=lambda r: STEP_ORDER.get(r.step, len(STEP_ORDER))):
        by_person[row.person_id].append(
            DashboardProgressStep(
                step=row.step.value if hasattr(row.step, "value") else str(row.step),
                state=DashboardEmailState(row.state),
                at=row.at,
                reason=_reason(row, campaign),
                opened_at=row.opened_at,
            )
        )
    newest_replies = _newest_real_replies(db, mode, campaign.id, ids)
    # The time of the latest message of any kind is the fallback when no real reply is known.
    reply_times: dict[uuid.UUID, datetime] = dict(
        db.execute(
            select(MailThread.person_id, func.max(InboundMessage.received_at))
            .join(MailThread, MailThread.id == InboundMessage.thread_id)
            .where(MailThread.campaign_id == campaign.id, MailThread.person_id.in_(ids))
            .group_by(MailThread.person_id)
        ).all()
    )
    for item in page.items:
        steps = by_person[item.person_id]
        if item.status == DashboardLeadStatus.REPLIED:
            newest = newest_replies.get(item.person_id)
            item.reply_id = newest[0] if newest else None
            steps.append(
                DashboardProgressStep(
                    step=REPLY_STEP,
                    state=DashboardEmailState.REPLIED,
                    # The time shown belongs to the reply the circle opens (T-751).
                    at=newest[1] if newest else reply_times.get(item.person_id),
                    reason=None,
                )
            )
        item.progress = steps
    return page


def get_progress(
    db: Session, actor: User, campaign_id: uuid.UUID
) -> DashboardProgressResponse:
    """How many leads are at each email of the campaign, counted in the database.

    Raises:
        CampaignNotFoundError: no such campaign, or it is another rep's.
    """
    campaign = _load_visible(db, actor, campaign_id)
    mode = read_send_mode(db)
    states = step_states(mode, campaign)
    opened_by_step = dict(
        db.execute(
            select(states.c.step, func.count())
            .where(states.c.opened_at.is_not(None))
            .group_by(states.c.step)
        ).all()
    )
    counted = {
        (step, state): count
        for step, state, count in db.execute(
            select(states.c.step, states.c.state, func.count()).group_by(states.c.step, states.c.state)
        )
    }
    total_leads = (
        db.scalar(
            select(func.count()).select_from(CampaignLead).where(CampaignLead.campaign_id == campaign.id)
        )
        or 0
    )
    with_emails = db.scalar(select(func.count(func.distinct(states.c.person_id)))) or 0
    replied = (
        db.scalar(
            select(func.count())
            .select_from(CampaignLead)
            .where(
                CampaignLead.campaign_id == campaign.id,
                is_real_reply(mode, CampaignLead.campaign_id, CampaignLead.person_id),
                exists().where(
                    OutreachMessage.campaign_id == CampaignLead.campaign_id,
                    OutreachMessage.person_id == CampaignLead.person_id,
                    counts_as_sent(mode),
                ),
            )
        )
        or 0
    )
    steps = sorted({step for step, _ in counted}, key=lambda s: STEP_ORDER.get(s, len(STEP_ORDER)))
    rows = []
    for step in steps:
        per_state = {state.value: counted.get((step, state.value), 0) for state in DashboardEmailState}
        rows.append(
            DashboardProgressCount(
                step=step.value if hasattr(step, "value") else str(step),
                leads=sum(per_state.values()),
                sent=per_state["sent"],
                failed=per_state["failed"],
                waiting=per_state["waiting"],
                stopped=per_state["stopped"],
                opened=opened_by_step.get(step, 0),
            )
        )
    return DashboardProgressResponse(
        total_leads=total_leads,
        with_emails=with_emails,
        replied=replied,
        steps=rows,
        opened=count_opened_leads(db, mode, [campaign.id])[campaign.id],
    )

