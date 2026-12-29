"""My Profile business logic: a user's own contact details, display preferences and alert switches.

Needed so the My Profile screen can save a person's own data through the API; the routes in
core.api call these functions and nothing here can touch another user, a role, a status, an
email or an id (the request schemas do not carry them, and the functions take the caller only).
Each change writes an audit row naming the fields changed, never their values: a phone number
is personal data and the audit log keeps no lead or personal detail beyond what is needed.
"""

from sqlalchemy.orm import Session

from app.audit import services as audit
from app.audit.services import AuditAction
from app.core.models import User
from app.core.schemas import UpdatePreferencesRequest, UpdateProfileRequest

PROFILE_FIELDS = ("name", "phone", "job_title", "department")
PREFERENCE_FIELDS = (
    "time_zone",
    "date_format",
    "notify_approval_requests",
    "notify_send_failures",
    "notify_system",
)


def update_own_profile(
    db: Session, user: User, body: UpdateProfileRequest, *, ip_address: str | None
) -> User:
    """Save the caller's name, phone, job title and department, audit it and commit.

    Args:
        db: Database session; committed by this function.
        user: The signed-in user (from the session, never from the request).
        body: The validated new values; an empty optional value clears the field.
        ip_address: Client IP for the audit log, or None if unknown.

    Returns:
        The updated user.
    """
    changed = [field for field in PROFILE_FIELDS if getattr(user, field) != getattr(body, field)]
    for field in changed:
        setattr(user, field, getattr(body, field))
    if changed:
        audit.record(
            db,
            action=AuditAction.USER_PROFILE_UPDATED,
            actor_user_id=user.id,
            object_type="user",
            object_id=str(user.id),
            summary={"fields": changed},
            ip_address=ip_address,
        )
    db.commit()
    return user


def update_own_preferences(
    db: Session, user: User, body: UpdatePreferencesRequest, *, ip_address: str | None
) -> User:
    """Save the caller's time zone, date format and three bell-alert switches together.

    Only changes how dates are displayed and which new bell alerts are created; stored dates,
    the sending schedule and old alerts are untouched.

    Args:
        db: Database session; committed by this function.
        user: The signed-in user (from the session).
        body: The validated preferences.
        ip_address: Client IP for the audit log, or None if unknown.

    Returns:
        The updated user.
    """
    changed = [
        field for field in PREFERENCE_FIELDS if getattr(user, field) != getattr(body, field)
    ]
    for field in changed:
        setattr(user, field, getattr(body, field))
    if changed:
        audit.record(
            db,
            action=AuditAction.USER_PREFERENCES_UPDATED,
            actor_user_id=user.id,
            object_type="user",
            object_id=str(user.id),
            summary={"fields": changed},
            ip_address=ip_address,
        )
    db.commit()
    return user
