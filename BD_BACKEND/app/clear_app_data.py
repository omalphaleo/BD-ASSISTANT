"""Clear application data (leads, campaigns, opt-outs, dependents) but keep accounts.

Needed so a developer or admin can start over with fresh data without recreating users, mailbox
connections, settings or content setup. Unlike `app.reset_data` (which empties everything except
users), this keeps the accounts AND the configuration, and it deletes only the tables listed in
DELETE_TABLES below. Run it from BD_BACKEND/ with `python -m app.clear_app_data` (dry run: prints
the row count of every table and whether it would be deleted or kept) and add `--confirm` to delete,
in one transaction (all or nothing). It never runs when APP_ENV is "production".

Every table is classified by name. A table that is in no list (for example one added by a later
migration) is KEPT and reported as UNCLASSIFIED, so new tables are never deleted by accident.
"""

import argparse
import sys
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Final

from sqlalchemy import Connection, Engine, text
from sqlalchemy.engine import make_url

from app.config import PRODUCTION_ENV, get_settings
from app.db import get_engine

SCHEMA: Final = "public"

# Everything that belongs to leads, imports, campaigns, outreach, replies and opt-outs. Grouped
# by owner; each table's foreign keys were checked against the models (all point inside this set
# or at users/mailboxes, which are kept).
DELETE_TABLES: Final[tuple[str, ...]] = (
    # Leads (the unified lead data) and everything hanging off a person or company.
    "companies",
    "contact_channels",
    "people",
    "person_emails",
    "person_phones",
    "social_profiles",
    "lead_notes",
    "lead_events",
    "lead_status_flags",
    "touches",
    "quarantine_records",
    "duplicate_candidates",
    "merge_records",
    # Imports: the uploaded files' records, raw rows and reports (the bytes: see stored_files).
    "import_files",
    "column_mappings",
    "raw_rows",
    "import_reports",
    "import_changes",
    # Campaigns, drafts, validation and pause history.
    "campaigns",
    "campaign_leads",
    "campaign_attachments",
    "campaign_pause_sessions",
    "campaign_pause_changes",
    "email_sequences",
    "email_drafts",
    "validation_results",
    # Outreach queue, sent emails, send attempts and opens.
    "outreach_messages",
    "outbox_messages",
    "send_attempts",
    "outreach_message_opens",
    # Mail threads, replies, classifications, bounces of sent mail, reminders and alerts.
    "mail_threads",
    "inbound_messages",
    "reply_classifications",
    "bounce_records",
    "sla_reminders",
    "notifications",
    "approval_email_deliveries",
    # Opt-outs / unsubscribes.
    "opt_outs",
)

# Kept for certain: accounts, sign-in, permissions, profiles/preferences (columns of users),
# settings (which hold the signature details and app settings), mailbox connections, compliance
# set-up and runtime state. The reason is shown in the dry run.
KEEP_TABLES: Final[dict[str, str]] = {
    "users": "accounts, roles, profiles, preferences, signatures of people",
    "sessions": "logins (deleting them would sign everyone out)",
    "oauth_states": "in-flight Microsoft sign-in handshakes tied to sessions",
    "rep_view_access": "permissions: which rep may see which owner's leads",
    "settings": "app settings, including the company signature details",
    "alembic_version": "migration history",
    "mailboxes": "connected Microsoft 365 mailboxes (set-up, not lead data)",
    "mailbox_tokens": "mailbox sign-in tokens",
    "delta_cursors": "mailbox poll position; keeping it stops old mail being re-read as replies",
    "system_emails": "invite and system emails to app users, not lead data",
    "compliance_gate_status": "real-sending gate (compliance set-up)",
    "compliance_checklist_items": "real-sending checklist (compliance set-up)",
    "job_locks": "runtime worker locks",
    "clock_offsets": "test-clock offsets (admin tool)",
    "audit_log": "append-only by design; a database trigger refuses TRUNCATE",
}

# Not decided by the requirements, so KEPT until the owner decides. Shown as UNSURE.
UNSURE_TABLES: Final[dict[str, str]] = {
    "knowledge_items": "knowledge base entries (content you wrote or approved)",
    "knowledge_embeddings": "vectors of knowledge items",
    "knowledge_sources": "knowledge sources (websites/documents); their files are kept too",
    "knowledge_source_pages": "pages fetched for knowledge sources",
    "knowledge_chunks": "chunks of knowledge sources",
    "knowledge_candidates": "knowledge suggestions awaiting review",
    "voice_settings": "writing-voice configuration",
    "size_profiles": "company-size drafting profiles",
    "industry_profiles": "industry drafting profiles",
    "industry_profile_items": "knowledge attached to industry profiles",
    "email_structures": "email templates (structures)",
    "structure_sections": "sections of the email templates",
    "config_versions": "history of content configuration changes",
    "industry_mappings": "reference data: industry name mapping used by imports",
    "state_mappings": "reference data: state/time-zone mapping used by imports",
    "source_profiles": "saved import column-mapping profiles (Apollo/Excel layouts)",
    "segments": "saved search filters (may name lead values, not leads)",
    "bounced_emails": "bounced-address suppression list (no link to leads, may still matter)",
    "erasure_records": "compliance record of erased persons",
}

# Job-queue rows (Procrastinate) that work on data this script deletes. Periodic jobs (mailbox
# polling, scheduler tick) and the knowledge jobs stay.
DELETED_JOB_TASKS: Final[tuple[str, ...]] = (
    "campaigns.draft_sequence",
    "imports.process_import",
    "outreach.send_message",
    "mail.triage_inbound",
)
JOBS_TABLE: Final = "procrastinate_jobs"

# Uploaded files live in stored_files with no foreign key; only the keys owned by deleted rows
# (imports and campaign attachments) go. Knowledge-source files are kept with their sources.
STORED_FILES_TABLE: Final = "stored_files"
OWNED_FILE_KEYS_SQL: Final = (
    "SELECT storage_key FROM import_files WHERE storage_key IS NOT NULL "
    "UNION SELECT storage_key FROM campaign_attachments WHERE storage_key IS NOT NULL"
)


class ClearVerificationError(Exception):
    """A kept table changed during the clear; the transaction is rolled back."""


@dataclass(frozen=True)
class Plan:
    """Which existing tables are deleted, kept, kept-but-unsure, or unknown (kept)."""

    delete: list[str]
    keep: dict[str, str]
    unsure: dict[str, str]
    unclassified: list[str]
    missing: list[str]  # listed for deletion but absent from this database


def classify(existing_tables: Iterable[str]) -> Plan:
    """Split the database's tables into the plan; unknown tables are kept, never deleted."""
    existing = set(existing_tables)
    known = set(DELETE_TABLES) | set(KEEP_TABLES) | set(UNSURE_TABLES) | {STORED_FILES_TABLE}
    return Plan(
        delete=[t for t in DELETE_TABLES if t in existing],
        keep={t: why for t, why in KEEP_TABLES.items() if t in existing},
        unsure={t: why for t, why in UNSURE_TABLES.items() if t in existing},
        # Procrastinate's own tables are the job queue, handled by DELETED_JOB_TASKS.
        unclassified=sorted(t for t in existing - known if not t.startswith("procrastinate_")),
        missing=[t for t in DELETE_TABLES if t not in existing],
    )


def list_tables(connection: Connection) -> list[str]:
    """Every ordinary table in the `public` schema."""
    rows = connection.execute(
        text("SELECT tablename FROM pg_tables WHERE schemaname = :schema"), {"schema": SCHEMA}
    )
    return [row[0] for row in rows]


def count_rows(connection: Connection, table: str) -> int:
    """Row count of one table (the name comes from this module or pg_tables, never from input)."""
    quote = connection.dialect.identifier_preparer.quote
    return connection.execute(text(f"SELECT count(*) FROM {quote(table)}")).scalar_one()  # noqa: S608


def blocking_foreign_keys(connection: Connection, delete: list[str]) -> list[str]:
    """Foreign keys from a table that is NOT deleted to one that is (TRUNCATE would refuse them).

    A kept table pointing at a deleted one would either block the clear or be left dangling, so
    the script reports it and does nothing instead of guessing.
    """
    rows = connection.execute(
        text(
            "SELECT conrelid::regclass::text, confrelid::regclass::text, conname "
            "FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace"
        )
    )
    deleted = set(delete)
    return [
        f"{source}.{name} -> {target}"
        for source, target, name in rows
        if target in deleted and source not in deleted
    ]


def count_job_rows(connection: Connection) -> int | None:
    """Queue jobs that would be deleted, or None when the Procrastinate tables do not exist."""
    if JOBS_TABLE not in list_tables(connection):
        return None
    return connection.execute(
        text(f"SELECT count(*) FROM {JOBS_TABLE} WHERE task_name = ANY(:names)"),  # noqa: S608
        {"names": list(DELETED_JOB_TASKS)},
    ).scalar_one()


def count_owned_files(connection: Connection) -> int:
    """Stored files owned by import files and campaign attachments (deleted with them)."""
    return connection.execute(
        text(f"SELECT count(*) FROM {STORED_FILES_TABLE} WHERE key IN ({OWNED_FILE_KEYS_SQL})")  # noqa: S608
    ).scalar_one()


def clear_data(engine: Engine, plan: Plan) -> dict[str, int]:
    """Delete the planned data in ONE transaction and return the rows removed per table.

    Order matters: file bytes and queue jobs are removed first, while import_files and
    campaign_attachments still say which files are theirs. The tables go in one TRUNCATE
    statement without CASCADE, so foreign keys among them do not block it and a kept table
    can never be emptied by accident. Counts of every kept table are compared before and after;
    any difference raises and rolls everything back.

    Raises:
        ClearVerificationError: a kept table changed.
        sqlalchemy.exc.DBAPIError: PostgreSQL refused a statement; nothing is changed.
    """
    removed: dict[str, int] = {}
    protected = list(plan.keep) + list(plan.unsure) + plan.unclassified
    quote = engine.dialect.identifier_preparer.quote
    with engine.begin() as connection:
        before = {t: count_rows(connection, t) for t in protected}
        removed[STORED_FILES_TABLE] = connection.execute(
            text(f"DELETE FROM {STORED_FILES_TABLE} WHERE key IN ({OWNED_FILE_KEYS_SQL})")  # noqa: S608
        ).rowcount
        if count_job_rows(connection) is not None:
            removed[JOBS_TABLE] = connection.execute(
                text(f"DELETE FROM {JOBS_TABLE} WHERE task_name = ANY(:names)"),  # noqa: S608
                {"names": list(DELETED_JOB_TASKS)},
            ).rowcount
        removed.update({t: count_rows(connection, t) for t in plan.delete})
        names = ", ".join(f"{quote(SCHEMA)}.{quote(t)}" for t in plan.delete)
        connection.execute(text(f"TRUNCATE TABLE {names}"))  # noqa: S608
        after = {t: count_rows(connection, t) for t in protected}
        changed = [t for t in protected if before[t] != after[t]]
        if changed:
            raise ClearVerificationError(f"Kept tables changed, rolled back: {changed}")
    return removed


def print_report(connection: Connection, plan: Plan) -> None:
    """Print one line per table: action, row count, name and reason."""
    print(f"{'ACTION':<12}{'ROWS':>10}  TABLE")
    for table in plan.delete:
        print(f"{'DELETE':<12}{count_rows(connection, table):>10}  {table}")
    files = count_owned_files(connection)
    print(
        f"{'DELETE':<12}{files:>10}  {STORED_FILES_TABLE} (only files owned by imports/attachments)"
    )
    jobs = count_job_rows(connection)
    if jobs is not None:
        print(f"{'DELETE':<12}{jobs:>10}  {JOBS_TABLE} (only {', '.join(DELETED_JOB_TASKS)})")
    for table, why in plan.keep.items():
        print(f"{'KEEP':<12}{count_rows(connection, table):>10}  {table}  - {why}")
    for table, why in plan.unsure.items():
        print(f"{'KEEP (unsure)':<14}{count_rows(connection, table):>8}  {table}  - {why}")
    for table in plan.unclassified:
        print(f"{'KEEP (new?)':<14}{count_rows(connection, table):>8}  {table}  - UNCLASSIFIED")
    total_stored = count_rows(connection, STORED_FILES_TABLE)
    print(f"\n{STORED_FILES_TABLE}: {total_stored - files} of {total_stored} files are kept.")
    if plan.missing:
        print(f"Not in this database (skipped): {', '.join(plan.missing)}")


def parse_args(argv: list[str]) -> argparse.Namespace:
    """Read the command line: `--confirm` turns the dry run into a real delete."""
    parser = argparse.ArgumentParser(
        description="Delete leads, campaigns, opt-outs and dependents; keep users and settings."
    )
    parser.add_argument(
        "--confirm", action="store_true", help="really delete (default is a dry run)"
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """Print the dry-run report, and with --confirm delete in one transaction.

    Returns:
        0 on success (or a finished dry run), 1 when refused (production or blocking keys).
    """
    args = parse_args(sys.argv[1:] if argv is None else argv)
    if get_settings().app_env == PRODUCTION_ENV:
        print("Refused: APP_ENV is production. This command only runs in development.")
        return 1
    engine = get_engine()
    print(f"Database: {make_url(get_settings().database_url).database}")
    with engine.connect() as connection:
        plan = classify(list_tables(connection))
        print_report(connection, plan)
        blockers = blocking_foreign_keys(connection, plan.delete)
    if blockers:
        print("\nRefused: kept tables point at tables to delete:\n  " + "\n  ".join(blockers))
        return 1
    if plan.unclassified:
        print(f"\nNote: {len(plan.unclassified)} unclassified table(s) are kept; decide for them.")
    if not args.confirm:
        print("\nDRY RUN: nothing was changed. Run again with --confirm to delete.")
        return 0
    removed = clear_data(engine, plan)
    print(f"\nDeleted rows from {len(removed)} tables in one transaction:")
    for table, rows in removed.items():
        print(f"  {rows:>10}  {table}")
    print("Workers: restart them if they were running; deleted jobs/rows no longer exist.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
