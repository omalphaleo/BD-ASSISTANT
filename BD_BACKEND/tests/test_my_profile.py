"""Tests for My Profile (T-720): own-account profile and preferences, password change limits and
the three bell-alert switches.

Needed because the page must only ever change the signed-in user's own data, must refuse role,
status, email and id, must slow down password guessing on change-password, must never echo a
password in an error body, and each switch must really stop new alerts of its kind. They drive
the real app.main.app with synthetic users; no real credentials or lead data are involved.
"""

from collections.abc import Iterator

import pytest
from csrf_client import CsrfTestClient
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.audit.services import AuditAction
from app.config import get_settings
from app.core import services
from app.core.models import User, UserRole
from app.core.passwords import hash_password
from app.db import get_session
from app.main import app as real_app
from app.notifications.alert_preferences import (
    SWITCH_FOR_TYPE,
    AlertSwitch,
    alert_enabled,
    switch_for,
)
from app.notifications.models import Notification, NotificationType
from app.notifications.services import notify

PASSWORD = "Current-Pass-12345"
NEW_PASSWORD = "A-brand-new-password-9"


@pytest.fixture
def app(db_session: Session) -> Iterator[FastAPI]:
    """The real app wired to the test's rolled-back database session."""

    def override() -> Iterator[Session]:
        yield db_session

    real_app.dependency_overrides[get_session] = override
    yield real_app
    real_app.dependency_overrides.clear()


def _make_user(session: Session, name: str, role: UserRole = UserRole.REP) -> User:
    """Insert an active synthetic user whose password is PASSWORD."""
    user = User(
        email=f"{name}@example.com",
        name=name.title(),
        password_hash=hash_password(PASSWORD),
        role=role,
    )
    session.add(user)
    session.flush()
    return user


def _client(session: Session, app: FastAPI, user: User) -> tuple[TestClient, str]:
    """A client signed in as the user (real session cookie), and that raw token."""
    client = CsrfTestClient(app)
    token, _ = services.create_session(session, user)
    client.cookies.set(get_settings().session_cookie_name, token)
    return client, token


def _preferences(**changes: object) -> dict[str, object]:
    """A full preferences body (all five fields) with the given changes."""
    body: dict[str, object] = {
        "time_zone": "Asia/Kolkata",
        "date_format": "d_mon_yyyy",
        "notify_approval_requests": True,
        "notify_send_failures": True,
        "notify_system": True,
    }
    body.update(changes)
    return body


def test_profile_returns_own_data_with_defaults(app: FastAPI, db_session: Session) -> None:
    """GET /users/me: own id, empty optional fields, default preferences, all switches on."""
    user = _make_user(db_session, "ada")
    client, _ = _client(db_session, app, user)

    body = client.get("/users/me").json()

    assert body["id"] == str(user.id)
    assert body["phone"] is None and body["last_login_at"] is None
    assert body["time_zone"] == "Asia/Kolkata" and body["date_format"] == "d_mon_yyyy"
    assert body["notify_approval_requests"] and body["notify_send_failures"]
    assert body["notify_system"]


@pytest.mark.parametrize("role", list(UserRole), ids=lambda r: r.value)
def test_rep_and_admin_both_save_their_own_profile_preferences_and_password(
    app: FastAPI, db_session: Session, role: UserRole
) -> None:
    """Both roles can save their own profile, preferences and password (T-729)."""
    user = _make_user(db_session, f"own-{role.value}", role)
    client, _ = _client(db_session, app, user)

    profile = client.patch("/users/me", json={"name": "Own Name", "job_title": "Lead"})
    prefs = client.patch("/users/me/preferences", json=_preferences(notify_system=False))
    password = client.post(
        "/auth/change-password",
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
    )

    assert (profile.status_code, prefs.status_code, password.status_code) == (200, 200, 204)
    assert profile.json()["role"] == role.value  # saving never changes the role


def test_not_added_is_never_saved(app: FastAPI, db_session: Session) -> None:
    """The "Not added" placeholder saves as empty for optional fields and is refused as a name."""
    user = _make_user(db_session, "placeholder")
    client, _ = _client(db_session, app, user)

    ok = client.patch(
        "/users/me",
        json={"name": "Real Name", "phone": "Not added", "job_title": " not ADDED ", "department": ""},
    )
    refused = client.patch("/users/me", json={"name": "Not added"})

    assert ok.status_code == 200
    body = ok.json()
    assert body["phone"] is None and body["job_title"] is None and body["department"] is None
    assert refused.status_code == 422
    db_session.refresh(user)
    assert user.phone is None and user.job_title is None and user.name == "Real Name"


def test_save_profile_changes_only_the_caller(app: FastAPI, db_session: Session) -> None:
    """PATCH /users/me updates the signed-in user's fields and leaves other users untouched."""
    caller = _make_user(db_session, "caller")
    other = _make_user(db_session, "other")
    client, _ = _client(db_session, app, caller)

    response = client.patch(
        "/users/me",
        json={
            "name": "  New Name ",
            "phone": "+91 98765-43210",
            "job_title": "Head of Sales",
            "department": "",
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert (body["name"], body["phone"], body["job_title"]) == (
        "New Name",
        "+91 98765-43210",
        "Head of Sales",
    )
    assert body["department"] is None  # empty clears it
    db_session.refresh(other)
    assert other.name == "Other" and other.phone is None
    audit = db_session.execute(
        select(AuditLog).where(AuditLog.action == AuditAction.USER_PROFILE_UPDATED.value)
    ).scalar_one()
    assert audit.actor_user_id == caller.id
    assert "98765" not in str(audit.summary)  # field names only, never the values


@pytest.mark.parametrize("field", ["role", "is_active", "email", "id", "status"])
def test_profile_save_refuses_role_status_email_and_id(
    app: FastAPI, db_session: Session, field: str
) -> None:
    """A body that names role, status, email or id is a 422 and changes nothing."""
    user = _make_user(db_session, "locked")
    client, _ = _client(db_session, app, user)

    response = client.patch("/users/me", json={"name": "Locked", field: "admin"})

    assert response.status_code == 422
    db_session.refresh(user)
    assert user.role == UserRole.REP and user.email == "locked@example.com"


@pytest.mark.parametrize(
    "body",
    [
        {"name": ""},
        {"name": "A", "phone": "12345"},  # too few digits
        {"name": "A", "phone": "1" * 16},  # too many digits
        {"name": "A", "phone": "98765 abc 4321"},  # letters
        {"name": "A", "job_title": "x" * 101},
        {"name": "A", "department": "x" * 101},
    ],
)
def test_profile_validation_is_enforced_on_the_server(
    app: FastAPI, db_session: Session, body: dict[str, str]
) -> None:
    """Missing name, a bad phone and over-long text are refused with a 422."""
    client, _ = _client(db_session, app, _make_user(db_session, "valid"))

    assert client.patch("/users/me", json=body).status_code == 422


def test_preferences_save_together_and_validate(app: FastAPI, db_session: Session) -> None:
    """PATCH /users/me/preferences saves zone, format and switches; a bad zone is a 422."""
    user = _make_user(db_session, "prefs")
    client, _ = _client(db_session, app, user)

    ok = client.patch(
        "/users/me/preferences",
        json=_preferences(time_zone="Europe/London", date_format="yyyy_mm_dd", notify_system=False),
    )
    bad_zone = client.patch("/users/me/preferences", json=_preferences(time_zone="Mars/Base"))
    bad_format = client.patch("/users/me/preferences", json=_preferences(date_format="yy-dd"))

    assert ok.status_code == 200
    assert ok.json()["time_zone"] == "Europe/London" and ok.json()["notify_system"] is False
    assert bad_zone.status_code == 422 and bad_format.status_code == 422
    db_session.refresh(user)
    assert user.date_format == "yyyy_mm_dd"


def test_login_stores_last_login(app: FastAPI, db_session: Session) -> None:
    """A successful login sets last_login_at; before that /users/me reports none."""
    user = _make_user(db_session, "loginuser")
    assert user.last_login_at is None

    services.login(db_session, user.email, PASSWORD, ip_address=None)

    assert user.last_login_at is not None


def test_wrong_current_password_is_400_then_limited_to_five_tries(
    app: FastAPI, db_session: Session
) -> None:
    """Five wrong current passwords are 400; the sixth try is 429, even with the right one."""
    user = _make_user(db_session, "guesser")
    client, _ = _client(db_session, app, user)
    wrong = {"current_password": "not-the-password", "new_password": NEW_PASSWORD}

    statuses = [client.post("/auth/change-password", json=wrong).status_code for _ in range(5)]
    blocked = client.post(
        "/auth/change-password",
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
    )

    assert statuses == [400] * 5
    assert blocked.status_code == 429
    db_session.refresh(user)
    assert services.verify_password(user.password_hash, PASSWORD)


def test_password_change_signs_out_other_sessions_only(app: FastAPI, db_session: Session) -> None:
    """After a change, the other session's token stops working and this one still works."""
    user = _make_user(db_session, "changer")
    client, token = _client(db_session, app, user)
    other_token, _ = services.create_session(db_session, user)

    response = client.post(
        "/auth/change-password",
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
    )

    assert response.status_code == 204
    assert services.get_active_session(db_session, token) is not None
    assert services.get_active_session(db_session, other_token) is None
    stale = CsrfTestClient(app)
    stale.cookies.set(get_settings().session_cookie_name, other_token)
    assert stale.get("/users/me").status_code == 401


def test_change_password_uses_the_session_user_not_a_body_id(
    app: FastAPI, db_session: Session
) -> None:
    """A user_id in the body is refused (422); the password changed is the caller's own."""
    caller = _make_user(db_session, "owner")
    victim = _make_user(db_session, "victim")
    client, _ = _client(db_session, app, caller)

    response = client.post(
        "/auth/change-password",
        json={
            "current_password": PASSWORD,
            "new_password": NEW_PASSWORD,
            "user_id": str(victim.id),
        },
    )

    assert response.status_code == 422
    db_session.refresh(victim)
    assert services.verify_password(victim.password_hash, PASSWORD)


def test_422_body_never_repeats_the_submitted_password(app: FastAPI, db_session: Session) -> None:
    """A too-short new password gives a 422 whose body holds neither password."""
    client, _ = _client(db_session, app, _make_user(db_session, "short"))
    secret_current = "the-secret-current-value"
    secret_new = "short-new"

    response = client.post(
        "/auth/change-password",
        json={"current_password": secret_current, "new_password": secret_new},
    )

    assert response.status_code == 422
    assert secret_new not in response.text and secret_current not in response.text
    assert "input" not in response.text


def test_failed_and_changed_audit_rows_hold_no_password(
    app: FastAPI, db_session: Session
) -> None:
    """The failed-attempt and the success audit rows carry no password text."""
    user = _make_user(db_session, "audited")
    client, _ = _client(db_session, app, user)
    client.post(
        "/auth/change-password",
        json={"current_password": "wrong-one-12345", "new_password": NEW_PASSWORD},
    )
    client.post(
        "/auth/change-password",
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
    )

    rows = db_session.execute(select(AuditLog).where(AuditLog.actor_user_id == user.id)).scalars()
    text = " ".join(f"{row.action} {row.summary}" for row in rows)

    assert AuditAction.USER_PASSWORD_CHANGE_FAILED.value in text
    assert AuditAction.USER_PASSWORD_CHANGED.value in text
    for secret in (PASSWORD, NEW_PASSWORD, "wrong-one-12345"):
        assert secret not in text


def test_anonymous_cannot_read_or_save_profile(app: FastAPI) -> None:
    """Nobody signed in: both profile routes are 401."""
    client = CsrfTestClient(app)

    assert client.get("/users/me").status_code == 401
    assert client.patch("/users/me", json={"name": "X"}).status_code == 401


# --- Bell-alert switches -------------------------------------------------------------------


def _alert_count(db: Session, user: User, kind: NotificationType) -> int:
    """How many alerts of this kind the user has."""
    return len(
        db.scalars(
            select(Notification).where(Notification.user_id == user.id, Notification.type == kind)
        ).all()
    )


def test_every_alert_type_belongs_to_exactly_one_switch_or_is_always_sent() -> None:
    """No alert type is outside the mapping; only the unsubscribe alert is always sent."""
    for kind in NotificationType:
        switch = switch_for(kind)
        if kind == NotificationType.UNMATCHED_UNSUBSCRIBE:
            assert switch is None
        else:
            assert isinstance(switch, AlertSwitch)
    assert set(SWITCH_FOR_TYPE) | {NotificationType.UNMATCHED_UNSUBSCRIBE} == set(NotificationType)


@pytest.mark.parametrize(
    ("switch", "kind"),
    [
        (AlertSwitch.APPROVAL_REQUESTS, NotificationType.APPROVAL_REQUESTED),
        (AlertSwitch.APPROVAL_REQUESTS, NotificationType.CHANGES_DECIDED),
        (AlertSwitch.SEND_FAILURES, NotificationType.FAILED_SEND),
        (AlertSwitch.SEND_FAILURES, NotificationType.CAMPAIGN_AUTO_PAUSED),
        (AlertSwitch.SYSTEM, NotificationType.NEW_REPLY),
        (AlertSwitch.SYSTEM, NotificationType.MAILBOX_DECIDED),
    ],
)
def test_switch_off_stops_new_alerts_of_its_kind_and_keeps_old_ones(
    db_session: Session, switch: AlertSwitch, kind: NotificationType
) -> None:
    """Off: notify() adds nothing for that kind; alerts made earlier stay; on again: alerts return."""
    user = _make_user(db_session, "switches")
    notify(db_session, user_id=user.id, type=kind, title="before")
    setattr(user, switch.value, False)
    db_session.flush()

    skipped = notify(db_session, user_id=user.id, type=kind, title="while off")
    setattr(user, switch.value, True)
    db_session.flush()
    resumed = notify(db_session, user_id=user.id, type=kind, title="after")

    assert skipped is None and resumed is not None
    assert _alert_count(db_session, user, kind) == 2  # "before" stayed, "while off" was never made


def test_a_switch_leaves_other_kinds_alone(db_session: Session) -> None:
    """Switching Email Sending Failures off does not stop approval or system alerts."""
    user = _make_user(db_session, "others")
    user.notify_send_failures = False
    db_session.flush()

    assert alert_enabled(db_session, user.id, NotificationType.FAILED_SEND) is False
    assert alert_enabled(db_session, user.id, NotificationType.APPROVAL_REQUESTED) is True
    assert alert_enabled(db_session, user.id, NotificationType.NEW_REPLY) is True


def test_unsubscribe_alerts_cannot_be_switched_off(db_session: Session) -> None:
    """With every switch off, the unmatched-unsubscribe alert is still created."""
    user = _make_user(db_session, "optout")
    user.notify_approval_requests = user.notify_send_failures = user.notify_system = False
    db_session.flush()

    alert = notify(
        db_session,
        user_id=user.id,
        type=NotificationType.UNMATCHED_UNSUBSCRIBE,
        title="Unsubscribe from a sender we could not match",
    )

    assert alert is not None


def test_switch_saved_through_the_api_stops_alerts_for_that_user_only(
    app: FastAPI, db_session: Session
) -> None:
    """One user saves a switch off through the API; their alert stops, another user's still arrives."""
    quiet = _make_user(db_session, "quiet")
    loud = _make_user(db_session, "loud")
    client, _ = _client(db_session, app, quiet)

    client.patch("/users/me/preferences", json=_preferences(notify_send_failures=False))
    first = notify(db_session, user_id=quiet.id, type=NotificationType.FAILED_SEND, title="x")
    second = notify(db_session, user_id=loud.id, type=NotificationType.FAILED_SEND, title="x")

    assert first is None and second is not None
    # The other two switches of the quiet user are untouched.
    assert notify(db_session, user_id=quiet.id, type=NotificationType.NEW_REPLY, title="y") is not None
    assert notify(db_session, user_id=quiet.id, type=NotificationType.APPROVAL_REQUESTED, title="z") is not None


@pytest.mark.parametrize("switch", list(AlertSwitch), ids=lambda s: s.value)
def test_each_switch_off_then_on_through_the_api(
    app: FastAPI, db_session: Session, switch: AlertSwitch
) -> None:
    """Each switch saved off blocks its types, saved on again lets them back; values persist."""
    user = _make_user(db_session, f"api-{switch.value}")
    client, _ = _client(db_session, app, user)
    types = [kind for kind, group in SWITCH_FOR_TYPE.items() if group == switch]

    client.patch("/users/me/preferences", json=_preferences(**{switch.value: False}))
    assert client.get("/users/me").json()[switch.value] is False
    assert all(not alert_enabled(db_session, user.id, kind) for kind in types)

    client.patch("/users/me/preferences", json=_preferences(**{switch.value: True}))
    assert client.get("/users/me").json()[switch.value] is True
    assert all(alert_enabled(db_session, user.id, kind) for kind in types)
