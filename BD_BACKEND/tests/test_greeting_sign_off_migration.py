"""Tests for migration 0053: the wellbeing greeting line and the "Kind regards," sign-off (D-118).

Needed because seeding never updates existing rows, so only this migration changes a running
database; these tests prove it updates untouched text, keeps admin edits and reverses cleanly.
"""

import uuid
from collections.abc import Iterator

import pytest
from alembic import command
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from test_structure_greeting_migration import alembic_config

from app.content.defaults import DEFAULT_STRUCTURES

OLD_GREETING = "Hi {first_name},"
ADMIN_GREETING = "Hello {first_name},"


@pytest.fixture
def migration_0053_url(test_database_url: str) -> Iterator[str]:
    """Create a throwaway "<name>_m0053" database, yield its URL, then drop it."""
    shared_url = make_url(test_database_url)
    name = f"{shared_url.database}_m0053"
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


def _default_text(name: str) -> str:
    """The current default content of a fixed section (the same in all three structures)."""
    return next(s.content for s in DEFAULT_STRUCTURES[0].sections if s.name == name)


def _old_text(name: str) -> str:
    """What the section held before 0053."""
    if name == "greeting":
        return OLD_GREETING
    return _default_text("signature").removeprefix("Kind regards,\n")


def _seed(url: str) -> None:
    """Insert the three structures with only their greeting and signature as they were at 0052;
    follow-up 1 gets an admin-edited greeting."""
    engine = create_engine(url)
    try:
        with engine.begin() as conn:
            for default in DEFAULT_STRUCTURES:
                structure_id = uuid.uuid4()
                conn.execute(
                    text(
                        "INSERT INTO email_structures "
                        "(id, step, name, min_words, max_words, created_at, updated_at) "
                        "VALUES (:id, :step, :name, :min_words, :max_words, now(), now())"
                    ),
                    {
                        "id": structure_id,
                        "step": default.step.value,
                        "name": default.name,
                        "min_words": default.min_words,
                        "max_words": default.max_words,
                    },
                )
                for position, name in enumerate(("greeting", "signature"), start=1):
                    content = _old_text(name)
                    if default.step.value == "follow_up_1" and name == "greeting":
                        content = ADMIN_GREETING
                    conn.execute(
                        text(
                            "INSERT INTO structure_sections "
                            "(id, structure_id, position, kind, name, content, is_optional, "
                            "created_at, updated_at) VALUES (:id, :structure_id, :position, "
                            "'fixed', :name, :content, false, now(), now())"
                        ),
                        {
                            "id": uuid.uuid4(),
                            "structure_id": structure_id,
                            "position": position,
                            "name": name,
                            "content": content,
                        },
                    )
    finally:
        engine.dispose()


def _contents(url: str) -> dict[tuple[str, str], str]:
    """Section contents keyed by (step, name)."""
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            rows = conn.execute(
                text(
                    "SELECT es.step, ss.name, ss.content FROM structure_sections ss "
                    "JOIN email_structures es ON es.id = ss.structure_id"
                )
            ).all()
        return {(r.step, r.name): r.content for r in rows}
    finally:
        engine.dispose()


def test_0053_updates_untouched_text_keeps_admin_edits_and_downgrades(
    migration_0053_url: str,
) -> None:
    """Old defaults become the new ones, an edited greeting stays, downgrade restores the old."""
    cfg = alembic_config(migration_0053_url)
    command.upgrade(cfg, "0052")
    _seed(migration_0053_url)
    before = _contents(migration_0053_url)

    command.upgrade(cfg, "0053")
    after = _contents(migration_0053_url)
    for (step, name), content in after.items():
        if (step, name) == ("follow_up_1", "greeting"):
            assert content == ADMIN_GREETING
        else:
            assert content == _default_text(name)

    command.downgrade(cfg, "0052")
    assert _contents(migration_0053_url) == before
