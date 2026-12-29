"""Tests for the one-time first-admin command (app.create_admin).

It is the only way to get the first account into a new deployment, so these check that it
creates a working admin, never touches existing accounts and never prints the password.
"""

from collections.abc import Iterator

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import create_admin
from app.audit.models import AuditLog
from app.audit.services import AuditAction
from app.core import services, user_services
from app.core.models import User, UserRole

EMAIL = "first.admin@example.com"
PASSWORD = "synthetic-Passw0rd!"


@pytest.fixture
def no_admins(db_session: Session) -> Iterator[Session]:
    """Demote any admin left in the shared test database; rolled back with the test."""
    for user in db_session.scalars(select(User).where(User.role == UserRole.ADMIN)):
        user.role = UserRole.REP
    db_session.flush()
    yield db_session


def _admins(db: Session) -> list[User]:
    """All admin users currently visible to the session."""
    return list(db.scalars(select(User).where(User.role == UserRole.ADMIN)))


def test_creates_an_admin_who_can_log_in(no_admins: Session) -> None:
    """Empty system: one active admin with a lower-cased email, audited, able to sign in."""
    assert user_services.create_first_admin(
        no_admins, email=f"  {EMAIL.upper()} ", password=PASSWORD
    )
    _, user = services.login(no_admins, EMAIL, PASSWORD, ip_address=None)
    assert (user.email, user.role, user.is_active, user.must_change_password) == (
        EMAIL,
        UserRole.ADMIN,
        True,
        False,
    )
    seeded = no_admins.scalars(
        select(AuditLog).where(
            AuditLog.action == AuditAction.ADMIN_SEEDED, AuditLog.object_id == str(user.id)
        )
    )
    assert len(list(seeded)) == 1


def test_second_run_changes_nothing(no_admins: Session) -> None:
    """An admin exists: returns False and keeps the first password, whatever is passed."""
    user_services.create_first_admin(no_admins, email=EMAIL, password=PASSWORD)
    before = _admins(no_admins)[0].password_hash
    assert not user_services.create_first_admin(
        no_admins, email="other@example.com", password="another-Passw0rd!"
    )
    assert [(a.email, a.password_hash) for a in _admins(no_admins)] == [(EMAIL, before)]


def test_non_admin_email_is_refused_and_untouched(no_admins: Session) -> None:
    """Email of a rep: raises and leaves that user's role and hash as they were."""
    rep = User(email=EMAIL, password_hash="not-a-real-hash", role=UserRole.REP)
    no_admins.add(rep)
    no_admins.flush()
    with pytest.raises(user_services.EmailAlreadyExistsError):
        user_services.create_first_admin(no_admins, email=EMAIL.upper(), password=PASSWORD)
    assert (rep.role, rep.password_hash) == (UserRole.REP, "not-a-real-hash")


@pytest.mark.parametrize(("email", "password"), [("no-at-sign", PASSWORD), (EMAIL, "too-short")])
def test_invalid_input_is_refused(no_admins: Session, email: str, password: str) -> None:
    """Bad email or short password: raises and creates no admin."""
    with pytest.raises(user_services.InvalidAdminCredentialsError):
        user_services.create_first_admin(no_admins, email=email, password=password)
    assert _admins(no_admins) == []


@pytest.mark.parametrize("missing", ["ADMIN_EMAIL", "ADMIN_PASSWORD"])
def test_missing_variable_exits_with_its_name(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], missing: str
) -> None:
    """One variable unset: exit 1, the message names it and never shows the password."""
    monkeypatch.setenv("ADMIN_EMAIL", EMAIL)
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    monkeypatch.delenv(missing)
    assert create_admin.main() == 1
    output = capsys.readouterr()
    assert missing in output.err
    assert PASSWORD not in output.out + output.err
