"""Tests of the dashboard lead status rule, drill-down and scope on a real PostgreSQL (T-691).

Needed because sent + not sent + failed must always equal the leads, test sends must count only
while test mode is on, and a rep must never see another rep's campaign. Data is synthetic; the
clock is frozen at noon IST on 2026-12-02.
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta

import pytest
from csrf_client import CsrfTestClient
from factories.campaigns import (
    make_campaign,
    make_campaign_lead,
    make_email_draft,
    make_email_sequence,
)
from factories.compliance import make_compliance_gate_status
from factories.content import make_size_profile
from factories.core import make_user
from factories.leads import make_company, make_person, make_person_email
from factories.mail import (
    make_bounce_record,
    make_inbound_message,
    make_mail_thread,
    make_outbox_message,
    make_reply_classification,
)
from factories.outreach import (
    freeze_clock_at,
    make_mailbox,
    make_outreach_message,
    make_send_attempt,
)
from fastapi import FastAPI
from sqlalchemy.orm import Session

from app.campaigns.models import (
    Campaign,
    CampaignStatus,
    EligibilityResult,
    SequenceStatus,
)
from app.campaigns.services import CampaignNotFoundError
from app.config import get_settings
from app.content.models import EmailStructureStep, SizeProfileKey
from app.core import clock
from app.core import services as core_services
from app.core.models import RepViewAccess, User, UserRole
from app.db import get_session
from app.main import app as real_app
from app.mail.models import BounceKind, ReplyCategory
from app.notifications import dashboard, dashboard_funnel, dashboard_leads, dashboard_progress
from app.notifications.dashboard_range import DateRange
from app.notifications.schemas import (
    ActivityPeriod,
    CampaignGroup,
    DashboardLeadStatus,
    DashboardStepStatus,
)
from app.outreach.models import Mailbox, OutreachMessage, OutreachMessageStatus

NOW = datetime(2026, 12, 2, 6, 30, tzinfo=UTC)
TODAY = date(2026, 12, 2)
EARLIER = NOW - timedelta(hours=2)
Status = OutreachMessageStatus
STEPS = tuple(EmailStructureStep)


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    """Freeze core.clock.now() at NOW for each test and undo it afterwards."""
    freeze_clock_at(NOW)
    yield
    clock.reset_offset()


@pytest.fixture
def app(db_session: Session) -> Iterator[FastAPI]:
    """The real app wired to the test's rolled-back session."""

    def session_override() -> Iterator[Session]:
        yield db_session

    real_app.dependency_overrides[get_session] = session_override
    yield real_app
    real_app.dependency_overrides.clear()


def _real_sending(db: Session, since: datetime) -> None:
    """Switch test mode off from `since`, as the M8 activation would."""
    make_compliance_gate_status(db, real_sending_enabled=True, enabled_at=since)


def _lead(
    db: Session,
    campaign: Campaign,
    *statuses: OutreachMessageStatus,
    mailbox: Mailbox | None = None,
    sent_at: datetime = EARLIER,
    **lead_fields: object,
) -> tuple[object, list[OutreachMessage]]:
    """A lead with a three-step sequence and one queue row per given status, in step order."""
    person = make_person(db, first_name="Ada", last_name=lead_fields.pop("last_name", "Lovelace"))
    lead = make_campaign_lead(db, campaign=campaign, person=person, **lead_fields)
    sequence = make_email_sequence(db, campaign_lead=lead, status=SequenceStatus.APPROVED)
    drafts = [make_email_draft(db, sequence=sequence, step=step) for step in STEPS]
    mailbox = mailbox or make_mailbox(db)
    rows = []
    for draft, status in zip(drafts, statuses, strict=False):
        fields: dict[str, object] = {"status": status, "planned_for": EARLIER}
        if status is Status.SENT:
            fields |= {"scheduled_for": sent_at, "sent_at": sent_at}
        if status is Status.FAILED:
            fields["attempts"] = 4
        rows.append(make_outreach_message(db, draft=draft, mailbox=mailbox, **fields))
    return person, rows


def _counts(db: Session, actor: User, campaign: Campaign) -> tuple[int, int, int, int]:
    """(total, sent, not sent, failed) of one campaign."""
    item = dashboard_leads.get_campaign(db, actor, campaign.id)
    return item.total_leads, item.sent, item.not_sent, item.failed


def _owner(db: Session, campaign: Campaign) -> User:
    """The rep who owns the campaign."""
    return db.get(User, campaign.owner_id)


def test_sent_not_sent_and_failed_add_up_to_the_leads(db_session: Session) -> None:
    """Each lead counts once: a later failure stays sent, a failed first email is failed."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, campaign, Status.SENT, Status.FAILED, Status.CANCELLED)
    _lead(db_session, campaign, Status.SENT, Status.SENT, Status.PLANNED)
    _lead(db_session, campaign, Status.FAILED)
    _lead(db_session, campaign, Status.PLANNED, Status.PLANNED)
    _lead(db_session, campaign, Status.CANCELLED)
    _lead(db_session, campaign)
    _lead(
        db_session,
        campaign,
        eligibility_result=EligibilityResult.EXCLUDED,
        exclusion_reason="opted_out",
    )
    rep = _owner(db_session, campaign)

    total, sent, not_sent, failed = _counts(db_session, rep, campaign)

    assert (total, sent, not_sent, failed) == (7, 2, 4, 1)
    assert sent + not_sent + failed == total
    # Paired by name, so the test does not depend on the order the enum lists its members in.
    by_filter = {
        DashboardLeadStatus.REPLIED: 0,
        DashboardLeadStatus.NOT_REPLIED: sent,
        DashboardLeadStatus.NOT_SENT: not_sent,
        DashboardLeadStatus.FAILED: failed,
    }
    assert set(by_filter) == set(DashboardLeadStatus)
    for status, expected in by_filter.items():
        page = dashboard_leads.list_leads(
            db_session, rep, campaign.id, search=None, status=status, limit=50, offset=0
        )
        assert page.total == expected


def test_test_mode_on_counts_test_sends_and_labels_them(db_session: Session) -> None:
    """With test mode on a mock send is sent, and is reported as a test send."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _, rows = _lead(db_session, campaign, Status.SENT)
    make_outbox_message(db_session, message=rows[0])
    rep = _owner(db_session, campaign)

    item = dashboard_leads.get_campaign(db_session, rep, campaign.id)
    figures = dashboard.get_dashboard(db_session, rep)

    assert (item.sent, item.test_sends) == (1, 1)
    assert (figures.test_mode, figures.emails_sent, figures.test_emails_sent) == (True, 1, 1)


def test_test_mode_off_counts_only_real_sends(db_session: Session) -> None:
    """With test mode off a lead with only test sends is not sent, "Test send only"."""
    _real_sending(db_session, NOW - timedelta(days=1))
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    mocked, rows = _lead(db_session, campaign, Status.SENT, Status.PLANNED, last_name="Mock")
    make_outbox_message(db_session, message=rows[0])
    _lead(db_session, campaign, Status.SENT, sent_at=NOW - timedelta(days=2), last_name="Before")
    _lead(db_session, campaign, Status.SENT, last_name="Real")
    rep = _owner(db_session, campaign)

    assert _counts(db_session, rep, campaign) == (3, 1, 2, 0)
    figures = dashboard.get_dashboard(db_session, rep)
    assert (figures.test_mode, figures.emails_sent, figures.test_emails_sent) == (False, 1, 0)
    # The follow-up of a test-only first email is not "due": nothing reached the lead.
    assert figures.follow_ups_due == 0
    detail = dashboard_leads.get_lead(db_session, rep, campaign.id, mocked.id)
    assert (detail.status, detail.reason) == (DashboardLeadStatus.NOT_SENT, "Test send only")
    assert (detail.steps[0].status, detail.steps[0].reason) == (
        DashboardStepStatus.NOT_SENT,
        "Test send only",
    )


@pytest.mark.parametrize(
    ("row_status", "kind", "reason"),
    [
        (Status.SENT, BounceKind.PERMANENT, None),
        # A temporary bounce puts the row back to planned for one retry (D-096).
        (Status.PLANNED, BounceKind.TEMPORARY, "Will be retried"),
    ],
)
def test_a_bounced_email_keeps_the_lead_sent(
    db_session: Session,
    row_status: OutreachMessageStatus,
    kind: BounceKind,
    reason: str | None,
) -> None:
    """The lead stays sent and the step says bounced."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, rows = _lead(db_session, campaign, row_status)
    make_bounce_record(db_session, outreach_message_id=rows[0].id, kind=kind)
    rep = _owner(db_session, campaign)

    detail = dashboard_leads.get_lead(db_session, rep, campaign.id, person.id)

    assert detail.status == DashboardLeadStatus.NOT_REPLIED
    assert (detail.steps[0].status, detail.steps[0].reason) == (DashboardStepStatus.BOUNCED, reason)


def test_lead_steps_are_listed_in_order_with_their_status(db_session: Session) -> None:
    """Initial email then follow-ups; a failed follow-up shows although the lead is sent."""
    campaign = make_campaign(db_session, status=CampaignStatus.PAUSED)
    person, _ = _lead(db_session, campaign, Status.SENT, Status.FAILED, Status.HELD)
    excluded, _ = _lead(
        db_session,
        campaign,
        eligibility_result=EligibilityResult.EXCLUDED,
        exclusion_reason="cooling_off",
    )
    rep = _owner(db_session, campaign)

    detail = dashboard_leads.get_lead(db_session, rep, campaign.id, person.id)
    skipped = dashboard_leads.get_lead(db_session, rep, campaign.id, excluded.id)

    assert [step.step for step in detail.steps] == list(STEPS)
    assert [step.status for step in detail.steps] == [
        DashboardStepStatus.SENT,
        DashboardStepStatus.FAILED,
        DashboardStepStatus.WAITING,
    ]
    assert detail.steps[2].reason == "Campaign paused"
    assert {(step.status, step.reason) for step in skipped.steps} == {
        (DashboardStepStatus.NOT_SENT, "Cooling off")
    }


def _reply(
    db: Session,
    campaign: Campaign,
    person: object,
    category: ReplyCategory | None,
    **fields: object,
) -> None:
    """A stored reply of the lead in the campaign; no category means a bounce notice."""
    thread = make_mail_thread(db, campaign=campaign, person=person)
    inbound = make_inbound_message(db, thread=thread, received_at=EARLIER, **fields)
    if category is None:
        make_bounce_record(db, inbound=inbound)
    else:
        make_reply_classification(db, inbound=inbound, category=category)


@pytest.mark.parametrize(
    ("category", "replied"),
    [
        (ReplyCategory.INTERESTED, True),
        (ReplyCategory.NOT_INTERESTED, True),
        (ReplyCategory.UNSUBSCRIBE, True),
        (ReplyCategory.UNCLASSIFIED, True),
        (ReplyCategory.OUT_OF_OFFICE, False),
        (ReplyCategory.OTHER, False),
        (None, False),
    ],
)
def test_only_a_real_reply_makes_a_sent_lead_replied(
    db_session: Session, category: ReplyCategory | None, replied: bool
) -> None:
    """Out-of-office, "other" and bounces are not replies; an unsubscribe message is one."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, _ = _lead(db_session, campaign, Status.SENT)
    _reply(db_session, campaign, person, category)
    rep = _owner(db_session, campaign)

    item = dashboard_leads.get_campaign(db_session, rep, campaign.id)

    assert (item.sent, item.replied, item.not_replied) == (1, int(replied), int(not replied))


def test_replied_and_not_replied_add_up_to_sent(db_session: Session) -> None:
    """The four filters add up to the leads; only replies of this campaign's sent leads count."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    other = make_campaign(db_session, status=CampaignStatus.RUNNING)
    answered, _ = _lead(db_session, campaign, Status.SENT, last_name="Answered")
    _reply(db_session, campaign, answered, ReplyCategory.INTERESTED)
    _reply(db_session, campaign, answered, ReplyCategory.NOT_NOW)
    elsewhere, _ = _lead(db_session, campaign, Status.SENT, last_name="Elsewhere")
    _reply(db_session, other, elsewhere, ReplyCategory.INTERESTED)
    unsent, _ = _lead(db_session, campaign, Status.PLANNED, last_name="Unsent")
    _reply(db_session, campaign, unsent, ReplyCategory.INTERESTED)
    _lead(db_session, campaign, Status.FAILED, last_name="Failed")
    rep = _owner(db_session, campaign)

    item = dashboard_leads.get_campaign(db_session, rep, campaign.id)
    totals = [
        dashboard_leads.list_leads(
            db_session, rep, campaign.id, search=None, status=status, limit=50, offset=0
        ).total
        for status in DashboardLeadStatus
    ]

    assert item.replied + item.not_replied == item.sent == 2
    assert totals == [1, 1, 1, 1]
    assert sum(totals) == item.total_leads


def test_a_simulated_reply_does_not_count_with_test_mode_off(db_session: Session) -> None:
    """Once real sending is on, a reply made with "Simulate reply" is not a reply."""
    _real_sending(db_session, NOW - timedelta(days=1))
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, _ = _lead(db_session, campaign, Status.SENT)
    _reply(db_session, campaign, person, ReplyCategory.INTERESTED, is_simulated=True)
    rep = _owner(db_session, campaign)

    item = dashboard_leads.get_campaign(db_session, rep, campaign.id)

    assert (item.sent, item.replied) == (1, 0)


def test_campaigns_are_ordered_by_leads_with_one_scale_for_all_pages(db_session: Session) -> None:
    """Most leads first; the largest bar is reported on every page, not only on its own."""
    rep = make_user(db_session)
    small = make_campaign(db_session, owner_id=rep.id, name="Small")
    big = make_campaign(db_session, owner_id=rep.id, name="Big")
    _lead(db_session, small, Status.PLANNED)
    for _ in range(3):
        _lead(db_session, big, Status.PLANNED)

    pages = [
        dashboard_leads.list_campaigns(db_session, rep, limit=1, offset=offset)
        for offset in (0, 1)
    ]

    assert [page.items[0].name for page in pages] == ["Big", "Small"]
    assert [(page.total, page.largest_count) for page in pages] == [(2, 3), (2, 3)]


def test_lead_search_and_paging(db_session: Session) -> None:
    """Search matches the name, `%` is literal, and paging keeps the total."""
    campaign = make_campaign(db_session)
    for name in ("Alpha", "Beta", "Gamma"):
        _lead(db_session, campaign, last_name=name)
    rep = _owner(db_session, campaign)

    def page(search: str | None, limit: int = 10, offset: int = 0) -> tuple[int, list[str]]:
        result = dashboard_leads.list_leads(
            db_session, rep, campaign.id, search=search, status=None, limit=limit, offset=offset
        )
        return result.total, [item.name for item in result.items]

    assert page("bet") == (1, ["Ada Beta"])
    assert page("%") == (0, [])
    assert page(None, limit=2, offset=2) == (3, ["Ada Gamma"])


def test_the_status_groups_add_up_to_total_campaigns(db_session: Session) -> None:
    """Every status lands in one slice; pending admin approval depends on having started."""
    rep = make_user(db_session)
    for status in CampaignStatus:
        make_campaign(db_session, owner=rep, status=status)
    started = make_campaign(db_session, owner=rep, status=CampaignStatus.PENDING_ADMIN_APPROVAL)
    _lead(db_session, started, Status.HELD)

    figures = dashboard.get_dashboard(db_session, rep)

    groups = {item.group: item.count for item in figures.campaign_groups}
    assert groups == {
        CampaignGroup.RUNNING: 1,
        CampaignGroup.COMPLETED: 1,
        CampaignGroup.PAUSED: 2,
        CampaignGroup.NOT_STARTED: 4,
        CampaignGroup.DRAFT: 2,
        CampaignGroup.CANCELLED: 1,
    }
    assert sum(groups.values()) == figures.total_campaigns == len(CampaignStatus) + 1


def test_cancelled_is_left_out_when_there_is_none(db_session: Session) -> None:
    """The cancelled slice appears only when a campaign is cancelled."""
    figures = dashboard.get_dashboard(db_session, make_user(db_session))

    assert CampaignGroup.CANCELLED not in [item.group for item in figures.campaign_groups]


def test_cooling_off_and_replies_received(db_session: Session) -> None:
    """A recently contacted lead is cooling off; a bounce notice is not a reply."""
    campaign = make_campaign(db_session)
    make_campaign_lead(
        db_session,
        campaign=campaign,
        person=make_person(db_session, last_contacted_at=NOW - timedelta(days=1)),
    )
    thread = make_mail_thread(db_session, campaign=campaign)
    make_inbound_message(db_session, thread=thread, received_at=EARLIER)
    make_bounce_record(
        db_session, inbound=make_inbound_message(db_session, thread=thread, received_at=EARLIER)
    )
    rep = _owner(db_session, campaign)

    today = dashboard.get_dashboard(db_session, rep, date_from=TODAY, date_to=TODAY)
    before = dashboard.get_dashboard(
        db_session, rep, date_from=date(2026, 11, 1), date_to=date(2026, 11, 30)
    )

    assert (today.cooling_off_leads, today.replies_received, before.replies_received) == (1, 1, 0)


def _client(session: Session, app: FastAPI, user: User) -> CsrfTestClient:
    """A client signed in as the user through a real session cookie."""
    client = CsrfTestClient(app)
    token, _ = core_services.create_session(session, user)
    client.cookies.set(get_settings().session_cookie_name, token)
    return client


def test_a_rep_sees_only_owned_campaigns_and_an_admin_all(
    db_session: Session, app: FastAPI
) -> None:
    """Another rep's campaign is absent and 404, even with a view grant; an admin sees it."""
    campaign = make_campaign(db_session)
    person, _ = _lead(db_session, campaign, Status.SENT)
    other = make_user(db_session)
    db_session.add(RepViewAccess(viewer_id=other.id, target_id=campaign.owner_id))
    db_session.flush()
    admin = make_user(db_session, role=UserRole.ADMIN)
    base = f"/notifications/dashboard/campaigns/{campaign.id}"
    paths = (base, f"{base}/leads", f"{base}/leads/{person.id}")

    rep_client = _client(db_session, app, other)
    assert [rep_client.get(path).status_code for path in paths] == [404, 404, 404]
    assert rep_client.get("/notifications/dashboard/campaigns").json()["total"] == 0
    assert rep_client.get("/notifications/dashboard").json()["total_campaigns"] == 0

    admin_client = _client(db_session, app, admin)
    assert [admin_client.get(path).status_code for path in paths] == [200, 200, 200]
    assert admin_client.get("/notifications/dashboard/campaigns").json()["total"] == 1


def test_a_backwards_date_range_is_422(db_session: Session, app: FastAPI) -> None:
    """The route refuses a range whose start is after its end."""
    client = _client(db_session, app, make_user(db_session))

    response = client.get("/notifications/dashboard?date_from=2026-12-05&date_to=2026-12-01")

    assert response.status_code == 422


def test_sent_emails_are_counted_by_industry_in_the_actors_scope(db_session: Session) -> None:
    """Follow-ups count; spelling variants merge; "Unknown" and no company are one group."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    mailbox = make_mailbox(db_session)
    leads = (
        ("Software", (Status.SENT, Status.SENT)),
        ("Software", (Status.SENT,)),
        ("  SOFTWARE ", (Status.SENT, Status.PLANNED)),
        ("Unknown", (Status.SENT,)),
        (None, (Status.SENT,)),
        ("Retail", (Status.PLANNED,)),
    )
    for industry, statuses in leads:
        person, _ = _lead(db_session, campaign, *statuses, mailbox=mailbox)
        if industry is not None:
            person.company_id = make_company(db_session, industry=industry).id
    other = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, other, Status.SENT)
    db_session.flush()

    figures = dashboard.get_dashboard(db_session, _owner(db_session, campaign))

    assert [(item.industry, item.count) for item in figures.industries] == [
        ("Software", 4),
        (None, 2),
    ]


def test_email_activity_counts_each_day_of_the_last_seven(db_session: Session) -> None:
    """Sent, the final failed attempt and replies land on their day; bounces are not replies."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    mailbox = make_mailbox(db_session)
    person, _ = _lead(db_session, campaign, Status.SENT, mailbox=mailbox)
    _, rows = _lead(db_session, campaign, Status.FAILED, mailbox=mailbox)
    # Only the last attempt dates the failure.
    for number, days_ago in ((1, 5), (4, 2)):
        at = NOW - timedelta(days=days_ago)
        make_send_attempt(
            db_session, message=rows[0], attempt_number=number, started_at=at, finished_at=at
        )
    thread = make_mail_thread(db_session, campaign=campaign, person=person, mailbox=mailbox)
    yesterday = NOW - timedelta(days=1)
    make_inbound_message(db_session, thread=thread, received_at=yesterday)
    bounce = make_inbound_message(db_session, thread=thread, received_at=yesterday)
    make_bounce_record(db_session, inbound=bounce)
    other = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, other, Status.SENT)

    rep = _owner(db_session, campaign)
    days = dashboard.get_activity(db_session, rep).points

    last_seven = [TODAY - timedelta(days=back) for back in range(6, -1, -1)]
    assert [item.start for item in days] == last_seven
    busy = {
        item.start: (item.sent, item.failed, item.replies)
        for item in days
        if item.sent or item.failed or item.replies
    }
    assert busy == {
        TODAY - timedelta(days=2): (0, 1, 0),
        TODAY - timedelta(days=1): (0, 0, 1),
        TODAY: (1, 0, 0),
    }


def test_weekly_activity_is_seven_full_days_ending_today(db_session: Session) -> None:
    """Six days ago is in the newest week, seven days ago in the one before."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    for days_ago in (0, 6, 7, 13, 14, 55, 56):
        _lead(db_session, campaign, Status.SENT, sent_at=NOW - timedelta(days=days_ago))
    rep = _owner(db_session, campaign)

    weeks = dashboard.get_activity(db_session, rep, ActivityPeriod.WEEK).points

    assert [item.start for item in weeks] == [
        TODAY - timedelta(days=6 + 7 * back) for back in range(7, -1, -1)
    ]
    # The email of 56 days ago is one day older than the chart.
    assert [item.sent for item in weeks] == [1, 0, 0, 0, 0, 1, 2, 2]


def test_funnel_counts_each_lead_once_per_stage(db_session: Session) -> None:
    """Emailed leads stay eligible; an auto-reply is no reply; a corrected label counts."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    mailbox = make_mailbox(db_session)
    make_person(db_session)  # no address and in no campaign: only in the all-campaigns total
    waiting, _ = _lead(db_session, campaign, mailbox=mailbox)
    make_person_email(db_session, person=waiting)
    _lead(db_session, campaign, mailbox=mailbox)  # no address: not eligible
    replies = (
        (),
        ((ReplyCategory.INTERESTED, None), (ReplyCategory.INTERESTED, None)),
        ((ReplyCategory.OUT_OF_OFFICE, None),),
        ((ReplyCategory.INTERESTED, ReplyCategory.NOT_NOW),),
        ((ReplyCategory.NOT_INTERESTED, ReplyCategory.INTERESTED),),
    )
    for found in replies:
        person, _ = _lead(db_session, campaign, Status.SENT, Status.SENT, mailbox=mailbox)
        person.last_contacted_at = EARLIER  # cooling off
        thread = make_mail_thread(db_session, campaign=campaign, person=person, mailbox=mailbox)
        for category, ai_category in found:
            inbound = make_inbound_message(db_session, thread=thread)
            make_reply_classification(
                db_session, inbound=inbound, category=category, ai_category=ai_category
            )
    db_session.flush()
    rep = _owner(db_session, campaign)

    one = dashboard_funnel.get_funnel(db_session, rep, campaign.id)
    every = dashboard_funnel.get_funnel(db_session, rep)

    assert (one.total, one.eligible, one.emailed, one.replied, one.interested) == (7, 6, 5, 3, 2)
    assert (every.total, every.eligible, every.emailed) == (8, 6, 5)
    assert [item.id for item in one.campaigns] == [campaign.id]


def test_funnel_of_another_reps_campaign_is_not_found(db_session: Session) -> None:
    """A rep cannot choose a campaign they do not own, and its emails are not counted."""
    mine = make_campaign(db_session, status=CampaignStatus.RUNNING)
    other = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, other, Status.SENT)
    rep = _owner(db_session, mine)

    with pytest.raises(CampaignNotFoundError):
        dashboard_funnel.get_funnel(db_session, rep, other.id)
    assert dashboard_funnel.get_funnel(db_session, rep).emailed == 0


def test_company_sizes_count_each_emailed_lead_once(db_session: Session) -> None:
    """Saved ranges place leads; follow-ups count once; no size is counted apart."""
    ranges = (
        (SizeProfileKey.SMB, 1, 200),
        (SizeProfileKey.MID_MARKET, 201, 1000),
        (SizeProfileKey.ENTERPRISE, 1001, None),
    )
    for key, low, high in ranges:
        make_size_profile(db_session, key=key, min_employees=low, max_employees=high)
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    mailbox = make_mailbox(db_session)
    for employees, has_replied in ((1, True), (200, False), (201, False), (None, False)):
        person, _ = _lead(db_session, campaign, Status.SENT, Status.SENT, mailbox=mailbox)
        person.company_id = make_company(db_session, employee_count=employees).id
        if has_replied:
            thread = make_mail_thread(db_session, campaign=campaign, person=person, mailbox=mailbox)
            inbound = make_inbound_message(db_session, thread=thread)
            make_reply_classification(db_session, inbound=inbound)
    _lead(db_session, campaign, Status.PLANNED, mailbox=mailbox)  # not emailed
    db_session.flush()

    sizes = dashboard.get_dashboard(db_session, _owner(db_session, campaign)).company_sizes

    assert [(group.key, group.emailed, group.replied) for group in sizes.groups] == [
        (SizeProfileKey.SMB, 2, 1),
        (SizeProfileKey.MID_MARKET, 1, 0),
        (SizeProfileKey.ENTERPRISE, 0, 0),
    ]
    assert sizes.unsized_emailed == 1


def test_monthly_is_twelve_months_and_yearly_starts_at_the_first_activity(
    db_session: Session,
) -> None:
    """Months stay at twelve; years cover three, or reach back to an older first email."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, campaign, Status.SENT)
    rep = _owner(db_session, campaign)

    years = dashboard.get_activity(db_session, rep, ActivityPeriod.YEAR).points
    assert [(item.start.year, item.sent) for item in years] == [(2024, 0), (2025, 0), (2026, 1)]

    _lead(db_session, campaign, Status.SENT, sent_at=datetime(2022, 3, 15, tzinfo=UTC))
    years = dashboard.get_activity(db_session, rep, ActivityPeriod.YEAR).points
    assert [(item.start.year, item.sent) for item in years] == [
        (2022, 1),
        (2023, 0),
        (2024, 0),
        (2025, 0),
        (2026, 1),
    ]
    months = dashboard.get_activity(db_session, rep, ActivityPeriod.MONTH).points
    assert [months[0].start, months[-1].start] == [date(2026, 1, 1), date(2026, 12, 1)]
    assert sum(item.sent for item in months) == 1


def test_the_date_range_includes_both_end_days_in_full(db_session: Session) -> None:
    """IST midnight bounds the days; From only, To only, all time and an empty range."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    mailbox = make_mailbox(db_session)
    # 1 November starts at 18:30 UTC on 31 October; 30 November ends at 18:30 UTC.
    first_minute = datetime(2026, 10, 31, 18, 30, tzinfo=UTC)
    after_last = datetime(2026, 11, 30, 18, 30, tzinfo=UTC)
    minute = timedelta(minutes=1)
    for sent_at in (first_minute - minute, first_minute, after_last - minute, after_last):
        _lead(db_session, campaign, Status.SENT, sent_at=sent_at, mailbox=mailbox)
    rep = _owner(db_session, campaign)

    def sent(first: date | None, last: date | None) -> int:
        found = dashboard.get_dashboard(db_session, rep, date_from=first, date_to=last)
        return found.emails_sent

    start, end = date(2026, 11, 1), date(2026, 11, 30)
    assert sent(start, end) == 2
    assert sent(start, None) == 3
    assert sent(None, end) == 3
    assert sent(None, None) == 4
    assert sent(date(2025, 1, 1), date(2025, 1, 31)) == 0


def test_one_date_range_filters_leads_campaigns_and_activity(db_session: Session) -> None:
    """Records are picked by their own date; 7-day weeks count back from the last day."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, _ = _lead(db_session, campaign, Status.SENT, sent_at=NOW - timedelta(days=10))
    make_person(db_session)  # added today, in no campaign
    rep = _owner(db_session, campaign)
    today_only = DateRange(TODAY, TODAY)
    before = DateRange(None, TODAY - timedelta(days=1))

    figures = dashboard.get_dashboard(db_session, rep, date_from=TODAY, date_to=TODAY)
    assert (figures.total_campaigns, figures.total_leads) == (1, 2)
    assert (figures.new_campaigns, figures.new_leads) == (1, 2)
    assert dashboard_funnel.get_funnel(db_session, rep, None, today_only).total == 2
    assert dashboard_funnel.get_funnel(db_session, rep, None, before).total == 0
    listed = dashboard_leads.list_campaigns(db_session, rep, limit=10, offset=0, dates=before)
    assert listed.total == 0

    dates = DateRange(TODAY - timedelta(days=10), TODAY + timedelta(days=30))
    weeks = dashboard.get_activity(db_session, rep, ActivityPeriod.WEEK, dates).points
    assert [(item.first_day, item.last_day, item.partial, item.sent) for item in weeks] == [
        (TODAY - timedelta(days=10), TODAY - timedelta(days=7), True, 1),
        (TODAY - timedelta(days=6), TODAY, False, 0),
    ]
    assert dashboard.get_activity(db_session, rep, dates=DateRange(date(2027, 1, 1))).points == []


def test_the_totals_stay_the_same_when_dates_change(db_session: Session) -> None:
    """The four top cards and the donut are all time; only the "new in these dates" counts move (T-731)."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, campaign, Status.SENT, sent_at=NOW - timedelta(days=10))
    make_person(db_session)  # added today, in no campaign
    rep = _owner(db_session, campaign)
    long_ago = DateRange(date(2020, 1, 1), date(2020, 1, 31))

    everything = dashboard.get_dashboard(db_session, rep)
    nothing = dashboard.get_dashboard(
        db_session, rep, date_from=long_ago.first, date_to=long_ago.last
    )
    from_today = dashboard.get_dashboard(db_session, rep, date_from=TODAY)

    for field in (
        "total_campaigns",
        "total_leads",
        "total_emails_sent",
        "total_test_emails_sent",
        "total_replies_received",
        "running_campaigns",
        "cooling_off_leads",
    ):
        assert getattr(nothing, field) == getattr(everything, field), field
        assert getattr(from_today, field) == getattr(everything, field), field
    assert nothing.campaign_groups == everything.campaign_groups
    assert sum(item.count for item in nothing.campaign_groups) == nothing.total_campaigns
    # The counts for the chosen days are separate numbers.
    assert (nothing.new_campaigns, nothing.new_leads, nothing.emails_sent) == (0, 0, 0)
    assert (everything.new_campaigns, everything.new_leads) == (
        everything.total_campaigns,
        everything.total_leads,
    )
    assert from_today.new_campaigns == 1 and from_today.new_leads >= 1


# --- Leads approached and follow-ups on the email activity chart (T-737) -----------------------


def test_one_lead_with_two_emails_in_a_day_counts_once_and_one_is_a_follow_up(
    db_session: Session,
) -> None:
    """A lead with a first email and a follow-up on one day: approached 1, sent 2, follow-ups 1."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, campaign, Status.SENT, Status.SENT, sent_at=NOW)
    rep = _owner(db_session, campaign)

    today = dashboard.get_activity(db_session, rep).points[-1]

    assert (today.leads_approached, today.sent, today.follow_ups) == (1, 2, 1)


def test_a_failed_email_then_sent_counts_the_lead_once_and_is_not_failed(
    db_session: Session,
) -> None:
    """A retried email that was finally sent is Sent only; a sent plus a failed email is one lead."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    mailbox = make_mailbox(db_session)
    # Retried: the first attempt failed, a later one worked, so the row is `sent`.
    _, retried = _lead(db_session, campaign, Status.SENT, mailbox=mailbox, sent_at=NOW)
    make_send_attempt(db_session, message=retried[0], attempt_number=1, started_at=NOW, finished_at=NOW)
    # Another lead: a first email sent and a follow-up that failed for good, on the same day.
    _, mixed = _lead(db_session, campaign, Status.SENT, Status.FAILED, mailbox=mailbox, sent_at=NOW)
    make_send_attempt(db_session, message=mixed[1], attempt_number=4, started_at=NOW, finished_at=NOW)
    rep = _owner(db_session, campaign)

    today = dashboard.get_activity(db_session, rep).points[-1]

    assert (today.sent, today.failed) == (2, 1)
    assert today.leads_approached == 2  # two different leads, however many emails each had
    assert today.follow_ups == 0  # both sent emails are first emails


def test_a_lead_emailed_on_two_days_of_a_week_counts_once_in_the_week(db_session: Session) -> None:
    """The week counts different leads over all 7 days, not the sum of the daily numbers."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _, rows = _lead(db_session, campaign, Status.SENT, Status.SENT, sent_at=NOW)
    earlier = NOW - timedelta(days=2)
    rows[1].scheduled_for = earlier
    rows[1].sent_at = earlier
    db_session.flush()
    rep = _owner(db_session, campaign)

    days = dashboard.get_activity(db_session, rep, ActivityPeriod.DAY).points
    week = dashboard.get_activity(db_session, rep, ActivityPeriod.WEEK).points[-1]

    assert sum(point.leads_approached for point in days) == 2  # one lead on each of two days
    assert (week.leads_approached, week.sent, week.follow_ups) == (1, 2, 1)


def test_first_emails_plus_follow_ups_equal_sent(db_session: Session) -> None:
    """Every sent email is a first email or a follow-up; follow-ups never exceed sent."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, campaign, Status.SENT, Status.SENT, Status.SENT, sent_at=NOW)
    _lead(db_session, campaign, Status.SENT, sent_at=NOW)
    _lead(db_session, campaign, Status.SENT, Status.SENT, sent_at=NOW)
    rep = _owner(db_session, campaign)

    today = dashboard.get_activity(db_session, rep).points[-1]

    first_emails = today.sent - today.follow_ups
    assert (today.sent, today.follow_ups, first_emails) == (6, 3, 3)
    assert today.leads_approached == 3


# --- Email progress of each lead and of the campaign (T-738) -----------------------------------


def _page(db: Session, rep: User, campaign: Campaign):  # noqa: ANN202
    """The lead list of the campaign with the email progress filled in."""
    page = dashboard_leads.list_leads(
        db, rep, campaign.id, search=None, status=None, limit=50, offset=0
    )
    return dashboard_progress.attach_progress(db, rep, campaign.id, page)


def _states(item) -> list[tuple[str, str]]:  # noqa: ANN001
    """(step, state) of every circle of one lead."""
    return [(step.step, step.state.value) for step in item.progress]


def _short_lead(db: Session, campaign: Campaign, statuses: list[Status], **fields: object):  # noqa: ANN202
    """A lead whose sequence has only as many emails as there are statuses."""
    person = make_person(db, first_name="Ada", last_name=fields.pop("last_name", "Short"))
    lead = make_campaign_lead(db, campaign=campaign, person=person, **fields)
    sequence = make_email_sequence(db, campaign_lead=lead, status=SequenceStatus.APPROVED)
    mailbox = make_mailbox(db)
    for step, status in zip(STEPS, statuses, strict=False):
        draft = make_email_draft(db, sequence=sequence, step=step)
        row: dict[str, object] = {"status": status, "planned_for": NOW + timedelta(days=3)}
        if status is Status.SENT:
            row |= {"scheduled_for": EARLIER, "sent_at": EARLIER}
        if status is Status.FAILED:
            row["attempts"] = 4
        make_outreach_message(db, draft=draft, mailbox=mailbox, **row)
    return person


def test_each_email_of_a_lead_is_sent_failed_stopped_or_waiting(db_session: Session) -> None:
    """Sent, failed, a cancelled follow-up (stopped) and a planned one (waiting), in order."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, campaign, Status.SENT, Status.FAILED, Status.CANCELLED, last_name="A")
    _lead(db_session, campaign, Status.SENT, Status.PLANNED, last_name="B")
    rep = _owner(db_session, campaign)

    by_name = {item.name.split()[-1]: item for item in _page(db_session, rep, campaign).items}

    assert _states(by_name["A"]) == [
        ("first_email", "sent"),
        ("follow_up_1", "failed"),
        ("follow_up_2", "stopped"),
    ]
    # The second lead's third email has no queue row yet: waiting, like its planned follow-up 1.
    assert _states(by_name["B"]) == [
        ("first_email", "sent"),
        ("follow_up_1", "waiting"),
        ("follow_up_2", "waiting"),
    ]
    assert by_name["A"].progress[1].reason == "No retries left"
    assert by_name["B"].progress[1].at is not None  # the time it is planned for


def test_a_failed_email_that_was_sent_later_shows_sent(db_session: Session) -> None:
    """A retry works on the same queue row: after an earlier failed attempt it is simply sent."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _, rows = _lead(db_session, campaign, Status.SENT)
    make_send_attempt(db_session, message=rows[0], attempt_number=1, started_at=EARLIER, finished_at=EARLIER)
    rep = _owner(db_session, campaign)

    item = _page(db_session, rep, campaign).items[0]

    assert _states(item)[0] == ("first_email", "sent")
    assert item.progress[0].at == EARLIER


def test_follow_ups_of_a_lead_who_replied_are_stopped_and_a_reply_circle_is_added(
    db_session: Session,
) -> None:
    """After a real reply the cancelled follow-ups are stopped (lead replied); the reply ends the list."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, _ = _lead(db_session, campaign, Status.SENT, Status.CANCELLED)
    _reply(db_session, campaign, person, ReplyCategory.INTERESTED)
    rep = _owner(db_session, campaign)

    item = _page(db_session, rep, campaign).items[0]

    assert _states(item) == [
        ("first_email", "sent"),
        ("follow_up_1", "stopped"),
        ("follow_up_2", "stopped"),  # no queue row and the lead replied: it will never be sent
        ("reply", "replied"),
    ]
    assert item.progress[1].reason == "Lead replied"


def test_the_progress_card_counts_every_lead_and_the_states_add_up(db_session: Session) -> None:
    """Counts cover all leads of the campaign; sent + failed + waiting + stopped = leads with the step."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _lead(db_session, campaign, Status.SENT, Status.FAILED, Status.CANCELLED)
    _lead(db_session, campaign, Status.SENT, Status.SENT, Status.PLANNED)
    _short_lead(db_session, campaign, [Status.SENT])  # only one email prepared
    _short_lead(db_session, campaign, [Status.FAILED, Status.PLANNED], last_name="Two")
    make_campaign_lead(db_session, campaign=campaign, person=make_person(db_session))  # no emails
    rep = _owner(db_session, campaign)

    progress = dashboard_progress.get_progress(db_session, rep, campaign.id)

    assert (progress.total_leads, progress.with_emails, progress.replied) == (5, 4, 0)
    by_step = {row.step: row for row in progress.steps}
    first = by_step["first_email"]
    assert (first.leads, first.sent, first.failed, first.waiting, first.stopped) == (4, 3, 1, 0, 0)
    for row in progress.steps:
        assert row.sent + row.failed + row.waiting + row.stopped == row.leads
    # Only three of the four leads have a second email, and two of them have a third.
    assert (by_step["follow_up_1"].leads, by_step["follow_up_2"].leads) == (3, 2)


def test_a_lead_with_no_sequence_has_no_circles_and_the_card_has_no_steps(
    db_session: Session,
) -> None:
    """No emails prepared: an empty progress list and no steps in the card."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    make_campaign_lead(db_session, campaign=campaign, person=make_person(db_session))
    rep = _owner(db_session, campaign)

    item = _page(db_session, rep, campaign).items[0]
    progress = dashboard_progress.get_progress(db_session, rep, campaign.id)

    assert item.progress == []
    assert (progress.total_leads, progress.with_emails, progress.steps) == (1, 0, [])


def _reply_at(
    db: Session, campaign: Campaign, person: object, category: ReplyCategory, when: datetime
):  # noqa: ANN202
    """A stored reply received at `when`; returns the inbound message (its id is the reply id)."""
    thread = make_mail_thread(db, campaign=campaign, person=person)
    inbound = make_inbound_message(db, thread=thread, received_at=when)
    make_reply_classification(db, inbound=inbound, category=category)
    return inbound


def test_the_lead_list_carries_the_id_of_the_newest_real_reply_of_this_campaign(
    db_session: Session,
) -> None:
    """Two replies: the newest real one; another campaign's reply and a newer out-of-office never."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    other = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, _ = _lead(db_session, campaign, Status.SENT, last_name="Twice")
    older = _reply_at(db_session, campaign, person, ReplyCategory.NOT_NOW, EARLIER)
    newest = _reply_at(db_session, campaign, person, ReplyCategory.INTERESTED, EARLIER + timedelta(hours=2))
    _reply_at(db_session, campaign, person, ReplyCategory.OUT_OF_OFFICE, EARLIER + timedelta(hours=3))
    _reply_at(db_session, other, person, ReplyCategory.INTERESTED, EARLIER + timedelta(hours=4))
    single, _ = _lead(db_session, campaign, Status.SENT, last_name="Once")
    only = _reply_at(db_session, campaign, single, ReplyCategory.INTERESTED, EARLIER)
    silent, _ = _lead(db_session, campaign, Status.SENT, last_name="Silent")
    rep = _owner(db_session, campaign)

    items = {item.person_id: item for item in _page(db_session, rep, campaign).items}

    assert items[person.id].reply_id == newest.id != older.id
    reply_step = items[person.id].progress[-1]
    assert reply_step.step == "reply" and reply_step.at == newest.received_at
    assert items[single.id].reply_id == only.id
    assert items[silent.id].reply_id is None  # not replied: nothing to open
