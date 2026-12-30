"""users: My Profile fields, last login, display preferences and bell-alert switches (T-720)

Schema change on users: nullable phone (32), job_title (100), department (100) and
last_login_at; time_zone (default 'Asia/Kolkata') and date_format (default 'd_mon_yyyy') with a
CHECK on the four allowed formats; and three booleans (notify_approval_requests,
notify_send_failures, notify_system, all true). Needed for the My Profile page, the app-wide
date display preference and the per-user bell-alert switches.

Risks:
- Locking: every column has a constant default or none, so PostgreSQL adds them without
  rewriting the table; the CHECK takes a brief lock and scans the table once.
- Existing data: all users are kept; they get the defaults (IST, "28 Dec 2026", all alerts on),
  so nothing changes for them until they edit their profile. last_login_at starts empty.
- Data loss: downgrade() drops the columns, so phones, titles, departments, last logins and
  preferences saved after this migration are lost and cannot be restored.
- Never edit this migration after it is applied.

Revision ID: 0054
Revises: 0053
Create Date: 2026-12-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0054"
down_revision: str | None = "0053"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DATE_FORMAT_CHECK = "ck_users_date_format_valid"


def upgrade() -> None:
    """Add the profile, last-login, preference and alert-switch columns."""
    op.add_column("users", sa.Column("phone", sa.String(length=32), nullable=True))
    op.add_column("users", sa.Column("job_title", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("department", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "users",
        sa.Column(
            "time_zone", sa.String(length=64), nullable=False, server_default="Asia/Kolkata"
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "date_format", sa.String(length=16), nullable=False, server_default="d_mon_yyyy"
        ),
    )
    for name in ("notify_approval_requests", "notify_send_failures", "notify_system"):
        op.add_column(
            "users",
            sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.text("true")),
        )
    op.create_check_constraint(
        DATE_FORMAT_CHECK,
        "users",
        "date_format IN ('d_mon_yyyy', 'dd_mm_yyyy', 'mm_dd_yyyy', 'yyyy_mm_dd')",
    )


def downgrade() -> None:
    """Drop the added columns; the values saved in them cannot be restored."""
    op.drop_constraint(DATE_FORMAT_CHECK, "users", type_="check")
    for name in (
        "notify_system",
        "notify_send_failures",
        "notify_approval_requests",
        "date_format",
        "time_zone",
        "last_login_at",
        "department",
        "job_title",
        "phone",
    ):
        op.drop_column("users", name)
