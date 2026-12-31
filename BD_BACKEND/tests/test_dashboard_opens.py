"""Tests of the opened-email figures of the Dashboard (T-769) on a real PostgreSQL.

Needed because "opened" must follow the one shared rule (first non-bot open of a sent email, the
Inbox rule), count an email once however often it was opened, land on the day of its first open,
include leads who replied, never be implied by a reply, and respect the rep's own-campaign scope.
Data is synthetic; the clock is frozen at noon IST on 2026-12-02.
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta

import pytest
from factories.campaigns import (
    make_campaign,
    make_campaign_lead,
    make_email_draft,
    make_email_sequence,
)
from factories.core import make_user
from factories.leads import make_person
from factories.mail import make_inbound_message, make_mail_thread, make_reply_classification
from factories.outreach import freeze_clock_at, make_mailbox, make_outreach_message
from sqlalchemy.orm import Session

from app.campaigns.models import Campaign, CampaignStatus, SequenceStatus
from app.campaigns.services import CampaignNotFoundError
from app.content.models import EmailStructureStep
from app.core import clock
from app.core.models import User, UserRole
from app.leads.models import Person
from app.mail.models import OpenClientKind, OutreachMessageOpen
from app.notifications import dashboard, dashboard_leads, dashboard_progress
from app.notifications.schemas import ActivityPeriod, DashboardLeadStatus
from app.outreach.models import OutreachMessage, OutreachMessageStatus

NOW = datetime(2026, 12, 2, 6, 30, tzinfo=UTC)
TODAY = date(2026, 12, 2)
EARLIER = NOW - timedelta(hours=2)


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    """Freeze core.clock.now() at NOW for each test and undo it afterwards."""
    freeze_clock_at(NOW)
    yield
    clock.reset_offset()


def _sent_lead(
    db: Session, campaign: Campaign, *, sent_at: datetime = EARLIER, last_name: str = "Lovelace"
) -> tuple[Person, OutreachMessage]:
    """A lead whose first email was sent at `sent_at` (the follow-ups are not created)."""
    person = make_person(db, first_name="Ada", last_name=last_name)
    lead = make_campaign_lead(db, campaign=campaign, person=person)
    sequence = make_email_sequence(db, campaign_lead=lead, status=SequenceStatus.APPROVED)
    draft = make_email_draft(db, sequence=sequence, step=EmailStructureStep.FIRST_EMAIL)
    message = make_outreach_message(
        db,
        draft=draft,
        mailbox=make_mailbox(db),
        status=OutreachMessageStatus.SENT,
        planned_for=sent_at,
        scheduled_for=sent_at,
        sent_at=sent_at,
    )
    return person, message


def _open(
    db: Session,
    message: OutreachMessage,
    at: datetime,
    kind: OpenClientKind = OpenClientKind.OTHER,
) -> None:
    """Record one logo load of the email."""
    db.add(OutreachMessageOpen(outreach_message_id=message.id, opened_at=at, client_kind=kind))
    db.flush()


def _reply(db: Session, campaign: Campaign, person: Person) -> None:
    """A real, classified reply of the lead in the campaign."""
    thread = make_mail_thread(db, campaign=campaign, person=person)
    inbound = make_inbound_message(db, thread=thread, received_at=NOW)
    make_reply_classification(db, inbound=inbound)


def _owner(db: Session, campaign: Campaign) -> User:
    """The rep who owns the campaign."""
    owner = db.get(User, campaign.owner_id)
    assert owner is not None
    return owner


def _today(db: Session, actor: User) -> object:
    """Today's point of the daily activity chart."""
    return next(item for item in dashboard.get_activity(db, actor).points if item.start == TODAY)


def _opened_page(db: Session, actor: User, campaign: Campaign) -> object:
    """The campaign's lead list filtered to leads with an opened email."""
    return dashboard_leads.list_leads(
        db, actor, campaign.id, search=None, status=None, opened_only=True, limit=50, offset=0
    )


def test_no_open_gives_zero_everywhere(db_session: Session) -> None:
    """A sent email nobody opened adds nothing to any opened figure."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _sent_lead(db_session, campaign)
    rep = _owner(db_session, campaign)

    assert dashboard_leads.get_campaign(db_session, rep, campaign.id).opened == 0
    assert _today(db_session, rep).opened == 0
    progress = dashboard_progress.get_progress(db_session, rep, campaign.id)
    assert (progress.opened, [step.opened for step in progress.steps]) == (0, [0])


def test_one_open_counts_in_every_place(db_session: Session) -> None:
    """One human open: the chart, card, step, filter and the lead's circle all see it."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, message = _sent_lead(db_session, campaign)
    _sent_lead(db_session, campaign, last_name="Unopened")
    opened_at = NOW - timedelta(hours=1)
    _open(db_session, message, opened_at)
    rep = _owner(db_session, campaign)

    assert _today(db_session, rep).opened == 1
    assert dashboard_leads.get_campaign(db_session, rep, campaign.id).opened == 1
    progress = dashboard_progress.get_progress(db_session, rep, campaign.id)
    assert progress.opened == 1
    assert (progress.steps[0].sent, progress.steps[0].opened) == (2, 1)
    page = _opened_page(db_session, rep, campaign)
    assert [item.person_id for item in page.items] == [person.id]
    page = dashboard_progress.attach_progress(db_session, rep, campaign.id, page)
    assert page.items[0].progress[0].opened_at == opened_at


def test_several_opens_of_one_email_count_once_at_the_first_open(db_session: Session) -> None:
    """Three loads (one a bot, one a proxy) are one opened email dated by the first human load."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _, message = _sent_lead(db_session, campaign)
    first_human = NOW - timedelta(hours=1)
    _open(db_session, message, NOW - timedelta(minutes=90), OpenClientKind.BOT)  # ignored
    _open(db_session, message, first_human, OpenClientKind.PROXY)  # a possible open: counts
    _open(db_session, message, NOW - timedelta(minutes=5))
    rep = _owner(db_session, campaign)

    assert _today(db_session, rep).opened == 1
    assert dashboard_leads.get_campaign(db_session, rep, campaign.id).opened == 1
    page = _opened_page(db_session, rep, campaign)
    page = dashboard_progress.attach_progress(db_session, rep, campaign.id, page)
    assert page.total == 1
    assert page.items[0].progress[0].opened_at == first_human


def test_a_bot_only_open_is_not_an_open(db_session: Session) -> None:
    """Loads by link scanners and crawlers alone leave the email unopened."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _, message = _sent_lead(db_session, campaign)
    _open(db_session, message, NOW - timedelta(hours=1), OpenClientKind.BOT)
    rep = _owner(db_session, campaign)

    assert _today(db_session, rep).opened == 0
    assert dashboard_leads.get_campaign(db_session, rep, campaign.id).opened == 0


def test_an_email_opened_on_a_later_day_counts_on_that_day(db_session: Session) -> None:
    """Sent two days ago, first opened today: today has 1 opened and 0 sent; nothing is capped."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _, message = _sent_lead(db_session, campaign, sent_at=NOW - timedelta(days=2))
    _open(db_session, message, NOW - timedelta(hours=1))
    rep = _owner(db_session, campaign)

    days = {item.start: item for item in dashboard.get_activity(db_session, rep).points}

    sent_day = days[TODAY - timedelta(days=2)]
    assert (sent_day.sent, sent_day.opened) == (1, 0)
    assert (days[TODAY].sent, days[TODAY].opened) == (0, 1)
    # The other periods read the same events.
    week = dashboard.get_activity(db_session, rep, ActivityPeriod.WEEK).points
    assert sum(item.opened for item in week) == 1


def test_an_opened_and_replied_lead_still_counts_as_opened(db_session: Session) -> None:
    """The lead who opened and then replied is in Opened and still in Replied, numbers unchanged."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, message = _sent_lead(db_session, campaign)
    _open(db_session, message, NOW - timedelta(hours=1))
    _reply(db_session, campaign, person)
    rep = _owner(db_session, campaign)

    item = dashboard_leads.get_campaign(db_session, rep, campaign.id)
    assert (item.opened, item.replied, item.not_replied) == (1, 1, 0)
    page = _opened_page(db_session, rep, campaign)
    assert [(row.person_id, row.status) for row in page.items] == [
        (person.id, DashboardLeadStatus.REPLIED)
    ]


def test_a_reply_without_an_open_does_not_make_the_email_opened(db_session: Session) -> None:
    """A lead who replied but has no recorded open is replied, not opened."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    person, _ = _sent_lead(db_session, campaign)
    _reply(db_session, campaign, person)
    rep = _owner(db_session, campaign)

    item = dashboard_leads.get_campaign(db_session, rep, campaign.id)
    assert (item.opened, item.replied) == (0, 1)
    assert _today(db_session, rep).opened == 0
    assert _opened_page(db_session, rep, campaign).total == 0


def test_another_rep_does_not_see_the_opens_but_an_admin_does(db_session: Session) -> None:
    """A rep's chart and campaign figures cover their own campaigns only; admins see the team."""
    campaign = make_campaign(db_session, status=CampaignStatus.RUNNING)
    _, message = _sent_lead(db_session, campaign)
    _open(db_session, message, NOW - timedelta(hours=1))
    stranger = make_user(db_session, role=UserRole.REP)
    admin = make_user(db_session, role=UserRole.ADMIN)

    assert _today(db_session, stranger).opened == 0
    assert _today(db_session, admin).opened == 1
    with pytest.raises(CampaignNotFoundError):
        dashboard_leads.get_campaign(db_session, stranger, campaign.id)
    with pytest.raises(CampaignNotFoundError):
        dashboard_progress.get_progress(db_session, stranger, campaign.id)
    assert dashboard_leads.get_campaign(db_session, admin, campaign.id).opened == 1
