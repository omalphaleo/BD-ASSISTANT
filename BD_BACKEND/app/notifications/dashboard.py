"""Dashboard figures: the headline cards and the campaign status donut (M5-A10, D-102, T-691).

Needed so a rep sees own numbers and an admin sees team totals (D-023, Q-REPORT-03). Read-only
counts; the role only decides the owner filter (a rep is limited to own campaigns, admins see all;
the lead total covers every lead, which all users may see). One date range (dashboard_range.py)
filters every dated figure; the "To do now" figures ignore it. What counts as sent comes from
dashboard_leads.py. It sits above outreach and mail, so it may read their models; outreach must
never import it (guard: tests/test_m5_imports.py). Time comes from core.clock.now(), so the admin
test clock moves the figures too.
"""

from datetime import date, datetime, timedelta
from typing import Any, Final

from sqlalchemy import (
    ColumnElement,
    Date,
    Select,
    and_,
    case,
    cast,
    exists,
    func,
    literal,
    select,
    union_all,
)
from sqlalchemy.orm import Session, aliased

from app.campaigns.models import (
    Campaign,
    CampaignLead,
    CampaignStatus,
    EmailDraft,
    EmailSequence,
    SequenceStatus,
)
from app.compliance.contracts import EligibilityReason
from app.compliance.eligibility import build_context, reason_expression
from app.content.models import EmailStructureStep
from app.core.clock import now
from app.core.models import User, UserRole
from app.leads.models import Company, Person
from app.leads.reference_data import UNKNOWN_INDUSTRY
from app.mail.models import (
    BounceRecord,
    InboundMessage,
    MailThread,
    ReplyCategory,
    ReplyClassification,
    first_human_open_subquery,
)
from app.notifications.dashboard_leads import (
    SendMode,
    counts_as_sent,
    left_for_real,
    owner_filter,
    read_send_mode,
)
from app.notifications.dashboard_range import (
    ALL_TIME,
    DASHBOARD_ZONE,
    DateRange,
    InvalidDateRangeError,
    clamp_day,
    dashboard_today,
)
from app.notifications.dashboard_range import day_start as _day_start
from app.notifications.dashboard_replies import count_by_category
from app.notifications.dashboard_sizes import count_by_company_size
from app.notifications.models import SlaReminder
from app.notifications.schemas import (
    ActivityPeriod,
    CampaignGroup,
    CampaignGroupCount,
    DashboardActivityPoint,
    DashboardActivityResponse,
    DashboardIndustryCount,
    DashboardResponse,
    DashboardScope,
)
from app.outreach.calendar import load_zone
from app.outreach.limits import MIDNIGHT
from app.outreach.models import OutreachMessage, OutreachMessageStatus, SendAttempt
from app.outreach.settings import read_default_timezone

# Follow-ups that still wait for their slot; sent, failed and cancelled ones are not "due".
OPEN_FOLLOW_UP_STATUSES: Final = (
    OutreachMessageStatus.PLANNED,
    OutreachMessageStatus.SCHEDULED,
    OutreachMessageStatus.DEFERRED,
    OutreachMessageStatus.HELD,
)
# Sequences the rep has to review, in the review queue (D-090, D-091).
AWAITING_REVIEW_STATUSES: Final = (SequenceStatus.READY, SequenceStatus.NEEDS_ATTENTION)
# Donut slice of each campaign status (T-691). `pending_admin_approval` is decided per campaign.
STATUS_GROUPS: Final = {
    CampaignStatus.RUNNING: CampaignGroup.RUNNING,
    CampaignStatus.COMPLETED: CampaignGroup.COMPLETED,
    CampaignStatus.PAUSED: CampaignGroup.PAUSED,
    CampaignStatus.DRAFT: CampaignGroup.DRAFT,
    CampaignStatus.GENERATING: CampaignGroup.DRAFT,
    CampaignStatus.AWAITING_REVIEW: CampaignGroup.NOT_STARTED,
    CampaignStatus.WAITING_FOR_APPROVAL: CampaignGroup.NOT_STARTED,
    CampaignStatus.APPROVED: CampaignGroup.NOT_STARTED,
    CampaignStatus.CANCELLED: CampaignGroup.CANCELLED,
}


def _scope_for(actor: User) -> DashboardScope:
    """A rep's figures are their own; an admin sees team totals (D-023)."""
    return DashboardScope.TEAM if actor.role == UserRole.ADMIN else DashboardScope.OWN


def _count_sent(
    db: Session, owner: ColumnElement[bool], mode: SendMode, dates: DateRange
) -> tuple[int, int]:
    """Emails sent in the range, and how many of them were test sends."""
    query = (
        select(func.count(), func.count().filter(~left_for_real(mode)))
        .select_from(OutreachMessage)
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .where(
            owner,
            OutreachMessage.status == OutreachMessageStatus.SENT,
            counts_as_sent(mode),
            *dates.within(OutreachMessage.sent_at),
        )
    )
    total, tests = db.execute(query).one()
    return total, tests


def _count_replies_received(db: Session, owner: ColumnElement[bool], dates: DateRange) -> int:
    """Replies received in the range; bounce notices are not replies."""
    return (
        db.scalar(
            select(func.count())
            .select_from(InboundMessage)
            .join(MailThread, MailThread.id == InboundMessage.thread_id)
            .join(Campaign, Campaign.id == MailThread.campaign_id)
            .where(
                owner,
                ~exists().where(BounceRecord.inbound_message_id == InboundMessage.id),
                *dates.within(InboundMessage.received_at),
            )
        )
        or 0
    )


def _count_failed(db: Session, owner: ColumnElement[bool]) -> int:
    """Queue rows that are `failed` right now (the action list, not a period figure)."""
    return (
        db.scalar(
            select(func.count())
            .select_from(OutreachMessage)
            .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
            .where(owner, OutreachMessage.status == OutreachMessageStatus.FAILED)
        )
        or 0
    )


def _count_cooling_off(db: Session, owner: ColumnElement[bool], dates: DateRange) -> int:
    """People of the visible campaigns, added in the range, who cannot join a new one (D-083)."""
    cooling = reason_expression(EligibilityReason.COOLING_OFF, build_context(db))
    in_campaigns = exists().where(
        CampaignLead.person_id == Person.id,
        CampaignLead.campaign_id == Campaign.id,
        owner,
    )
    query = select(func.count()).select_from(Person)
    return db.scalar(query.where(cooling, in_campaigns, *dates.within(Person.created_at))) or 0


def _count_total_leads(db: Session, dates: DateRange) -> int:
    """Leads added in the range, once each; all users may see every lead (D-001, D-026)."""
    query = select(func.count()).select_from(Person).where(*dates.within(Person.created_at))
    return db.scalar(query) or 0


def _campaign_groups(db: Session, owner: ColumnElement[bool]) -> list[CampaignGroupCount]:
    """Campaigns per donut slice; "cancelled" is listed only when there is one."""
    # Start plans the queue rows, so a campaign with rows has started.
    started = exists().where(OutreachMessage.campaign_id == Campaign.id)
    counts = {group: 0 for group in CampaignGroup}
    for status, has_started in db.execute(select(Campaign.status, started).where(owner)):
        if status == CampaignStatus.PENDING_ADMIN_APPROVAL:
            group = CampaignGroup.PAUSED if has_started else CampaignGroup.NOT_STARTED
        else:
            group = STATUS_GROUPS[status]
        counts[group] += 1
    return [
        CampaignGroupCount(group=group, count=count)
        for group, count in counts.items()
        if count or group != CampaignGroup.CANCELLED
    ]


def _count_sequences(
    db: Session, owner: ColumnElement[bool], statuses: tuple[SequenceStatus, ...]
) -> int:
    """Sequences of the visible campaigns whose status is one of `statuses`."""
    return (
        db.scalar(
            select(func.count())
            .select_from(EmailSequence)
            .join(CampaignLead, CampaignLead.id == EmailSequence.campaign_lead_id)
            .join(Campaign, Campaign.id == CampaignLead.campaign_id)
            .where(owner, EmailSequence.status.in_(statuses))
        )
        or 0
    )


def _count_follow_ups_due(
    db: Session, owner: ColumnElement[bool], tomorrow_start: datetime, mode: SendMode
) -> int:
    """Waiting follow-ups planned up to the end of today whose first email was sent.

    The first email must be sent because step 2 and 3 carry only a provisional date until the
    scheduler recomputes it from the real send (M5-A4/A5); counting earlier would inflate this.
    """
    first_draft = aliased(EmailDraft)
    follow_up_draft = aliased(EmailDraft)
    follow_up = aliased(OutreachMessage)
    first_sent = (
        select(first_draft.sequence_id)
        .join(OutreachMessage, OutreachMessage.draft_id == first_draft.id)
        .where(first_draft.step == EmailStructureStep.FIRST_EMAIL, counts_as_sent(mode))
    )
    return (
        db.scalar(
            select(func.count())
            .select_from(follow_up)
            .join(Campaign, Campaign.id == follow_up.campaign_id)
            .join(follow_up_draft, follow_up_draft.id == follow_up.draft_id)
            .where(
                and_(
                    owner,
                    follow_up_draft.step != EmailStructureStep.FIRST_EMAIL,
                    follow_up.status.in_(OPEN_FOLLOW_UP_STATUSES),
                    follow_up.planned_for < tomorrow_start,
                    follow_up_draft.sequence_id.in_(first_sent),
                )
            )
        )
        or 0
    )


def _replies_awaiting_handling(db: Session, owner: ColumnElement[bool]) -> int:
    """Count unhandled actionable replies in the campaigns visible to the actor."""
    return (
        db.scalar(
            select(func.count())
            .select_from(ReplyClassification)
            .join(InboundMessage, InboundMessage.id == ReplyClassification.inbound_message_id)
            .join(MailThread, MailThread.id == InboundMessage.thread_id)
            .join(Campaign, Campaign.id == MailThread.campaign_id)
            .where(
                owner,
                ReplyClassification.handled_at.is_(None),
                ReplyClassification.category != ReplyCategory.OUT_OF_OFFICE,
            )
        )
        or 0
    )


def _unclear_replies(db: Session, owner: ColumnElement[bool]) -> int:
    """Count unclear and unclassified replies in the campaigns visible to the actor."""
    return (
        db.scalar(
            select(func.count())
            .select_from(ReplyClassification)
            .join(InboundMessage, InboundMessage.id == ReplyClassification.inbound_message_id)
            .join(MailThread, MailThread.id == InboundMessage.thread_id)
            .join(Campaign, Campaign.id == MailThread.campaign_id)
            .where(
                owner,
                ReplyClassification.category.in_(
                    (ReplyCategory.UNCLEAR, ReplyCategory.UNCLASSIFIED)
                ),
            )
        )
        or 0
    )


def _missed_reply_follow_ups(db: Session, owner: ColumnElement[bool], current: datetime) -> int:
    """Count open SLA clocks past due for replies in visible campaigns."""
    return (
        db.scalar(
            select(func.count())
            .select_from(SlaReminder)
            .join(InboundMessage, InboundMessage.id == SlaReminder.inbound_message_id)
            .join(MailThread, MailThread.id == InboundMessage.thread_id)
            .join(Campaign, Campaign.id == MailThread.campaign_id)
            .where(owner, SlaReminder.handled_at.is_(None), SlaReminder.due_at < current)
        )
        or 0
    )


def _count_by_industry(
    db: Session, owner: ColumnElement[bool], mode: SendMode, dates: DateRange
) -> list[DashboardIndustryCount]:
    """Emails sent in the range (follow-ups included) per lead industry, most first.

    Industries that differ only in capitals or spacing are one group, shown in its most common
    spelling. A lead with no company, or the "Unknown" placeholder (D-070), has no industry.
    """
    cleaned = func.btrim(func.regexp_replace(Company.industry, r"\s+", " ", "g"))
    folded = func.lower(cleaned)
    no_industry = ("", UNKNOWN_INDUSTRY.lower())
    # A subquery, so GROUP BY names columns rather than repeating the expressions.
    emails = (
        select(
            case((folded.not_in(no_industry), folded)).label("key"),
            case((folded.not_in(no_industry), cleaned)).label("name"),
        )
        .select_from(OutreachMessage)
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .join(Person, Person.id == OutreachMessage.person_id)
        .outerjoin(Company, Company.id == Person.company_id)
        .where(owner, counts_as_sent(mode), *dates.within(OutreachMessage.sent_at))
        .subquery()
    )
    total = func.count().label("total")
    rows = db.execute(
        select(func.mode().within_group(emails.c.name), total)
        .group_by(emails.c.key)
        .order_by(total.desc(), emails.c.key)
    ).all()
    return [DashboardIndustryCount(industry=name, count=count) for name, count in rows]


# Points in the email activity chart, the current period included. Years are a minimum: they
# reach back to the first activity when that is older.
ACTIVITY_DAYS: Final = 7
ACTIVITY_WEEKS: Final = 8
ACTIVITY_MONTHS: Final = 12
ACTIVITY_YEARS: Final = 3
# The position of "leads approached" in `_activity_events` (counted by different lead).
LEADS_APPROACHED: Final = 3
# A weekly point is 7 full days counted back from today, not a Monday to Sunday week.
DAYS_PER_WEEK: Final = 7


def _count_per_period(
    db: Session,
    events: Select[Any],
    period: ActivityPeriod,
    week_origin: date,
    *,
    distinct_leads: bool = False,
) -> dict[date, int]:
    """How many of the event times fall in each period, keyed by its first IST day.

    Args:
        db: Open session (read only).
        events: A query of event times in one column named `at`; with `distinct_leads` also a
            column `person_id`.
        period: Day, week, month or year.
        week_origin: The first day of any 7-day block; weeks are cut in 7-day steps from it.
        distinct_leads: Count the different `person_id`s of each period instead of the events, so
            a lead counts once per period however many events it has (T-737). The count is made
            over the whole period, never by adding up smaller periods.
    """
    # Subqueries, so GROUP BY names a column rather than repeating the expression.
    times = events.subquery()
    local = func.timezone(DASHBOARD_ZONE.key, times.c.at)
    if period is ActivityPeriod.WEEK:
        # `date_trunc` only knows Monday weeks; `date_bin` counts from any local midnight.
        origin = datetime.combine(week_origin, MIDNIGHT)
        start = func.date_bin(literal(timedelta(days=DAYS_PER_WEEK)), local, literal(origin))
    else:
        start = func.date_trunc(period.value, local)
    if distinct_leads:
        starts = select(cast(start, Date).label("start"), times.c.person_id.label("lead")).subquery()
        counted = func.count(starts.c.lead.distinct())
    else:
        starts = select(cast(start, Date).label("start")).subquery()
        counted = func.count()
    return dict(db.execute(select(starts.c.start, counted).group_by(starts.c.start)).all())


def _months_back(month: date, count: int) -> date:
    """The first day of the month `count` months before `month` (after it when negative)."""
    index = month.year * 12 + month.month - 1 - count
    return date(index // 12, index % 12 + 1, 1)


def _period_of(period: ActivityPeriod, day: date, end: date) -> date:
    """The first day of the period holding `day`; 7-day weeks are counted back from `end`."""
    if period is ActivityPeriod.DAY:
        return day
    if period is ActivityPeriod.WEEK:
        weeks_back = (end - day).days // DAYS_PER_WEEK
        return end - timedelta(days=DAYS_PER_WEEK - 1, weeks=weeks_back)
    if period is ActivityPeriod.MONTH:
        return day.replace(day=1)
    return date(day.year, 1, 1)


def _period_end(period: ActivityPeriod, start: date) -> date:
    """The last day of the period that starts on `start`."""
    if period is ActivityPeriod.DAY:
        return start
    if period is ActivityPeriod.WEEK:
        return start + timedelta(days=DAYS_PER_WEEK - 1)
    if period is ActivityPeriod.MONTH:
        return _months_back(start, -1) - timedelta(days=1)
    return date(start.year, 12, 31)


def _default_first(period: ActivityPeriod, today: date) -> date | None:
    """The first day of the all-time view; None for years, which start at the first activity."""
    if period is ActivityPeriod.DAY:
        return today - timedelta(days=ACTIVITY_DAYS - 1)
    if period is ActivityPeriod.WEEK:
        return today - timedelta(days=ACTIVITY_WEEKS * DAYS_PER_WEEK - 1)
    if period is ActivityPeriod.MONTH:
        return _months_back(today.replace(day=1), ACTIVITY_MONTHS - 1)
    return None


def _period_starts(
    period: ActivityPeriod, first: date | None, end: date, earliest: date | None
) -> list[date]:
    """The first day of every point from `first` to `end`, oldest first.

    Args:
        period: Day, week, month or year.
        first: The first day to cover; None starts at the first activity.
        end: The last day to cover.
        earliest: The period of the first activity, used when `first` is None.
    """
    first = first or earliest
    if first is None:
        return []
    starts: list[date] = []
    start = _period_of(period, first, end)
    while start <= end:
        starts.append(start)
        start = _period_end(period, start) + timedelta(days=1)
    return starts


def _activity_events(
    owner: ColumnElement[bool], mode: SendMode, window: DateRange
) -> list[Select[Any]]:
    """The events inside `window`: sent, failed, replies, leads approached, follow-ups, opened.

    Sent is dated by `sent_at`, failed by the last send attempt of a row that is `failed`, and a
    reply by `received_at`; bounce notices are not replies. Leads approached (`person_id` as well
    as the time) is the sent and the failed emails together, to be counted by different lead.
    Follow-ups are the sent emails whose draft is not the first email of the sequence
    (`EmailDraft.step`); they are part of sent.
    """
    sent = (
        select(OutreachMessage.sent_at.label("at"))
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .where(owner, counts_as_sent(mode), *window.within(OutreachMessage.sent_at))
    )
    failed_at = func.coalesce(SendAttempt.finished_at, SendAttempt.started_at)
    failed = (
        select(failed_at.label("at"))
        .select_from(OutreachMessage)
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .join(
            SendAttempt,
            and_(
                SendAttempt.message_id == OutreachMessage.id,
                SendAttempt.attempt_number == OutreachMessage.attempts,
            ),
        )
        .where(
            owner,
            OutreachMessage.status == OutreachMessageStatus.FAILED,
            *window.within(failed_at),
        )
    )
    replies = (
        select(InboundMessage.received_at.label("at"))
        .join(MailThread, MailThread.id == InboundMessage.thread_id)
        .join(Campaign, Campaign.id == MailThread.campaign_id)
        .where(
            owner,
            *window.within(InboundMessage.received_at),
            ~exists().where(BounceRecord.inbound_message_id == InboundMessage.id),
        )
    )
    approached = union_all(
        select(OutreachMessage.sent_at.label("at"), OutreachMessage.person_id.label("person_id"))
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .where(owner, counts_as_sent(mode), *window.within(OutreachMessage.sent_at)),
        select(failed_at.label("at"), OutreachMessage.person_id.label("person_id"))
        .select_from(OutreachMessage)
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .join(
            SendAttempt,
            and_(
                SendAttempt.message_id == OutreachMessage.id,
                SendAttempt.attempt_number == OutreachMessage.attempts,
            ),
        )
        .where(
            owner,
            OutreachMessage.status == OutreachMessageStatus.FAILED,
            *window.within(failed_at),
        ),
    ).subquery()
    follow_ups = (
        select(OutreachMessage.sent_at.label("at"))
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .join(EmailDraft, EmailDraft.id == OutreachMessage.draft_id)
        .where(
            owner,
            counts_as_sent(mode),
            EmailDraft.step != EmailStructureStep.FIRST_EMAIL,
            *window.within(OutreachMessage.sent_at),
        )
    )
    # T-769: a sent email counts once, on the day of its FIRST open (the Inbox rule), whenever it
    # was sent; the window applies to that open time, so it can exceed the sent count of a day.
    first_open = first_human_open_subquery()
    opened = (
        select(first_open.c.first_open.label("at"))
        .select_from(OutreachMessage)
        .join(first_open, first_open.c.message_id == OutreachMessage.id)
        .join(Campaign, Campaign.id == OutreachMessage.campaign_id)
        .where(
            owner,
            OutreachMessage.status == OutreachMessageStatus.SENT,
            counts_as_sent(mode),
            *window.within(first_open.c.first_open),
        )
    )
    return [
        sent,
        failed,
        replies,
        select(approached.c.at, approached.c.person_id),
        follow_ups,
        opened,
    ]


def get_activity(
    db: Session,
    actor: User,
    period: ActivityPeriod = ActivityPeriod.DAY,
    dates: DateRange = ALL_TIME,
) -> DashboardActivityResponse:
    """Sent, failed and replies per day, week, month or year, zero-filled.

    Args:
        db: Open session (read only).
        actor: The signed-in user; the caller has already checked VIEW_DASHBOARD.
        period: The length of one point.
        dates: The days to cover, up to today.

    Returns:
        With dates: every period of the chosen days, counting only days inside them. Without:
        the last 7 days, 8 spans of 7 days, 12 months, or all years (at least 3).
    """
    today = dashboard_today()
    mode = read_send_mode(db)
    empty = DashboardActivityResponse(period=period, points=[], test_mode=mode.test_mode)
    end = min(clamp_day(dates.last), today) if dates.last else today
    if dates.is_set:
        first = clamp_day(dates.first) if dates.first else None
    else:
        first = _default_first(period, today)
    if first is not None and first > end:
        return empty
    events = _activity_events(owner_filter(actor), mode, DateRange(first, end))
    week_origin = end - timedelta(days=DAYS_PER_WEEK - 1)
    counts = [
        _count_per_period(db, query, period, week_origin, distinct_leads=index == LEADS_APPROACHED)
        for index, query in enumerate(events)
    ]
    earliest = min((start for found in counts for start in found), default=None)
    if not dates.is_set and period is ActivityPeriod.YEAR:
        floor = date(today.year - ACTIVITY_YEARS + 1, 1, 1)
        first = min(floor, earliest or floor)

    points = []
    for start in _period_starts(period, first, end, earliest):
        nominal_end = _period_end(period, start)
        first_day = max(start, first) if dates.first and first else start
        last_day = min(nominal_end, end)
        points.append(
            DashboardActivityPoint(
                start=start,
                sent=counts[0].get(start, 0),
                failed=counts[1].get(start, 0),
                replies=counts[2].get(start, 0),
                leads_approached=counts[3].get(start, 0),
                follow_ups=counts[4].get(start, 0),
                opened=counts[5].get(start, 0),
                first_day=first_day,
                last_day=last_day,
                partial=dates.is_set
                and (first_day > start or last_day < min(nominal_end, today)),
                current=period in (ActivityPeriod.MONTH, ActivityPeriod.YEAR)
                and last_day == today,
            )
        )
    return empty.model_copy(update={"points": points})


def get_dashboard(
    db: Session, actor: User, *, date_from: date | None = None, date_to: date | None = None
) -> DashboardResponse:
    """The figures for the actor: own campaigns for a rep, all for an admin.

    Args:
        db: Open session (read only).
        actor: The signed-in user; the caller has already checked VIEW_DASHBOARD.
        date_from: First day of the range (IST); open when missing.
        date_to: Last day of the range, included; open when missing.

    Returns:
        The figures as of `core.clock.now()`. Campaigns and leads are picked by when they were
        created, emails by when they were sent and replies by when they arrived.

    Raises:
        InvalidDateRangeError: `date_from` is after `date_to`.

    The top-card totals (`total_*`, `running_campaigns`, `cooling_off_leads`) and the campaign
    groups are always all time; `new_campaigns`, `new_leads`, `emails_sent`, `test_emails_sent` and
    `replies_received` are the same counts inside the chosen days.
    """
    dates = DateRange(date_from, date_to)
    current = now()
    # Follow-ups due is work waiting now, so it keeps the sending settings' own day.
    zone = load_zone(read_default_timezone(db))
    tomorrow_start = _day_start(current.astimezone(zone).date() + timedelta(days=1), zone)

    mode = read_send_mode(db)
    owner = owner_filter(actor)
    # T-731: the four top cards and the campaign donut are overall (all time) figures; the chosen
    # days only add the "in these dates" counts beside them. Both come from the same queries with
    # and without the one shared range, so the two numbers can never use different rules.
    sent, test_sent = _count_sent(db, owner, mode, dates)
    received = _count_replies_received(db, owner, dates)
    all_sent, all_test_sent = (
        _count_sent(db, owner, mode, ALL_TIME) if dates.is_set else (sent, test_sent)
    )
    all_received = _count_replies_received(db, owner, ALL_TIME) if dates.is_set else received
    groups = _campaign_groups(db, owner)
    by_group = {item.group: item.count for item in groups}
    new_campaigns = (
        db.scalar(
            select(func.count())
            .select_from(Campaign)
            .where(owner, *dates.within(Campaign.created_at))
        )
        or 0
    )
    return DashboardResponse(
        scope=_scope_for(actor),
        as_of=current,
        test_mode=mode.test_mode,
        date_from=dates.first,
        date_to=dates.last,
        emails_sent=sent,
        test_emails_sent=test_sent,
        replies_received=received,
        total_emails_sent=all_sent,
        total_test_emails_sent=all_test_sent,
        total_replies_received=all_received,
        total_campaigns=sum(by_group.values()),
        new_campaigns=new_campaigns,
        running_campaigns=by_group[CampaignGroup.RUNNING],
        total_leads=_count_total_leads(db, ALL_TIME),
        new_leads=_count_total_leads(db, dates),
        follow_ups_due=_count_follow_ups_due(db, owner, tomorrow_start, mode),
        failed_sends=_count_failed(db, owner),
        cooling_off_leads=_count_cooling_off(db, owner, ALL_TIME),
        campaign_groups=groups,
        industries=_count_by_industry(db, owner, mode, dates),
        company_sizes=count_by_company_size(db, owner, mode, dates),
        leads_awaiting_review=_count_sequences(db, owner, AWAITING_REVIEW_STATUSES),
        leads_needing_attention=_count_sequences(db, owner, (SequenceStatus.NEEDS_ATTENTION,)),
        replies=count_by_category(db, owner, dates),
        replies_awaiting_handling=_replies_awaiting_handling(db, owner),
        unclear_replies=_unclear_replies(db, owner),
        missed_reply_follow_ups=_missed_reply_follow_ups(db, owner, current),
    )
