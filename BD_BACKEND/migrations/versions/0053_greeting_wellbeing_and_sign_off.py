"""add "I hope you are doing well." to the greeting and "Kind regards," to the signature

Data change (D-118): updates the fixed greeting and signature sections of the three email
structures. Needed because content/seed_defaults.py only creates missing structures and never
updates existing rows. Only a section still holding the exact old default is changed, so text an
admin edited is left alone. Each changed structure gets the next config_versions snapshot so it
shows in "Show history".

Risks:
- Locking: updates at most six structure_sections rows and inserts at most three config_versions
  rows; instant on a tiny table.
- Data: idempotent on a re-run. Drafts already composed keep their stored body.
- Reversibility: downgrade() restores the old text in sections still holding the new default and
  records another snapshot; earlier snapshots are never removed.
- created_at / updated_at use the database clock: migrations run outside the app (core.clock).
- Never edit this migration after it is applied; further changes need a new migration.

Revision ID: 0053
Revises: 0052
Create Date: 2026-12-28
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0053"
down_revision: str | None = "0052"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Duplicated from app.content.defaults because migrations must not import code that may change.
_OLD_GREETING = "Hi {first_name},"
_NEW_GREETING = "Hi {first_name},\n\nI hope you are doing well."
_OLD_SIGNATURE = (
    "{rep_name}\n"
    "{rep_title_line}\n"
    "Website: {company_website}\n"
    "LinkedIn: {company_linkedin}\n"
    "{company_location}\n"
    '"{company_tagline}"'
)
_NEW_SIGNATURE = f"Kind regards,\n{_OLD_SIGNATURE}"

# (section_name, old_content, new_content), applied to every email structure.
_SECTION_UPDATES: tuple[tuple[str, str, str], ...] = (
    ("greeting", _OLD_GREETING, _NEW_GREETING),
    ("signature", _OLD_SIGNATURE, _NEW_SIGNATURE),
)


def _snapshot(bind: sa.Connection, structure: sa.Row) -> None:
    """Append the structure's current state to config_versions as its next version."""
    rows = bind.execute(
        sa.text(
            "SELECT name, position, kind, content, max_chars, is_optional "
            "FROM structure_sections WHERE structure_id = :structure_id ORDER BY position"
        ),
        {"structure_id": structure.id},
    ).all()
    snapshot = {
        "step": structure.step,
        "name": structure.name,
        "min_words": structure.min_words,
        "max_words": structure.max_words,
        "sections": [dict(row._mapping) for row in rows],
    }
    bind.execute(
        sa.text(
            "INSERT INTO config_versions (config_type, config_id, version_number, snapshot, "
            "created_by, created_at) VALUES ('email_structure', :id, "
            "COALESCE((SELECT MAX(version_number) FROM config_versions "
            "WHERE config_type = 'email_structure' AND config_id = :id), 0) + 1, "
            "CAST(:snapshot AS jsonb), NULL, now())"
        ),
        {"id": structure.id, "snapshot": json.dumps(snapshot)},
    )


def _apply_updates(reverse: bool = False) -> None:
    """Swap untouched fixed text and snapshot each structure that changed, once."""
    bind = op.get_bind()
    # An unseeded database has no rows here; seed_defaults then creates the current defaults.
    structures = bind.execute(
        sa.text("SELECT id, step, name, min_words, max_words FROM email_structures ORDER BY step")
    ).all()
    for structure in structures:
        changed = 0
        for name, old_text, new_text in _SECTION_UPDATES:
            source, target = (new_text, old_text) if reverse else (old_text, new_text)
            # The exact-content match is what protects admin-edited text.
            changed += bind.execute(
                sa.text(
                    "UPDATE structure_sections SET content = :target, updated_at = now() "
                    "WHERE structure_id = :structure_id AND name = :name AND kind = 'fixed' "
                    "AND content = :source"
                ),
                {"target": target, "structure_id": structure.id, "name": name, "source": source},
            ).rowcount
        if changed:
            _snapshot(bind, structure)


def upgrade() -> None:
    """Add the wellbeing line and the sign-off to untouched sections."""
    _apply_updates()


def downgrade() -> None:
    """Restore the old text in sections still holding the new default."""
    _apply_updates(reverse=True)
