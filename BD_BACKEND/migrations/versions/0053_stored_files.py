"""stored_files: keep uploaded file bytes in PostgreSQL

Adds the table `stored_files` (key, content, created_at) for lead import files, knowledge
documents and campaign attachments, so the API and the worker no longer need a shared disk.

Risks:
- Locking: creating a new table locks nothing that exists.
- Existing data: files already saved on disk are NOT copied; they must be uploaded again.
- Size: the database and its backups now grow with every stored file.
- Data loss: downgrade() drops the table and every file stored in it; this cannot be restored.
- Never edit this migration after it is applied.

Revision ID: 0053
Revises: 0052
Create Date: 2026-12-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0053"
down_revision: str | None = "0052"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "stored_files"


def upgrade() -> None:
    """Create the file table; the primary key is the server-generated storage key."""
    op.create_table(
        TABLE,
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("key", name="pk_stored_files"),
    )


def downgrade() -> None:
    """Drop the table; the stored files are lost."""
    op.drop_table(TABLE)
