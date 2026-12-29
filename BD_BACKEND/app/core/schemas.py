"""Pydantic schemas for the auth and user APIs: requests, user responses and the error body.

Needed so the API boundary validates input strictly and never serializes the User ORM
object (which holds the password hash); the /auth and /users routes use the request and
user schemas, and the OpenAPI schema uses ErrorResponse to document the 401 and 403 bodies.
"""

import re
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.core.models import (
    PHONE_MAX_LENGTH,
    PROFILE_TEXT_MAX_LENGTH,
    UserRole,
)
from app.core.services import EMAIL_MAX_LENGTH

# Matches the practical upper bound on what the Argon2 hasher should be asked to process.
PASSWORD_MAX_LENGTH = 1024
# Shortest initial password an admin may set for a new user. Login does not enforce it, so
# older or seeded accounts with shorter passwords can still sign in.
PASSWORD_MIN_LENGTH = 12
# Longest display name; mirrors users.name String(255).
USER_NAME_MAX_LENGTH = 255

# A person's display name as submitted: trimmed, 1 to 255 characters (A7, D3).
UserNameField = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=USER_NAME_MAX_LENGTH)
]
# Where a user stands in onboarding, shown as the Status column of the admin user list.
OnboardingStatus = Literal["active", "pending", "expired", "inactive"]


class LoginRequest(BaseModel):
    """Body of POST /auth/login. Unknown fields are rejected."""

    model_config = ConfigDict(extra="forbid")

    email: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=EMAIL_MAX_LENGTH)
    ]
    # Deliberately not stripped or altered: leading/trailing spaces are part of a password.
    password: Annotated[str, Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)]

    @field_validator("email")
    @classmethod
    def _email_has_at_sign(cls, value: str) -> str:
        """Require an "@"; full address validation is not needed to look a user up.

        Raises:
            ValueError: If the email contains no "@".
        """
        if "@" not in value:
            raise ValueError("email must contain '@'")
        return value


class UserResponse(BaseModel):
    """The signed-in user as returned by the API: no password hash, no timestamps."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    email: str
    role: UserRole
    # A7: true while the user must replace an emailed temporary password; the frontend then
    # sends them to /change-password (the server blocks everything else regardless).
    must_change_password: bool


# How dates are written (users.date_format): "28 Dec 2026", DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD.
DateFormatName = Literal["d_mon_yyyy", "dd_mm_yyyy", "mm_dd_yyyy", "yyyy_mm_dd"]
# 7 to 15 digits; "+", spaces and hyphens are allowed around them (T-720).
PHONE_ALLOWED_PATTERN = re.compile(r"^\+?[0-9][0-9 \-]*$")
PHONE_MIN_DIGITS = 7
PHONE_MAX_DIGITS = 15


class SessionUserResponse(UserResponse):
    """The signed-in user plus the CSRF token of the current session (login and /auth/me).

    The frontend keeps the token in memory and sends it as X-CSRF-Token on every POST, PUT,
    PATCH and DELETE except login (A8). It also carries what the shell needs on every page: the
    display name (sidebar and header) and the date display preferences (T-720).
    """

    csrf_token: str
    name: str | None = None
    time_zone: str
    date_format: DateFormatName


class UserDetailResponse(UserResponse):
    """A user as shown on the admin user list and "my profile": adds status and timestamps.

    Never includes the password hash or any temporary password.
    """

    name: str | None
    is_active: bool
    # Where the user stands in onboarding; decided by user_services.onboarding_status.
    status: OnboardingStatus
    temp_password_expires_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ProfileResponse(UserDetailResponse):
    """The signed-in user's own My Profile data (GET and PATCH /users/me).

    Adds the optional personal fields, the stored last login (None until the next sign-in after
    migration 0053), the display preferences and the three bell-alert switches. Never includes
    the password hash.
    """

    phone: str | None
    job_title: str | None
    department: str | None
    last_login_at: datetime | None
    time_zone: str
    date_format: DateFormatName
    notify_approval_requests: bool
    notify_send_failures: bool
    notify_system: bool


class UserListItemResponse(UserDetailResponse):
    """One row of the admin user list: the detail plus the addresses of the mailboxes they own."""

    mailboxes: list[str]


class CreateUserRequest(BaseModel):
    """Body of POST /users (A7, D5): the new user's name, email and role.

    There is deliberately no password field: the server generates a temporary password and
    emails it, so no admin ever chooses or sees a user's password. There is no mailbox field
    either (T-470): a new user starts with no linked mailbox and extra fields are rejected.
    """

    model_config = ConfigDict(extra="forbid")

    name: UserNameField
    email: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=EMAIL_MAX_LENGTH)
    ]
    role: UserRole

    @field_validator("email")
    @classmethod
    def _email_has_at_sign(cls, value: str) -> str:
        """Require an "@"; see LoginRequest for why full validation is not attempted.

        Raises:
            ValueError: If the email contains no "@".
        """
        if "@" not in value:
            raise ValueError("email must contain '@'")
        return value


class ChangePasswordRequest(BaseModel):
    """Body of POST /auth/change-password: the current password and the one to replace it (D8).

    The new password must be 12 to 1024 characters; the "must differ from the current one" rule
    needs the stored password, so core.services.change_password enforces it.
    """

    model_config = ConfigDict(extra="forbid")

    # Not stripped or altered: spaces are part of a password.
    current_password: Annotated[str, Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)]
    new_password: Annotated[
        str, Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    ]


# The grey placeholder of the empty optional fields on My Profile. It is a hint, never a value: if
# it ever reaches the server (a pasted or autofilled placeholder), it is stored as empty.
NOT_ADDED_PLACEHOLDER = "not added"


def _blank_to_none(value: str | None) -> str | None:
    """Trim a text field; an empty one, or the "Not added" placeholder, becomes None."""
    if value is None:
        return None
    trimmed = value.strip()
    if not trimmed or trimmed.lower() == NOT_ADDED_PLACEHOLDER:
        return None
    return trimmed


class UpdateProfileRequest(BaseModel):
    """Body of PATCH /users/me: the fields a person may change about themselves (T-720).

    extra="forbid" is what refuses role, status, email and id: any such key is a 422 (which
    never echoes the value). Name is required; phone, job title and department are optional and
    an empty value clears them.
    """

    model_config = ConfigDict(extra="forbid")

    name: UserNameField
    phone: Annotated[str | None, Field(max_length=PHONE_MAX_LENGTH)] = None
    job_title: Annotated[str | None, Field(max_length=PROFILE_TEXT_MAX_LENGTH)] = None
    department: Annotated[str | None, Field(max_length=PROFILE_TEXT_MAX_LENGTH)] = None

    @field_validator("name")
    @classmethod
    def _name_is_not_the_placeholder(cls, value: str) -> str:
        """Refuse the placeholder text as a name.

        Raises:
            ValueError: If the name is "Not added".
        """
        if value.strip().lower() == NOT_ADDED_PLACEHOLDER:
            raise ValueError("name is required")
        return value

    @field_validator("phone", "job_title", "department")
    @classmethod
    def _trim(cls, value: str | None) -> str | None:
        """Trim the text and turn an empty value into None."""
        return _blank_to_none(value)

    @field_validator("phone")
    @classmethod
    def _phone_shape(cls, value: str | None) -> str | None:
        """Allow only +, digits, spaces and hyphens, with 7 to 15 digits.

        Raises:
            ValueError: If the phone has other characters or the wrong number of digits.
        """
        if value is None:
            return None
        digits = sum(character.isdigit() for character in value)
        if not PHONE_ALLOWED_PATTERN.match(value) or not (
            PHONE_MIN_DIGITS <= digits <= PHONE_MAX_DIGITS
        ):
            raise ValueError("phone must have 7 to 15 digits and only +, digits, spaces, hyphens")
        return value


class UpdatePreferencesRequest(BaseModel):
    """Body of PATCH /users/me/preferences: display preferences and the three bell switches.

    Sent together, so the screen saves them in one call. The time zone must be a real IANA name.
    """

    model_config = ConfigDict(extra="forbid")

    time_zone: Annotated[str, Field(min_length=1, max_length=64)]
    date_format: DateFormatName
    notify_approval_requests: bool
    notify_send_failures: bool
    notify_system: bool

    @field_validator("time_zone")
    @classmethod
    def _known_time_zone(cls, value: str) -> str:
        """Require a name the server's time zone database knows.

        Raises:
            ValueError: If the name is not a known IANA zone.
        """
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError, OSError):
            raise ValueError("unknown time zone") from None
        return value


class UpdateUserRequest(BaseModel):
    """Body of PATCH /users/{id} (A7, D10): the user's new name and/or role; at least one."""

    model_config = ConfigDict(extra="forbid")

    name: UserNameField | None = None
    role: UserRole | None = None

    @model_validator(mode="after")
    def _something_to_change(self) -> "UpdateUserRequest":
        """Require at least one field so an empty PATCH is a 422, not a silent no-op.

        Raises:
            ValueError: If neither name nor role is given.
        """
        if self.name is None and self.role is None:
            raise ValueError("provide name, role or both")
        return self


class ValidationErrorItem(BaseModel):
    """One rejected field in a 422: where it was, why, and the error type; never the value."""

    model_config = ConfigDict(extra="forbid")

    type: str
    loc: list[str | int]
    msg: str


class ValidationErrorResponse(BaseModel):
    """Body of a 422, exactly as core.errors.validation_error_handler returns it."""

    model_config = ConfigDict(extra="forbid")

    detail: list[ValidationErrorItem]


class ErrorResponse(BaseModel):
    """Body of a 401 or 403: one fixed message, nothing about the user, owner or capability."""

    model_config = ConfigDict(extra="forbid")

    detail: str


class ViewAccessRequest(BaseModel):
    """Body of PUT/DELETE /users/view-access: which rep may read which rep's work (T-220)."""

    model_config = ConfigDict(extra="forbid")

    viewer_id: UUID
    target_id: UUID


class ViewAccessResponse(BaseModel):
    """One read-only view link between two reps."""

    model_config = ConfigDict(from_attributes=True)

    viewer_id: UUID
    target_id: UUID
    created_at: datetime
