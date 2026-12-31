"""Tests of the clear-application-data command that keeps users and settings (T-760).

Needed because the command deletes data: every model table must be classified (so a new table is
never deleted unknowingly), users and settings must survive, and the dry run must change nothing.
It only ever acts on the throwaway test database. Data is synthetic.
"""

from factories.core import make_user
from factories.leads import make_company
from sqlalchemy import Engine, func, select
from sqlalchemy.orm import Session

import app.main  # noqa: F401  (importing the app registers every model on Base.metadata)
from app import clear_app_data
from app.core.models import User
from app.db import Base
from app.leads.models import Company


def test_every_model_table_is_classified() -> None:
    """No model table is missing from the delete, keep or unsure lists (new tables get decided)."""
    plan = clear_app_data.classify(Base.metadata.tables)
    assert plan.unclassified == [], (
        f"classify these tables in clear_app_data.py: {plan.unclassified}"
    )


def test_users_and_settings_are_never_in_the_delete_list() -> None:
    """Accounts, logins, permissions, settings and migration history stay out of DELETE_TABLES."""
    kept = {"users", "sessions", "rep_view_access", "settings", "alembic_version", "audit_log"}
    assert not kept & set(clear_app_data.DELETE_TABLES)


def test_dry_run_changes_nothing_and_confirm_keeps_users(migrated_engine: Engine) -> None:
    """Dry run leaves the company; clear_data removes it, keeps the user and passes the checks."""
    with Session(migrated_engine) as session:
        user = make_user(session)
        make_company(session)
        session.commit()
        user_id = user.id

    with migrated_engine.connect() as connection:
        plan = clear_app_data.classify(clear_app_data.list_tables(connection))
        clear_app_data.print_report(connection, plan)  # the dry run: reads only
    with Session(migrated_engine) as session:
        assert session.scalar(select(func.count()).select_from(Company)) == 1

    with migrated_engine.connect() as connection:
        assert clear_app_data.blocking_foreign_keys(connection, plan.delete) == []
    removed = clear_app_data.clear_data(migrated_engine, plan)

    assert removed["companies"] >= 1
    with Session(migrated_engine) as session:
        assert session.scalar(select(func.count()).select_from(Company)) == 0
        assert session.get(User, user_id) is not None
        session.delete(session.get(User, user_id))  # leave the test database as it was found
        session.commit()
