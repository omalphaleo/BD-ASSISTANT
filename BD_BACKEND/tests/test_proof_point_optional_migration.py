"""Tests for migrations 0054 and 0055: the stored proof_point section (T-720, D-119).

Needed because seeding never updates existing rows, so only this migration changes a running
database; it runs on a throwaway database so the shared test schema is untouched.
"""

import uuid
from collections.abc import Iterator

import pytest
from alembic import command
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from test_structure_greeting_migration import alembic_config


@pytest.fixture
def migration_0054_url(test_database_url: str) -> Iterator[str]:
    """Create a throwaway "<name>_m0054" database, yield its URL, then drop it."""
    shared_url = make_url(test_database_url)
    name = f"{shared_url.database}_m0054"
    drop_sql = text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
    admin = create_engine(shared_url, isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as conn:
            conn.execute(drop_sql)
            conn.execute(text(f'CREATE DATABASE "{name}"'))
        yield shared_url.set(database=name).render_as_string(hide_password=False)
    finally:
        with admin.connect() as conn:
            conn.execute(drop_sql)
        admin.dispose()


def test_a_required_proof_point_becomes_optional(migration_0054_url: str) -> None:
    """A required proof_point is made optional; another required section stays required."""
    config = alembic_config(migration_0054_url)
    command.upgrade(config, "0053")
    engine = create_engine(migration_0054_url)
    structure_id = uuid.uuid4()
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO email_structures "
                    "(id, step, name, max_words, created_at, updated_at) "
                    "VALUES (:id, 'first_email', 'First email', 200, now(), now())"
                ),
                {"id": structure_id},
            )
            for position, name in enumerate(("relevance", "proof_point"), start=1):
                conn.execute(
                    text(
                        "INSERT INTO structure_sections "
                        "(id, structure_id, position, kind, name, content, is_optional, "
                        "created_at, updated_at) "
                        "VALUES (:id, :structure, :position, 'ai', :name, 'x', false, now(), now())"
                    ),
                    {
                        "id": uuid.uuid4(),
                        "structure": structure_id,
                        "position": position,
                        "name": name,
                    },
                )

        command.upgrade(config, "0054")

        with engine.connect() as conn:
            rows = conn.execute(text("SELECT name, is_optional FROM structure_sections")).all()
        assert dict(rows) == {"relevance": False, "proof_point": True}

        # 0055 raises a limit too short for two sentences and leaves other sections alone.
        with engine.begin() as conn:
            conn.execute(text("UPDATE structure_sections SET max_chars = 60"))

        command.upgrade(config, "0055")

        with engine.connect() as conn:
            limits = conn.execute(text("SELECT name, max_chars FROM structure_sections")).all()
        assert dict(limits) == {"relevance": 60, "proof_point": 300}
    finally:
        engine.dispose()
