"""Tests of the replies behind the dashboard's category bars on a real PostgreSQL (T-697).

Needed because the list a bar opens must always hold as many replies as the bar says, and a rep
must never see a reply of another rep's campaign, even by editing the address. Data is synthetic.
"""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from csrf_client import CsrfTestClient
from factories.campaigns import make_campaign, make_campaign_lead
from factories.core import make_user
from factories.leads import make_person
from factories.mail import (
    make_bounce_record,
    make_inbound_message,
    make_mail_thread,
    make_reply_classification,
)
from fastapi import FastAPI
from sqlalchemy.orm import Session

from app.campaigns.models import Campaign
from app.config import get_settings
from app.core import services as core_services
from app.core.models import User, UserRole
from app.db import get_session
from app.leads.models import Person
from app.main import app as real_app
from app.mail.models import ClassificationMethod, ReplyCategory
from app.notifications import dashboard, dashboard_replies

RECEIVED = datetime(2026, 12, 2, 6, 30, tzinfo=UTC)
ROUTE = "/notifications/dashboard/replies"


@pytest.fixture
def app(db_session: Session) -> Iterator[FastAPI]:
    """The real app wired to the test's rolled-back session."""

    def session_override() -> Iterator[Session]:
        yield db_session

    real_app.dependency_overrides[get_session] = session_override
    yield real_app
    real_app.dependency_overrides.clear()


def _client(session: Session, app: FastAPI, user: User) -> CsrfTestClient:
    """A client signed in as the user through a real session cookie."""
    client = CsrfTestClient(app)
    token, _ = core_services.create_session(session, user)
    client.cookies.set(get_settings().session_cookie_name, token)
    return client


def _lead(db: Session, campaign: Campaign, last_name: str) -> Person:
    """A lead of the campaign."""
    person = make_person(db, first_name="Ada", last_name=last_name)
    make_campaign_lead(db, campaign=campaign, person=person)
    return person


def _replies(
    db: Session,
    campaign: Campaign,
    person: Person,
    *categories: ReplyCategory,
    body: str = "Thanks",
) -> None:
    """One thread of the lead with a categorised reply per category, each a minute apart."""
    thread = make_mail_thread(db, campaign=campaign, person=person)
    for minutes, category in enumerate(categories):
        inbound = make_inbound_message(
            db, thread=thread, received_at=RECEIVED + timedelta(minutes=minutes), body_text=body
        )
        make_reply_classification(db, inbound=inbound, category=category)


def _list(db: Session, actor: User, category: ReplyCategory, **options: object):
    """The first page of a category."""
    values: dict[str, object] = {"search": None, "limit": 50, "offset": 0, **options}
    return dashboard_replies.list_replies(db, actor, category, **values)


def _owner(db: Session, campaign: Campaign) -> User:
    """The rep who owns the campaign."""
    return db.get(User, campaign.owner_id)


def test_the_list_holds_as_many_replies_as_the_bar(db_session: Session) -> None:
    """Every category is counted, two replies of one lead are both listed, a bounce is not."""
    campaign = make_campaign(db_session)
    ada = _lead(db_session, campaign, "Lovelace")
    grace = _lead(db_session, campaign, "Hopper")
    _replies(db_session, campaign, ada, ReplyCategory.NOT_NOW, ReplyCategory.NOT_NOW)
    _replies(db_session, campaign, grace, ReplyCategory.UNSUBSCRIBE)
    bounce_thread = make_mail_thread(db_session, campaign=campaign, person=grace)
    make_bounce_record(
        db_session, inbound=make_inbound_message(db_session, thread=bounce_thread)
    )
    rep = _owner(db_session, campaign)

    bars = dashboard.get_dashboard(db_session, rep).replies

    assert [bar.category for bar in bars] == list(ReplyCategory)
    for bar in bars:
        assert _list(db_session, rep, bar.category).category_replies == bar.count
        assert len(_list(db_session, rep, bar.category).items) == bar.count
    not_now = _list(db_session, rep, ReplyCategory.NOT_NOW)
    assert (not_now.category_replies, not_now.category_leads) == (2, 1)
    assert not_now.items[0].received_at > not_now.items[1].received_at


def test_a_persons_label_decides_the_list(db_session: Session) -> None:
    """A reply relabelled by hand is listed under the new label, not the AI's."""
    campaign = make_campaign(db_session)
    lead = _lead(db_session, campaign, "L")
    thread = make_mail_thread(db_session, campaign=campaign, person=lead)
    make_reply_classification(
        db_session,
        inbound=make_inbound_message(db_session, thread=thread),
        category=ReplyCategory.INTERESTED,
        ai_category=ReplyCategory.UNCLEAR,
        method=ClassificationMethod.MANUAL,
        confidence=None,
    )
    rep = _owner(db_session, campaign)

    assert _list(db_session, rep, ReplyCategory.INTERESTED).total == 1
    assert _list(db_session, rep, ReplyCategory.UNCLEAR).total == 0


def test_search_paging_and_a_short_plain_preview(db_session: Session) -> None:
    """Search matches the lead or campaign name; the preview drops the quote and is cut."""
    campaign = make_campaign(db_session, name="Finance 100%")
    body = "word " * 40 + "\n> our earlier email"
    _replies(db_session, campaign, _lead(db_session, campaign, "Lovelace"), ReplyCategory.OTHER)
    _replies(
        db_session, campaign, _lead(db_session, campaign, "Hopper"), ReplyCategory.OTHER, body=body
    )
    rep = _owner(db_session, campaign)

    found = _list(db_session, rep, ReplyCategory.OTHER, search="hopper")
    second = _list(db_session, rep, ReplyCategory.OTHER, limit=1, offset=1)

    assert (found.total, found.category_replies) == (1, 2)
    assert found.items[0].preview.endswith("…")
    assert len(found.items[0].preview) <= dashboard_replies.PREVIEW_LENGTH + 1
    assert "earlier" not in found.items[0].preview
    assert (second.total, len(second.items)) == (2, 1)
    assert _list(db_session, rep, ReplyCategory.OTHER, search="100%").total == 2
    assert _list(db_session, rep, ReplyCategory.OTHER, search="1_0").total == 0


def test_a_rep_sees_only_own_replies_and_an_admin_all(db_session: Session, app: FastAPI) -> None:
    """Editing the address shows nothing of another rep: empty list, and 404 for the lead."""
    campaign = make_campaign(db_session)
    person = _lead(db_session, campaign, "Lovelace")
    _replies(db_session, campaign, person, ReplyCategory.INTERESTED)
    other = _client(db_session, app, make_user(db_session))
    admin = _client(db_session, app, make_user(db_session, role=UserRole.ADMIN))
    lead_path = f"/notifications/dashboard/campaigns/{campaign.id}/leads/{person.id}"

    theirs = other.get(f"{ROUTE}?category=interested").json()
    everything = admin.get(f"{ROUTE}?category=interested").json()

    assert (theirs["items"], theirs["total"], theirs["category_replies"]) == ([], 0, 0)
    assert other.get(lead_path).status_code == 404
    assert (everything["total"], everything["items"][0]["name"]) == (1, "Ada Lovelace")
    assert admin.get(lead_path).status_code == 200


def test_an_unknown_category_is_422(db_session: Session, app: FastAPI) -> None:
    """A made-up category in the address is refused."""
    client = _client(db_session, app, make_user(db_session))

    assert client.get(f"{ROUTE}?category=nonsense").status_code == 422
