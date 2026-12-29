"""replace the drafting instructions and length limits of the AI email sections (T-724)

Data change: new instructions and character limits for the first email's opening, relevance and
proof point, follow-up 1's body and follow-up 2's close, plus word budgets large enough to hold
them. Needed because content/seed_defaults.py only creates missing structures and never updates
existing rows. Each changed structure gets the next config_versions snapshot, so it shows in
"Show history".

Risks:
- Locking: updates at most five structure_sections and three email_structures rows and inserts at
  most three config_versions rows; instant on a tiny table.
- Data: overwrites admin-edited instructions and limits of these five sections on purpose; admin
  edits stay readable in "Show history". A word budget is raised only from the old default.
- Reversibility: downgrade() does nothing; earlier text is restored from "Show history".
- updated_at / created_at use the database clock: migrations run outside the app (core.clock).
- Never edit this migration after it is applied; further changes need a new migration.

Revision ID: 0056
Revises: 0055
Create Date: 2026-12-29
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0056"
down_revision: str | None = "0055"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Duplicated from app.content.defaults because migrations must not import code that may change.
# (step, section name, max_chars, instruction)
_SECTIONS: tuple[tuple[str, str, int, str], ...] = (
    (
        "first_email",
        "opening",
        700,
        (
            'Write 1 to 2 sentences (25–35 words) tailored specifically to this lead\'s role '
            '("job_title"), "role_family", and "company.name". Focus on a day-to-day '
            "responsibility or decision typical of someone in that exact seat—vary the angle "
            "across leads (e.g., open with a concise observation for executives, a sharp "
            "question for managers/heads, or a workflow detail for specialists). Do not "
            "repeat the same opening sentence structure or include a greeting/salutation. "
            "(up to 700 characters)"
        ),
    ),
    (
        "first_email",
        "relevance",
        900,
        (
            "Write 2 to 3 sentences (50–65 words) connecting one matching Alphaleo offering "
            'to how it helps this specific role ("job_title") achieve the "guidance" angle. '
            'Instead of mechanically listing every bullet in "guidance.details", pick the '
            "1–2 details most relevant to this lead's function and explain the practical "
            'impact in fresh, conversational phrasing. Do not use the word "likely" and do '
            "not mention past clients or unprovided numbers. (up to 900 characters)"
        ),
    ),
    (
        "first_email",
        "proof_point",
        300,
        (
            "Optionally add one short proof point taken strictly from a supplied knowledge "
            'item with role "proof" that matches this lead\'s industry, role_family, or '
            "guidance angle. If no matching proof item is provided, output null and omit "
            "this section entirely. (up to 300 characters)"
        ),
    ),
    (
        "follow_up_1",
        "body",
        550,
        (
            "Write 2 to 3 concise sentences continuing the exact same thread from "
            "first_email. Briefly tie back to the main topic introduced in first_email "
            "without repeating its sentences, then add one fresh, practical angle tailored "
            'to this lead\'s role ("job_title") and company ("company.name")—such as a '
            "common workflow handoff, reporting nuance, or next-step benefit tied to the "
            '"guidance" angle. Do not ask a question, make a request, or include a greeting, '
            "call to action, or signature. (up to 550 characters)"
        ),
    ),
    (
        "follow_up_2",
        "close",
        450,
        (
            "Write 1 to 2 concise sentences closing out the thread from first_email and "
            'follow_up_1. Name the company ("company.name") and leave a single, distinct '
            'takeaway relevant to this lead\'s role ("job_title") without repeating wording '
            "from the earlier emails. Keep the tone polite and low-pressure so it leads "
            "naturally into the fixed closing line. Do not ask a question, make a request, "
            "offer to talk, or include a greeting, call to action, or signature. "
            "(up to 450 characters)"
        ),
    ),
)
# step -> (old default max_words, new default max_words)
_WORD_BUDGETS: dict[str, tuple[int, int]] = {
    "first_email": (120, 170),
    "follow_up_1": (70, 110),
    "follow_up_2": (50, 95),
}


def _snapshot(bind: sa.Connection, structure_id: object) -> None:
    """Append the structure's current state to config_versions as its next version."""
    structure = bind.execute(
        sa.text(
            "SELECT step, name, min_words, max_words FROM email_structures WHERE id = :id"
        ),
        {"id": structure_id},
    ).one()
    rows = bind.execute(
        sa.text(
            "SELECT name, position, kind, content, max_chars, is_optional "
            "FROM structure_sections WHERE structure_id = :id ORDER BY position"
        ),
        {"id": structure_id},
    ).all()
    snapshot = {**structure._mapping, "sections": [dict(row._mapping) for row in rows]}
    bind.execute(
        sa.text(
            "INSERT INTO config_versions (config_type, config_id, version_number, snapshot, "
            "created_by, created_at) VALUES ('email_structure', :id, "
            "COALESCE((SELECT MAX(version_number) FROM config_versions "
            "WHERE config_type = 'email_structure' AND config_id = :id), 0) + 1, "
            "CAST(:snapshot AS jsonb), NULL, now())"
        ),
        {"id": structure_id, "snapshot": json.dumps(snapshot)},
    )


def upgrade() -> None:
    """Write the new instructions and limits, then snapshot each structure that changed."""
    bind = op.get_bind()
    # An unseeded database has no rows here; seed_defaults then creates the current defaults.
    structures = bind.execute(sa.text("SELECT id, step FROM email_structures ORDER BY step")).all()
    for structure in structures:
        changed = 0
        for step, name, max_chars, content in _SECTIONS:
            if step != structure.step:
                continue
            # The comparison makes a re-run change nothing and add no snapshot.
            changed += bind.execute(
                sa.text(
                    "UPDATE structure_sections SET content = :content, max_chars = :max_chars, "
                    "updated_at = now() WHERE structure_id = :id AND name = :name "
                    "AND kind = 'ai' AND (content <> :content "
                    "OR max_chars IS DISTINCT FROM :max_chars)"
                ),
                {"content": content, "max_chars": max_chars, "id": structure.id, "name": name},
            ).rowcount
        # Only an untouched default budget is raised; an admin's own number is kept.
        old_words, new_words = _WORD_BUDGETS[structure.step]
        changed += bind.execute(
            sa.text(
                "UPDATE email_structures SET max_words = :new, updated_at = now() "
                "WHERE id = :id AND max_words = :old"
            ),
            {"new": new_words, "old": old_words, "id": structure.id},
        ).rowcount
        if changed:
            _snapshot(bind, structure.id)


def downgrade() -> None:
    """Keep the data: the earlier wording is in the config_versions history."""
