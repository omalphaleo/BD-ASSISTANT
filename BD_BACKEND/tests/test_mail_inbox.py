"""Tests of GET /replies/inbox: replies plus opened-but-unanswered emails (T-758).

Needed because the Inbox must show a sent email the lead opened even when they never replied,
once per email, leave out bot loads, give way to a reply or an unsubscribe, keep the Replies
visibility rule and add the "opened" filter. Real PostgreSQL, real session cookies, synthetic data.
"""

from collections.abc import Iterator
from datetime import timedelta

import pytest
from csrf_client import CsrfTestClient
from factories.compliance import make_opt_out
from factories.core import make_user
from factories.mail import (
    SentSequence,
    make_inbound_message,
    make_outbox_message,
    make_reply_classification,
    make_sent_sequence,
)
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core import services
from app.core.clock import now
from app.core.models import RepViewAccess, User, UserRole
from app.db import get_session
from app.mail.models import OpenClientKind, OutreachMessageOpen, ReplyCategory
from app.main import app as real_app


@pytest.fixture
def app(db_session: Session) -> Iterator[FastAPI]:
    """The real app on the test's session."""

    def session_override() -> Iterator[Session]:
        yield db_session

    real_app.dependency_overrides[get_session] = session_override
    yield real_app
    real_app.dependency_overrides.clear()


def _client(session: Session, app: FastAPI, user: User | None) -> TestClient:
    """A client signed in as the user through a real session cookie (or anonymous)."""
    client = CsrfTestClient(app)
    if user is not None:
        token, _ = services.create_session(session, user)
        client.cookies.set(get_settings().session_cookie_name, token)
    return client


def _owner(db: Session, sequence: SentSequence) -> User:
    """The campaign's owning rep."""
    owner = db.get(User, sequence.campaign.owner_id)
    assert owner is not None
    return owner


def _open(
    db: Session, sequence: SentSequence, kind: OpenClientKind = OpenClientKind.OTHER, *, minutes=0
) -> OutreachMessageOpen:
    """Record a logo load of the sent first email, `minutes` after it was sent."""
    row = OutreachMessageOpen(
        outreach_message_id=sequence.messages[0].id,
        client_kind=kind,
        opened_at=sequence.messages[0].sent_at + timedelta(minutes=minutes),
    )
    db.add(row)
    db.flush()
    return row


def _inbox(client: TestClient, query: str = "") -> dict:
    """The Inbox body for a query string."""
    response = client.get(f"/replies/inbox{query}")
    assert response.status_code == 200
    return response.json()


def test_requires_a_session(db_session: Session, app: FastAPI) -> None:
    """An anonymous request is refused."""
    assert _client(db_session, app, None).get("/replies/inbox").status_code == 401


def test_an_opened_email_without_a_reply_is_listed_once_with_its_first_open(
    db_session: Session, app: FastAPI
) -> None:
    """Three human opens give one row with the first open time, the lead, subject and campaign."""
    sequence = make_sent_sequence(db_session)
    make_outbox_message(db_session, message=sequence.messages[0], subject="Exact subject sent")
    first = _open(db_session, sequence, minutes=5)
    _open(db_session, sequence, minutes=30)
    _open(db_session, sequence, OpenClientKind.PROXY, minutes=60)

    body = _inbox(_client(db_session, app, _owner(db_session, sequence)))

    assert body["total"] == 1
    item = body["items"][0]
    assert item["kind"] == "opened"
    assert item["reply_id"] is None
    assert item["message_id"] == str(sequence.messages[0].id)
    assert item["subject"] == "Exact subject sent"
    assert item["campaign_name"] == sequence.campaign.name
    assert item["lead_email"] == sequence.address
    assert item["lead_name"] == f"{sequence.person.first_name} {sequence.person.last_name}"
    assert item["category"] is None
    assert item["opened_at"].startswith(first.opened_at.isoformat()[:19])
    assert item["unsubscribed"] is False


def test_bot_loads_do_not_count(db_session: Session, app: FastAPI) -> None:
    """An email only a bot loaded is not listed; a later human open lists it from that time."""
    sequence = make_sent_sequence(db_session)
    _open(db_session, sequence, OpenClientKind.BOT, minutes=1)
    client = _client(db_session, app, _owner(db_session, sequence))
    assert _inbox(client)["total"] == 0

    human = _open(db_session, sequence, minutes=20)
    body = _inbox(client)
    assert body["total"] == 1
    assert body["items"][0]["opened_at"].startswith(human.opened_at.isoformat()[:19])


def test_a_reply_replaces_the_opened_row(db_session: Session, app: FastAPI) -> None:
    """Once the lead replied, only the reply row is listed, not an Opened row as well."""
    sequence = make_sent_sequence(db_session)
    _open(db_session, sequence)
    inbound = make_inbound_message(db_session, thread=sequence.thread, subject="Re: Hello")
    make_reply_classification(db_session, inbound=inbound, category=ReplyCategory.INTERESTED)

    body = _inbox(_client(db_session, app, _owner(db_session, sequence)))

    assert [item["kind"] for item in body["items"]] == ["reply"]
    assert body["items"][0]["category"] == "interested"


def test_an_unsubscribed_lead_reads_unsubscribed_not_opened(
    db_session: Session, app: FastAPI
) -> None:
    """An opted-out lead keeps the row flagged unsubscribed, and the Opened filter leaves it out."""
    sequence = make_sent_sequence(db_session)
    _open(db_session, sequence)
    make_opt_out(db_session, email_normalized=sequence.address)
    client = _client(db_session, app, _owner(db_session, sequence))

    assert _inbox(client)["items"][0]["unsubscribed"] is True
    assert _inbox(client, "?opened=true")["total"] == 0


def test_filters_opened_replies_and_mixed(db_session: Session, app: FastAPI) -> None:
    """All shows both kinds newest first; opened=true only opened; a category only replies."""
    replied, quiet = make_sent_sequence(db_session), make_sent_sequence(db_session)
    owner = _owner(db_session, replied)
    quiet.campaign.owner_id = owner.id
    inbound = make_inbound_message(
        db_session, thread=replied.thread, received_at=now() - timedelta(hours=2)
    )
    make_reply_classification(db_session, inbound=inbound, category=ReplyCategory.INTERESTED)
    _open(db_session, quiet, minutes=1)
    client = _client(db_session, app, owner)

    assert [i["kind"] for i in _inbox(client)["items"]] == ["opened", "reply"]
    assert [i["kind"] for i in _inbox(client, "?opened=true")["items"]] == ["opened"]
    assert [i["kind"] for i in _inbox(client, "?category=interested")["items"]] == ["reply"]
    assert [i["kind"] for i in _inbox(client, "?handled=false")["items"]] == ["reply"]
    assert _inbox(client, f"?campaign_id={quiet.campaign.id}")["total"] == 1


def test_paging_slices_the_merged_list(db_session: Session, app: FastAPI) -> None:
    """The total counts both kinds and limit/offset slice the merged, newest-first list."""
    sequences = [make_sent_sequence(db_session) for _ in range(3)]
    owner = _owner(db_session, sequences[0])
    for number, sequence in enumerate(sequences):
        sequence.campaign.owner_id = owner.id
        _open(db_session, sequence, minutes=number)
    client = _client(db_session, app, owner)

    page = _inbox(client, "?limit=2&offset=2")

    assert page["total"] == 3
    assert len(page["items"]) == 1


def test_visibility_follows_the_replies_rule(db_session: Session, app: FastAPI) -> None:
    """Owner, view-granted rep, lead owner and admin see it; a stranger does not."""
    sequence = make_sent_sequence(db_session)
    _open(db_session, sequence)
    viewer, lead_owner, stranger = (make_user(db_session) for _ in range(3))
    db_session.add(RepViewAccess(viewer_id=viewer.id, target_id=sequence.campaign.owner_id))
    sequence.person.owner_id = lead_owner.id
    db_session.flush()
    admin = make_user(db_session, role=UserRole.ADMIN)

    for user in (_owner(db_session, sequence), viewer, lead_owner, admin):
        assert _inbox(_client(db_session, app, user))["total"] == 1
    assert _inbox(_client(db_session, app, stranger))["total"] == 0
