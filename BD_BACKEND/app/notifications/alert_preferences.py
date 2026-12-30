"""Which bell-alert switch each alert type belongs to, and whether a user has it on (T-720).

Needed so "My Profile > Preferences & Notifications" can switch whole groups of alerts off for
one user while notify() (the only place that creates alerts, besides the always-sent unsubscribe
alert) stays one simple check. A switch only stops NEW bell alerts: old alerts stay, and the
email copies are made from an alert, so no alert means no email copy. mail and outreach never
import this; they reach alerts by task name or through notify() (ARCHITECTURE.md).
"""

from enum import StrEnum
from typing import Final
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.models import User
from app.notifications.models import NotificationType


class AlertSwitch(StrEnum):
    """The three switches on My Profile; the value is the users column that stores each one."""

    APPROVAL_REQUESTS = "notify_approval_requests"  # "Campaign Approval Requests"
    SEND_FAILURES = "notify_send_failures"  # "Email Sending Failures"
    SYSTEM = "notify_system"  # "System Notifications": everything else


# Types that no switch can turn off: an opt-out must always reach a person (D-080, compliance).
ALWAYS_SENT: Final = frozenset({NotificationType.UNMATCHED_UNSUBSCRIBE})

SWITCH_FOR_TYPE: Final[dict[NotificationType, AlertSwitch]] = {
    # Approval and review of campaigns, in both directions (request to admins, decision to rep).
    NotificationType.APPROVAL_REQUESTED: AlertSwitch.APPROVAL_REQUESTS,
    NotificationType.OVERRIDE_REQUESTED: AlertSwitch.APPROVAL_REQUESTS,
    NotificationType.OVERRIDE_DECIDED: AlertSwitch.APPROVAL_REQUESTS,
    NotificationType.CHANGES_SUBMITTED: AlertSwitch.APPROVAL_REQUESTS,
    NotificationType.CHANGES_DECIDED: AlertSwitch.APPROVAL_REQUESTS,
    # Email that could not go out, or sending that had to stop.
    NotificationType.FAILED_SEND: AlertSwitch.SEND_FAILURES,
    NotificationType.MAILBOX_NEEDS_RECONNECT: AlertSwitch.SEND_FAILURES,
    NotificationType.CAMPAIGN_AUTO_PAUSED: AlertSwitch.SEND_FAILURES,
    # Everything else.
    NotificationType.NEW_REPLY: AlertSwitch.SYSTEM,
    NotificationType.DRAFT_NEEDS_ATTENTION: AlertSwitch.SYSTEM,
    NotificationType.SLA_REMINDER: AlertSwitch.SYSTEM,
    NotificationType.MAILBOX_PENDING_APPROVAL: AlertSwitch.SYSTEM,
    NotificationType.MAILBOX_DECIDED: AlertSwitch.SYSTEM,
}


def switch_for(notification_type: NotificationType) -> AlertSwitch | None:
    """The switch an alert type belongs to, or None for an always-sent type.

    A type missing from the table falls under System Notifications, so a newly added alert type
    is never silently outside every switch.
    """
    if notification_type in ALWAYS_SENT:
        return None
    return SWITCH_FOR_TYPE.get(notification_type, AlertSwitch.SYSTEM)


def alert_enabled(db: Session, user_id: UUID, notification_type: NotificationType) -> bool:
    """True when this user should get a new bell alert of this type.

    A user who cannot be found is treated as enabled, so a missing row never hides an alert
    (the foreign key on notifications.user_id then reports the real problem).
    """
    switch = switch_for(notification_type)
    if switch is None:
        return True
    user = db.get(User, user_id)
    if user is None:
        return True
    return bool(getattr(user, switch.value))
