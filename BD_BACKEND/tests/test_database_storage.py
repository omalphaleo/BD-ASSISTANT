"""Tests for DatabaseStorage, the file store that keeps uploaded bytes in PostgreSQL.

Needed because the API and the worker share files only through it on hosts without a shared
disk; a silent failure would make every import and knowledge document unreadable.
"""

import io

import pytest
from sqlalchemy.orm import Session

from app.imports.errors import StorageError
from app.imports.storage import DatabaseStorage, get_file_storage, new_storage_key


@pytest.fixture
def storage(db_session: Session) -> DatabaseStorage:
    """A store whose short sessions join the test's transaction, so nothing persists."""
    return DatabaseStorage(
        lambda: Session(bind=db_session.connection(), join_transaction_mode="create_savepoint")
    )


def test_saved_bytes_are_read_back_by_another_session(storage: DatabaseStorage) -> None:
    """Save then open: the same bytes come back and save reports their size."""
    key = new_storage_key("xlsx")
    content = b"\x00PK\x03\x04 synthetic" * 1000

    assert storage.save(key, io.BytesIO(content)) == len(content)
    assert storage.open(key).read() == content


def test_delete_removes_the_file_and_tolerates_a_missing_one(storage: DatabaseStorage) -> None:
    """Delete twice: the second call is a no-op and opening then raises StorageError."""
    key = new_storage_key("csv")
    storage.save(key, io.BytesIO(b"a,b\n"))

    storage.delete(key)
    storage.delete(key)

    with pytest.raises(StorageError):
        storage.open(key)


@pytest.mark.parametrize("key", ["../etc/passwd", "a.csv", "0" * 32 + ".exe"])
def test_a_key_the_app_did_not_generate_is_refused(storage: DatabaseStorage, key: str) -> None:
    """A foreign key shape raises StorageError instead of reaching the database."""
    with pytest.raises(StorageError):
        storage.save(key, io.BytesIO(b"x"))


def test_the_app_uses_the_database_store() -> None:
    """The default dependency is the database store, not a folder the worker may not see."""
    assert isinstance(get_file_storage(), DatabaseStorage)
