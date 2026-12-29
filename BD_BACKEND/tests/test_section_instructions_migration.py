"""Tests for migration 0056: new section instructions, limits and word budgets (D-120).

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

from app.content.defaults import DEFAULT_STRUCTURES


@pytest.fixture
def migration_0056_url(test_database_url: str) -> Iterator[str]:
    """Create a throwaway "<name>_m0056" database, yield its URL, then drop it."""
    shared_url = make_url(test_database_url)
    name = f"{shared_url.database}_m0056"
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


def test_stored_sections_take_the_new_defaults(migration_0056_url: str) -> None:
    """Old rows get today's default text and limits; an admin's word budget is kept."""
    config = alembic_config(migration_0056_url)
    command.upgrade(config, "0055")
    engine = create_engine(migration_0056_url)
    # step -> (stored max_words, expected max_words): follow-up 1 was set by an admin.
    budgets = {"first_email": (120, 170), "follow_up_1": (60, 60), "follow_up_2": (50, 95)}
    names = {"opening", "relevance", "proof_point", "body", "close"}
    try:
        with engine.begin() as conn:
            for default in DEFAULT_STRUCTURES:
                step = default.step.value
                structure_id = uuid.uuid4()
                conn.execute(
                    text(
                        "INSERT INTO email_structures "
                        "(id, step, name, max_words, created_at, updated_at) "
                        "VALUES (:id, :step, :step, :words, now(), now())"
                    ),
                    {"id": structure_id, "step": step, "words": budgets[step][0]},
                )
                for section in default.sections:
                    if section.name not in names:
                        continue
                    conn.execute(
                        text(
                            "INSERT INTO structure_sections (id, structure_id, position, kind, "
                            "name, content, is_optional, created_at, updated_at) VALUES "
                            "(:id, :sid, :position, 'ai', :name, 'old', false, now(), now())"
                        ),
                        {
                            "id": uuid.uuid4(),
                            "sid": structure_id,
                            "position": section.position,
                            "name": section.name,
                        },
                    )

        command.upgrade(config, "0056")

        with engine.connect() as conn:
            stored = {
                (row.step, row.name): (row.content, row.max_chars)
                for row in conn.execute(
                    text(
                        "SELECT e.step, s.name, s.content, s.max_chars FROM structure_sections s "
                        "JOIN email_structures e ON e.id = s.structure_id"
                    )
                )
            }
            words = dict(conn.execute(text("SELECT step, max_words FROM email_structures")).all())
            versions = conn.execute(
                text("SELECT count(*) FROM config_versions WHERE config_type = 'email_structure'")
            ).scalar_one()
        assert stored == {
            (default.step.value, section.name): (section.content, section.max_chars)
            for default in DEFAULT_STRUCTURES
            for section in default.sections
            if section.name in names
        }
        assert words == {step: expected for step, (_old, expected) in budgets.items()}
        assert versions == 3
    finally:
        engine.dispose()
