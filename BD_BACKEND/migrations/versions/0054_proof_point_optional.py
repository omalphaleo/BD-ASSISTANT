"""mark the first email's proof_point section optional again

Data change (T-720): the drafting prompt now omits the proof point unless it is asked for, so a
section stored as required would make the model send an empty string. Seeding never updates
existing rows, so a running database needs this.

Risks:
- Locking: updates at most one structure_sections row; instant on a tiny table.
- Data: idempotent. It overrides an admin who had made the section required (on purpose).
- Reversibility: downgrade() does nothing, because the earlier value is not recorded.
- updated_at uses the database clock: migrations run outside the app (core.clock).

Revision ID: 0054
Revises: 0053
Create Date: 2026-12-28
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0054"
down_revision: str | None = "0053"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Make every stored proof_point section optional."""
    # Only rows still marked required are touched, so a re-run changes nothing.
    op.execute(
        "UPDATE structure_sections SET is_optional = true, updated_at = now() "
        "WHERE name = 'proof_point' AND is_optional = false"
    )


def downgrade() -> None:
    """Keep the data: whether a row was required before the upgrade is not known."""
