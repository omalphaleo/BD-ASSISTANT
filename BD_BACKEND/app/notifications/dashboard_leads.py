"""Dashboard lead status per campaign: replied, not replied, failed or not sent (T-691, T-694).

Needed so the dashboard cards, the campaign chart, the lead list and the lead steps all answer
"did this lead get an email, and did they answer?" from one rule. `dashboard.py` and
`notifications_api.py` use it;
it is read-only and sits above outreach and mail, so it may read their models.

The rule, per campaign lead: *sent* when at least one email really went out (even if a later one
failed or it bounced); *failed* when nothing went out and the first email failed with no retries
left; *not sent* otherwise. While test mode is on, test sends count as sent and are labelled;
when it is off only real sends count.

A sent lead is *replied* when the campaign holds a real reply from them: a sorted reply that is
not out-of-office or "other" (the app's own rule for stopping a sequence). Bounce notices have no
category, so they never count, and neither does a reply still waiting to be sorted. With test
mode off, simulated replies do not count. Every other sent lead is *not replied*.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from sqlalchemy import ColumnElement, Subquery, and_, case, exists, false, func, not_, or_, select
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
from app.campaigns.services import CampaignNotFoundError
from app.compliance.models import ComplianceGateStatus, OptOut
from app.compliance.sending_mode import read_real_sending_enabled
from app.content.models import EmailStructureStep
from app.core.models import User, UserRole
from app.leads.models import Company, Person, PersonEmail
from app.mail.models import (
    CONTINUES_SEQUENCE_CATEGORIES,
    BounceRecord,
    InboundMessage,
    MailThread,
    OutboxMessage,
    ReplyClassification,
    first_human_open_subquery,
)
from app.notifications.dashboard_range import ALL_TIME, DateRange
from app.notifications.schemas import (
    DashboardCampaignItem,
    DashboardCampaignListResponse,
    DashboardLeadDetail,
    DashboardLeadItem,
    DashboardLeadListResponse,
    DashboardLeadStatus,
    DashboardStep,
    DashboardStepStatus,
)
from app.outreach.models import OutreachMessage, OutreachMessageStatus

TEST_ONLY_REASON: Final = "Test send only"

# Plain wording for the machine-readable exclusion and defer reasons; an unknown code is shown
# with its underscores replaced, never replaced by a guess.
REASON_LABELS: Final = {
    "opted_out": "Opted out",
    "no_usable_email": "No usable email address",
    "replied": "Replied",
    "qualified_or_handed_off": "Qualified or handed off",
    "possible_duplicate": "Possible duplicate",
    "cooling_off": "Cooling off",
    "contact_limit": "Contact limit reached",
    "daily_cap": "Daily sending limit reached",
    "hourly_cap": "Hourly sending limit reached",
    "company_cap": "Company limit reached today",
    "min_gap": "Too soon after the last email",
    "outside_window": "Outside the sending window",
    "mailbox_not_approved": "Mailbox not approved",
}


@dataclass(frozen=True, slots=True)
class SendMode:
    """Whether test mode is on, and since when real sending has been on."""

    test_mode: bool
    real_since: datetime | None


def read_send_mode(db: Session) -> SendMode:
    """Read the sending gate. An unreadable gate counts only real sends, never claims a test one."""
    return SendMode(
        test_mode=read_real_sending_enabled(db) is False,
        real_since=db.scalar(select(ComplianceGateStatus.enabled_at).limit(1)),
    )


def reason_label(code: str) -> str:
    """The wording shown for a machine-readable reason code."""
    return REASON_LABELS.get(code, code.replace("_", " ").capitalize())


def is_visible(actor: User, campaign: Campaign) -> bool:
    """Admins see every campaign; a rep only the campaigns they own (view grants do not count)."""
    return actor.role == UserRole.ADMIN or campaign.owner_id == actor.id


def owner_filter(actor: User) -> ColumnElement[bool]:
    """The same rule as `is_visible` as a condition on `campaigns`."""
    if actor.role == UserRole.ADMIN:
        return Campaign.owner_id.is_not(None)  # always true: owner_id is NOT NULL
    return Campaign.owner_id == actor.id


def has_bounce() -> ColumnElement[bool]:
    """A bounce notice exists for the queue row, which proves the email left."""
    return exists().where(BounceRecord.outreach_message_id == OutreachMessage.id)


def left_at_all() -> ColumnElement[bool]:
    """The queue row went out, for real or as a test.

    A temporary bounce puts a sent row back to `planned` (D-096), so the bounce counts too.
    """
    return or_(OutreachMessage.status == OutreachMessageStatus.SENT, has_bounce())


def left_for_real(mode: SendMode) -> ColumnElement[bool]:
    """The queue row reached the lead: sent after real sending was switched on, not by the mock."""
    if mode.real_since is None:
        return false()
    real_row = and_(
        OutreachMessage.status == OutreachMessageStatus.SENT,
        OutreachMessage.sent_at >= mode.real_since,
        ~exists().where(OutboxMessage.outreach_message_id == OutreachMessage.id),
    )
    real_bounce = exists().where(
        BounceRecord.outreach_message_id == OutreachMessage.id,
        BounceRecord.created_at >= mode.real_since,
    )
    return or_(real_row, real_bounce)


def counts_as_sent(mode: SendMode) -> ColumnElement[bool]:
    """The queue row counts as a sent email in the current mode."""
    return left_at_all() if mode.test_mode else left_for_real(mode)


def is_real_reply(
    mode: SendMode,
    campaign_id: ColumnElement[uuid.UUID] | uuid.UUID,
    person_id: ColumnElement[uuid.UUID] | uuid.UUID,
) -> ColumnElement[bool]:
    """The campaign holds a real reply from the person (see the module docstring)."""
    conditions = [
        InboundMessage.thread_id == MailThread.id,
        ReplyClassification.inbound_message_id == InboundMessage.id,
        ReplyClassification.category.not_in(CONTINUES_SEQUENCE_CATEGORIES),
        MailThread.campaign_id == campaign_id,
        MailThread.person_id == person_id,
    ]
    if not mode.test_mode:
        conditions.append(InboundMessage.is_simulated.is_(False))
    return exists().where(*conditions)


def has_opened_email(
    mode: SendMode,
    campaign_id: ColumnElement[uuid.UUID] | uuid.UUID,
    person_id: ColumnElement[uuid.UUID] | uuid.UUID,
) -> ColumnElement[bool]:
    """The person opened at least one email of the campaign that counts as sent (T-769).

    "Opened" is the shared rule `first_human_open_subquery` (the Inbox reads it too): a recorded
    open that is not a bot. A reply does not make an email opened, and an opened lead who also
    replied still counts here (the Inbox "Opened" list leaves such leads out; this one does not).
    """
    first_open = first_human_open_subquery()
    return exists().where(
        first_open.c.message_id == OutreachMessage.id,
        OutreachMessage.campaign_id == campaign_id,
        OutreachMessage.person_id == person_id,
        OutreachMessage.status == OutreachMessageStatus.SENT,
        counts_as_sent(mode),
    )


def count_opened_leads(
    db: Session, mode: SendMode, campaign_ids: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    """Per campaign, how many leads opened at least one email (zero-filled)."""
    counts = {key: 0 for key in campaign_ids}
    if not campaign_ids:
        return counts
    first_open = first_human_open_subquery()
    rows = db.execute(
        select(OutreachMessage.campaign_id, func.count(func.distinct(OutreachMessage.person_id)))
        .join(first_open, first_open.c.message_id == OutreachMessage.id)
        .where(
            OutreachMessage.campaign_id.in_(campaign_ids),
            OutreachMessage.status == OutreachMessageStatus.SENT,
            counts_as_sent(mode),
        )
        .group_by(OutreachMessage.campaign_id)
    ).all()
    counts.update(dict(rows))
    return counts


def lead_statuses(mode: SendMode, owner: ColumnElement[bool]) -> Subquery:
    """One row per campaign lead of the matching campaigns with its status.

    Columns: campaign_id, campaign_lead_id, person_id, eligibility_result, exclusion_reason,
    status (`DashboardLeadStatus` value), test_only (went out only as a test while test mode is
    off) and test_send (counted as sent, but only thanks to a test send).
    """
    link = and_(
        OutreachMessage.campaign_id == CampaignLead.campaign_id,
        OutreachMessage.person_id == CampaignLead.person_id,
    )
    sent = exists().where(link, counts_as_sent(mode))
    any_send = exists().where(link, left_at_all())
    real_send = exists().where(link, left_for_real(mode))
    first_failed = exists().where(
        link,
        OutreachMessage.status == OutreachMessageStatus.FAILED,
        EmailDraft.id == OutreachMessage.draft_id,
        EmailDraft.step == EmailStructureStep.FIRST_EMAIL,
    )
    replied = is_real_reply(mode, CampaignLead.campaign_id, CampaignLead.person_id)
    status = case(
        (and_(sent, replied), DashboardLeadStatus.REPLIED.value),
        (sent, DashboardLeadStatus.NOT_REPLIED.value),
        (and_(not_(any_send), first_failed), DashboardLeadStatus.FAILED.value),
        else_=DashboardLeadStatus.NOT_SENT.value,
    )
    return (
        select(
            CampaignLead.campaign_id,
            CampaignLead.id.label("campaign_lead_id"),
            CampaignLead.person_id,
            CampaignLead.eligibility_result,
            CampaignLead.exclusion_reason,
            status.label("status"),
            and_(not_(sent), any_send).label("test_only"),
            and_(sent, not_(real_send)).label("test_send"),
        )
        .join(Campaign, Campaign.id == CampaignLead.campaign_id)
        .where(owner)
        .subquery()
    )


def _status_counts(
    db: Session, mode: SendMode, campaign_ids: list[uuid.UUID]
) -> dict[uuid.UUID, DashboardCampaignItem]:
    """Lead counts per status for the given campaigns, zero-filled."""
    if not campaign_ids:
        return {}
    names = dict(
        db.execute(select(Campaign.id, Campaign.name).where(Campaign.id.in_(campaign_ids))).all()
    )
    leads = lead_statuses(mode, Campaign.id.in_(campaign_ids))
    rows = db.execute(
        select(
            leads.c.campaign_id,
            leads.c.status,
            func.count(),
            func.count().filter(leads.c.test_send),
        ).group_by(leads.c.campaign_id, leads.c.status)
    ).all()
    counts: dict[uuid.UUID, dict[str, int]] = {key: {} for key in campaign_ids}
    tests: dict[uuid.UUID, int] = {key: 0 for key in campaign_ids}
    for campaign_id, status, count, test_count in rows:
        counts[campaign_id][status] = count
        tests[campaign_id] += test_count
    opened = count_opened_leads(db, mode, campaign_ids)
    replied = {key: counts[key].get(DashboardLeadStatus.REPLIED, 0) for key in campaign_ids}
    not_replied = {
        key: counts[key].get(DashboardLeadStatus.NOT_REPLIED, 0) for key in campaign_ids
    }
    return {
        key: DashboardCampaignItem(
            id=key,
            name=names[key],
            total_leads=sum(counts[key].values()),
            sent=replied[key] + not_replied[key],
            replied=replied[key],
            not_replied=not_replied[key],
            not_sent=counts[key].get(DashboardLeadStatus.NOT_SENT, 0),
            failed=counts[key].get(DashboardLeadStatus.FAILED, 0),
            test_sends=tests[key],
            opened=opened[key],
        )
        for key in campaign_ids
    }


def list_campaigns(
    db: Session, actor: User, *, limit: int, offset: int, dates: DateRange = ALL_TIME
) -> DashboardCampaignListResponse:
    """One page of the visible campaigns, most leads first, with lead counts per status.

    Every visible campaign is counted, not only the page's, so `largest_count` gives all pages
    one chart scale. `dates` keeps the campaigns created on those days; their counts are today's.
    """
    mode = read_send_mode(db)
    lead_count = (
        select(func.count())
        .select_from(CampaignLead)
        .where(CampaignLead.campaign_id == Campaign.id)
        .scalar_subquery()
    )
    ids = list(
        db.scalars(
            select(Campaign.id)
            .where(owner_filter(actor), *dates.within(Campaign.created_at))
            .order_by(lead_count.desc(), Campaign.created_at.desc(), Campaign.id)
        )
    )
    counts = _status_counts(db, mode, ids)
    largest = max(
        (max(item.sent, item.failed, item.not_sent) for item in counts.values()), default=0
    )
    return DashboardCampaignListResponse(
        items=[counts[key] for key in ids[offset : offset + limit]],
        total=len(ids),
        largest_count=largest,
        test_mode=mode.test_mode,
    )


def _load_visible(db: Session, actor: User, campaign_id: uuid.UUID) -> Campaign:
    """The campaign if the actor may see it.

    Raises:
        CampaignNotFoundError: no such campaign, or it is another rep's.
    """
    campaign = db.get(Campaign, campaign_id)
    if campaign is None or not is_visible(actor, campaign):
        raise CampaignNotFoundError
    return campaign


def get_campaign(db: Session, actor: User, campaign_id: uuid.UUID) -> DashboardCampaignItem:
    """Lead counts of one campaign.

    Raises:
        CampaignNotFoundError: no such campaign, or it is another rep's.
    """
    campaign = _load_visible(db, actor, campaign_id)
    return _status_counts(db, read_send_mode(db), [campaign.id])[campaign.id]


def _escape_like(text: str) -> str:
    """Make `%` and `_` in a search text match literally."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _full_name() -> ColumnElement[str]:
    """SQL text "First Last" of a person."""
    return func.concat_ws(" ", Person.first_name, Person.last_name)


def _list_reason(status: str, test_only: bool, exclusion_reason: str | None) -> str | None:
    """Why a lead in the list is not sent, when the records say so."""
    if status != DashboardLeadStatus.NOT_SENT:
        return None
    if test_only:
        return TEST_ONLY_REASON
    return reason_label(exclusion_reason) if exclusion_reason else None


def list_leads(
    db: Session,
    actor: User,
    campaign_id: uuid.UUID,
    *,
    search: str | None,
    status: DashboardLeadStatus | None,
    limit: int,
    offset: int,
    opened_only: bool = False,
) -> DashboardLeadListResponse:
    """One page of a campaign's leads by name, optionally searched and filtered by status.

    `opened_only` keeps the leads with at least one opened email, replied or not (T-769); it
    combines with `status` and `search` like any other filter.

    Raises:
        CampaignNotFoundError: no such campaign, or it is another rep's.
    """
    campaign = _load_visible(db, actor, campaign_id)
    mode = read_send_mode(db)
    leads = lead_statuses(mode, Campaign.id == campaign.id)
    last_sent = (
        select(func.max(OutreachMessage.sent_at))
        .where(
            OutreachMessage.campaign_id == campaign.id,
            OutreachMessage.person_id == leads.c.person_id,
            counts_as_sent(mode),
        )
        .scalar_subquery()
    )
    last_reply = (
        select(func.max(InboundMessage.received_at))
        .join(MailThread, MailThread.id == InboundMessage.thread_id)
        .where(MailThread.campaign_id == campaign.id, MailThread.person_id == leads.c.person_id)
        .scalar_subquery()
    )
    query = (
        select(
            leads.c.person_id,
            _full_name().label("name"),
            Company.name.label("company_name"),
            leads.c.status,
            leads.c.test_only,
            leads.c.test_send,
            leads.c.exclusion_reason,
            # GREATEST ignores NULLs, so either side alone is enough.
            func.greatest(last_sent, last_reply).label("last_activity"),
        )
        .join(Person, Person.id == leads.c.person_id)
        .outerjoin(Company, Company.id == Person.company_id)
    )
    if search and search.strip():
        pattern = f"%{_escape_like(search.strip())}%"
        query = query.where(
            or_(_full_name().ilike(pattern, escape="\\"), Company.name.ilike(pattern, escape="\\"))
        )
    if status is not None:
        query = query.where(leads.c.status == status.value)
    if opened_only:
        query = query.where(has_opened_email(mode, campaign.id, leads.c.person_id))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.execute(
        query.order_by(Person.last_name, Person.first_name, leads.c.person_id)
        .limit(limit)
        .offset(offset)
    ).all()
    return DashboardLeadListResponse(
        items=[
            DashboardLeadItem(
                person_id=row.person_id,
                name=row.name,
                company_name=row.company_name,
                status=row.status,
                reason=_list_reason(row.status, row.test_only, row.exclusion_reason),
                test_send=row.test_send,
                last_activity=row.last_activity,
            )
            for row in rows
        ],
        total=total,
        test_mode=mode.test_mode,
    )


def _cancel_reason(
    db: Session, mode: SendMode, campaign: Campaign, message: OutreachMessage
) -> str | None:
    """Why a cancelled email was stopped, from the records that exist; None when none says."""
    if campaign.status == CampaignStatus.CANCELLED:
        return "Campaign cancelled"
    opted_out = db.scalar(
        select(
            exists().where(
                PersonEmail.person_id == message.person_id,
                OptOut.email_normalized == PersonEmail.normalized_address,
                OptOut.removed_at.is_(None),
            )
        )
    )
    if opted_out:
        return REASON_LABELS["opted_out"]
    bounced = db.scalar(
        select(
            exists().where(
                BounceRecord.person_email_id == message.person_email_id,
            )
        )
    )
    if bounced:
        return "An earlier email bounced"
    replied = db.scalar(select(is_real_reply(mode, campaign.id, message.person_id)))
    return REASON_LABELS["replied"] if replied else None


def _step_without_message(
    step: EmailStructureStep,
    campaign: Campaign,
    lead: CampaignLead,
    sequence: EmailSequence | None,
) -> DashboardStep:
    """A step that has no queue row: excluded, rejected, cancelled or still waiting."""
    status = DashboardStepStatus.NOT_SENT
    if lead.eligibility_result == EligibilityResult.EXCLUDED:
        reason = reason_label(lead.exclusion_reason or "excluded")
    elif campaign.status == CampaignStatus.CANCELLED:
        reason = "Campaign cancelled"
    elif sequence is not None and sequence.status == SequenceStatus.REJECTED:
        reason = "Rejected in review"
    else:
        status = DashboardStepStatus.WAITING
        if sequence is not None and sequence.status == SequenceStatus.APPROVED:
            reason = "Sending not started yet"
        else:
            reason = "Waiting for review and approval"
    return DashboardStep(step=step, status=status, at=None, reason=reason, test_send=False)


def _step_for_message(
    db: Session,
    mode: SendMode,
    step: EmailStructureStep,
    campaign: Campaign,
    message: OutreachMessage,
) -> DashboardStep:
    """A step that has a queue row."""
    bounce = db.scalars(
        select(BounceRecord)
        .where(BounceRecord.outreach_message_id == message.id)
        .order_by(BounceRecord.created_at.desc())
        .limit(1)
    ).first()
    went_out = message.status == OutreachMessageStatus.SENT or bounce is not None
    real = bool(
        db.scalar(
            select(left_for_real(mode)).where(OutreachMessage.id == message.id)
        )
    )
    at: datetime | None = None
    reason: str | None = None
    test_send = went_out and not real
    # A bounce older than the last send belongs to an attempt that was retried successfully.
    if bounce is not None and (message.sent_at is None or bounce.created_at >= message.sent_at):
        status = DashboardStepStatus.BOUNCED
        at = message.sent_at or bounce.created_at
        if message.status != OutreachMessageStatus.SENT:
            reason = (
                "Will be retried"
                if message.status
                in (OutreachMessageStatus.PLANNED, OutreachMessageStatus.SCHEDULED)
                else None
            )
    elif message.status == OutreachMessageStatus.SENT:
        status, at = DashboardStepStatus.SENT, message.sent_at
    elif message.status in (OutreachMessageStatus.PLANNED, OutreachMessageStatus.SCHEDULED):
        status = DashboardStepStatus.PLANNED
        at = message.scheduled_for or message.planned_for
    elif message.status == OutreachMessageStatus.FAILED:
        status, reason = DashboardStepStatus.FAILED, "No retries left"
    elif message.status == OutreachMessageStatus.CANCELLED:
        status, reason = DashboardStepStatus.NOT_SENT, _cancel_reason(db, mode, campaign, message)
    else:  # sending, deferred or held
        status, at = DashboardStepStatus.WAITING, message.planned_for
        if message.status == OutreachMessageStatus.SENDING:
            reason = "Sending now"
        elif message.defer_reason:
            reason = reason_label(message.defer_reason)
        elif campaign.status in (CampaignStatus.PAUSED, CampaignStatus.PENDING_ADMIN_APPROVAL):
            reason = "Campaign paused"
    if test_send and not mode.test_mode:
        return DashboardStep(
            step=step,
            status=DashboardStepStatus.NOT_SENT,
            at=None,
            reason=TEST_ONLY_REASON,
            test_send=True,
        )
    return DashboardStep(step=step, status=status, at=at, reason=reason, test_send=test_send)


def get_lead(
    db: Session, actor: User, campaign_id: uuid.UUID, person_id: uuid.UUID
) -> DashboardLeadDetail:
    """One lead of a campaign with its initial email and every follow-up, in order.

    The steps are the ones drafted for this lead, or for the campaign when the lead has none.

    Raises:
        CampaignNotFoundError: no such campaign or lead in it, or it is another rep's.
    """
    campaign = _load_visible(db, actor, campaign_id)
    lead = db.scalars(
        select(CampaignLead).where(
            CampaignLead.campaign_id == campaign.id, CampaignLead.person_id == person_id
        )
    ).first()
    if lead is None:
        raise CampaignNotFoundError
    mode = read_send_mode(db)
    leads = lead_statuses(mode, Campaign.id == campaign.id)
    row = db.execute(select(leads).where(leads.c.campaign_lead_id == lead.id)).one()
    person, company_name = db.execute(
        select(Person, Company.name)
        .outerjoin(Company, Company.id == Person.company_id)
        .where(Person.id == person_id)
    ).one()
    sequence = db.scalars(
        select(EmailSequence).where(EmailSequence.campaign_lead_id == lead.id)
    ).first()
    drafted = set(
        db.scalars(
            select(EmailDraft.step).where(
                EmailDraft.sequence_id == (sequence.id if sequence else None)
            )
        )
    )
    if not drafted:
        drafted = set(
            db.scalars(
                select(EmailDraft.step)
                .join(EmailSequence, EmailSequence.id == EmailDraft.sequence_id)
                .join(CampaignLead, CampaignLead.id == EmailSequence.campaign_lead_id)
                .where(CampaignLead.campaign_id == campaign.id)
                .distinct()
            )
        )
    messages = {
        step: message
        for message, step in db.execute(
            select(OutreachMessage, EmailDraft.step)
            .join(EmailDraft, EmailDraft.id == OutreachMessage.draft_id)
            .where(
                OutreachMessage.campaign_id == campaign.id,
                OutreachMessage.person_id == person_id,
            )
        )
    }
    steps = [
        _step_for_message(db, mode, step, campaign, messages[step])
        if step in messages
        else _step_without_message(step, campaign, lead, sequence)
        for step in EmailStructureStep
        if step in drafted or step in messages
    ]
    return DashboardLeadDetail(
        person_id=person_id,
        name=" ".join(part for part in (person.first_name, person.last_name) if part),
        company_name=company_name,
        status=row.status,
        reason=_list_reason(row.status, row.test_only, row.exclusion_reason),
        test_mode=mode.test_mode,
        steps=steps,
    )
