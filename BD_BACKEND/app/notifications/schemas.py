"""Request and response shapes of the /notifications endpoints (M5-A10).

Needed so the dashboard and bell routes, the generated frontend client and the services agree
on one contract. Pydantic v2 models only; no rules live here. Shapes hold counts, ids and the
alert title, never a recipient address, email text or lead detail.
"""

import uuid
from datetime import date, datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict

from app.content.models import EmailStructureStep, SizeProfileKey
from app.mail.models import ReplyCategory
from app.notifications.models import NotificationType


class DashboardScope(StrEnum):
    """Whose campaigns the figures cover: a rep's own, or every campaign (D-023, D-102)."""

    OWN = "own"
    TEAM = "team"


class ReplyCount(BaseModel):
    """How many replies carry one category (zero until M6 stores classifications, D-102)."""

    category: ReplyCategory
    count: int


class CampaignGroup(StrEnum):
    """The slices of the campaign status donut; together they hold every campaign."""

    RUNNING = "running"
    COMPLETED = "completed"
    PAUSED = "paused"
    NOT_STARTED = "not_started"
    DRAFT = "draft"
    CANCELLED = "cancelled"


class CampaignGroupCount(BaseModel):
    """How many campaigns are in one donut slice."""

    group: CampaignGroup
    count: int


class DashboardIndustryCount(BaseModel):
    """Emails sent to the leads of one industry."""

    # None for leads with no industry.
    industry: str | None
    count: int


class ActivityPeriod(StrEnum):
    """How long one point of the email activity chart is."""

    DAY = "day"
    WEEK = "week"
    MONTH = "month"
    YEAR = "year"


class DashboardActivityPoint(BaseModel):
    """Email activity in one period, in the default time zone."""

    # The day, the first of 7 days, or the first day of the month or year.
    start: date
    sent: int
    failed: int
    replies: int
    # T-737: different leads with at least one email sent or failed in the whole period (a lead
    # counts once per period, never the sum of smaller periods), and the part of `sent` that are
    # follow-ups (every sent email whose draft is not the first email of its sequence).
    leads_approached: int
    follow_ups: int
    # T-769: sent emails whose FIRST open (not a bot) falls in this period, counted once per email.
    # An email can be opened on a later day than it was sent, so this may exceed `sent`.
    opened: int = 0
    # The first and last day this point counts, when the chosen dates cut the period.
    first_day: date
    last_day: date
    # The chosen dates cover only part of the period.
    partial: bool
    # The month or year is still running.
    current: bool


class DashboardActivityResponse(BaseModel):
    """The email activity chart: one point per period up to now, oldest first."""

    period: ActivityPeriod
    points: list[DashboardActivityPoint]
    test_mode: bool


class DashboardFunnelCampaign(BaseModel):
    """One choice of the funnel's campaign list."""

    id: uuid.UUID
    name: str


class DashboardFunnelResponse(BaseModel):
    """Leads at each funnel stage, all time; each stage is part of the one above."""

    total: int
    eligible: int
    emailed: int
    replied: int
    interested: int
    test_mode: bool
    campaigns: list[DashboardFunnelCampaign]


class DashboardSizeGroup(BaseModel):
    """Leads emailed and replied in one company-size group."""

    key: SizeProfileKey
    # The saved range of the email profile; empty when the profile is not set up.
    min_employees: int | None
    max_employees: int | None
    emailed: int
    replied: int


class DashboardCompanySizes(BaseModel):
    """The three size groups, smallest first, and the emailed leads in none of them."""

    groups: list[DashboardSizeGroup]
    unsized_emailed: int


class DashboardResponse(BaseModel):
    """The dashboard figures for the caller's scope (D-102, T-691)."""

    scope: DashboardScope
    as_of: datetime
    test_mode: bool
    # The chosen days (IST, inclusive); both empty means all time. Every dated figure uses them.
    date_from: date | None
    date_to: date | None
    # In the date range.
    emails_sent: int
    # Part of `emails_sent` that did not reach leads; always zero when test mode is off.
    test_emails_sent: int
    replies_received: int
    # The top cards (T-731): overall, all time, whatever days were chosen.
    total_emails_sent: int
    # Part of `total_emails_sent` that did not reach leads; always zero when test mode is off.
    total_test_emails_sent: int
    total_replies_received: int
    # Current figures: every campaign the caller may see, with today's status.
    total_campaigns: int
    # Campaigns created in the chosen days (equals `total_campaigns` for all time).
    new_campaigns: int
    running_campaigns: int
    # Every lead in the application, once each, in a campaign or not.
    total_leads: int
    # Leads added in the chosen days (equals `total_leads` for all time).
    new_leads: int
    follow_ups_due: int
    # Emails (not leads) in `failed` with no retries left.
    failed_sends: int
    cooling_off_leads: int
    campaign_groups: list[CampaignGroupCount]
    # Emails sent per lead industry, all time, most first.
    industries: list[DashboardIndustryCount]
    company_sizes: DashboardCompanySizes
    # Sequences in `ready` or `needs_attention`, and the part that needs a one-by-one look.
    leads_awaiting_review: int
    leads_needing_attention: int
    replies: list[ReplyCount]
    replies_awaiting_handling: int
    unclear_replies: int
    missed_reply_follow_ups: int


class DashboardLeadStatus(StrEnum):
    """What happened to a lead in one campaign; the four add up to the campaign's leads.

    `replied` and `not_replied` together are the sent leads.
    """

    REPLIED = "replied"
    NOT_REPLIED = "not_replied"
    NOT_SENT = "not_sent"
    FAILED = "failed"


class DashboardStepStatus(StrEnum):
    """What happened to one email of a lead's sequence."""

    SENT = "sent"
    PLANNED = "planned"
    WAITING = "waiting"
    FAILED = "failed"
    NOT_SENT = "not_sent"
    BOUNCED = "bounced"


class DashboardEmailState(StrEnum):
    """Where one email of a lead's sequence stands, for the campaign details (T-738)."""

    SENT = "sent"
    FAILED = "failed"
    WAITING = "waiting"
    STOPPED = "stopped"
    # Only on the reply circle at the end of a lead's list; never a state of an email.
    REPLIED = "replied"


class DashboardProgressStep(BaseModel):
    """One circle of a lead's email progress: an email of the sequence, or the reply."""

    # first_email, follow_up_1, follow_up_2 ... or "reply".
    step: str
    state: DashboardEmailState
    # When it was sent (or replied), or when it is planned for; empty when not known.
    at: datetime | None
    reason: str | None
    # T-769: the first open of a sent email (the Inbox rule); empty when it was not opened.
    opened_at: datetime | None = None


class DashboardProgressCount(BaseModel):
    """How many leads that have this email are in each state; the four add up to `leads`."""

    step: str
    leads: int
    sent: int
    failed: int
    waiting: int
    stopped: int
    # T-769: how many of the `sent` emails of this step were opened at least once.
    opened: int = 0


class DashboardProgressResponse(BaseModel):
    """The "Email Progress" card: every email step of the campaign and the replies."""

    total_leads: int
    # Leads that have at least one email prepared.
    with_emails: int
    replied: int
    steps: list[DashboardProgressCount]
    # T-769: leads who opened at least one email of this campaign (replied or not).
    opened: int = 0


class DashboardCampaignItem(BaseModel):
    """One campaign with its leads counted per status."""

    id: uuid.UUID
    name: str
    total_leads: int
    # replied + not_replied.
    sent: int
    replied: int
    not_replied: int
    not_sent: int
    failed: int
    # Part of `sent` that only had test sends.
    test_sends: int
    # T-769: leads who opened at least one email of this campaign, whether or not they replied.
    opened: int = 0


class DashboardCampaignListResponse(BaseModel):
    """One page of campaigns, most leads first."""

    items: list[DashboardCampaignItem]
    total: int
    # The largest sent, failed or not sent count of any visible campaign, for one chart scale.
    largest_count: int
    test_mode: bool


class DashboardLeadItem(BaseModel):
    """One row of a campaign's lead list."""

    person_id: uuid.UUID
    name: str
    company_name: str | None
    status: DashboardLeadStatus
    reason: str | None
    test_send: bool
    last_activity: datetime | None
    # T-738: the lead's emails in order, then the reply; empty when no email is prepared yet.
    progress: list[DashboardProgressStep] = []
    # T-751: the id of the newest real reply of this lead in this campaign (the Inbox opens it at
    # /replies/{reply_id}); set only while the lead's status is "replied", otherwise null.
    reply_id: uuid.UUID | None = None


class DashboardLeadListResponse(BaseModel):
    """One page of a campaign's leads; `total` counts the rows matching search and filter."""

    items: list[DashboardLeadItem]
    total: int
    test_mode: bool


class DashboardStep(BaseModel):
    """The initial email or one follow-up of a lead."""

    step: EmailStructureStep
    status: DashboardStepStatus
    at: datetime | None
    reason: str | None
    test_send: bool


class DashboardLeadDetail(BaseModel):
    """One lead of a campaign with its emails in order."""

    person_id: uuid.UUID
    name: str
    company_name: str | None
    status: DashboardLeadStatus
    reason: str | None
    test_mode: bool
    steps: list[DashboardStep]


class DashboardReplyItem(BaseModel):
    """One reply in the list behind a category bar."""

    reply_id: uuid.UUID
    person_id: uuid.UUID
    campaign_id: uuid.UUID
    name: str
    company_name: str | None
    campaign_name: str
    received_at: datetime
    # The start of the reply as plain text, without the quoted email.
    preview: str


class DashboardReplyListResponse(BaseModel):
    """One page of a category's replies, newest first."""

    items: list[DashboardReplyItem]
    # Rows matching the search.
    total: int
    # All replies of the category and the leads who sent them, whatever is searched.
    category_replies: int
    category_leads: int


class NotificationItem(BaseModel):
    """One in-app alert as the bell shows it."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    type: NotificationType
    title: str
    link: str | None
    created_at: datetime
    read_at: datetime | None


class NotificationListResponse(BaseModel):
    """The newest alerts of the signed-in user plus the total number still unread."""

    items: list[NotificationItem]
    unread_count: int


class MarkAllReadResponse(BaseModel):
    """How many unread alerts the "mark all as read" call changed."""

    updated: int


class NotificationProblemResponse(BaseModel):
    """Error body of the notification routes (fixed text, no internal detail)."""

    detail: str
    code: str


class ReplySettingsVersions(BaseModel):
    """The settings-row version loaded by the admin form for each reply setting."""

    confidence_threshold: int
    sla_business_hours_end: int
    sla_reminder_interval_minutes: int


class ReplySettingsUpdate(BaseModel):
    """The complete versioned reply-settings form submission."""

    confidence_threshold: float
    sla_business_hours_end: str
    sla_reminder_interval_minutes: int
    versions: ReplySettingsVersions
    confirm_warnings: bool = False


class ReplySettingsResponse(BaseModel):
    """Effective reply settings, versions, timezone context, and server-owned bounds."""

    confidence_threshold: float
    sla_business_hours_end: str
    sla_reminder_interval_minutes: int
    sla_timezone: str
    versions: ReplySettingsVersions
    bounds: dict[str, dict[str, float | int | str]]
