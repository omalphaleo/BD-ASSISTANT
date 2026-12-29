"""give the first email's proof_point room for two or three lines

Data change (D-119): a proof point is now 2 sentences, which a short character limit cannot hold.
Raises a limit under 200 characters to 300 and marks the section optional, because the drafting
engine itself requires it whenever a proof item is supplied. Seeding never updates existing rows.

Risks:
- Locking: updates at most one structure_sections row; instant on a tiny table.
- Data: idempotent. It overrides an admin's shorter limit on purpose.
- Reversibility: downgrade() does nothing, because the earlier values are not recorded.
- updated_at uses the database clock: migrations run outside the app (core.clock).

Revision ID: 0055
Revises: 0054
Create Date: 2026-12-28
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0055"
down_revision: str | None = "0054"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Widen a short proof_point limit and make the stored section optional."""
    # A missing limit stays missing; only a limit too short for two sentences is raised.
    op.execute(
        "UPDATE structure_sections SET max_chars = 300, updated_at = now() "
        "WHERE name = 'proof_point' AND max_chars < 200"
    )
    # With no proof item supplied there is nothing to write, so the section must not be forced.
    op.execute(
        "UPDATE structure_sections SET is_optional = true, updated_at = now() "
        "WHERE name = 'proof_point' AND is_optional = false"
    )


def downgrade() -> None:
    """Keep the data: the earlier limit and flag are not known."""
