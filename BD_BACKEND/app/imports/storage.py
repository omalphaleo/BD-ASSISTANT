"""File storage for import and knowledge files: a small protocol and its two implementations.

Needed so the API (which receives uploads) and the worker (which later reads them) share one
way to keep file bytes, and so the backing store can be replaced without touching the upload or
pipeline code. The app uses DatabaseStorage, which works on hosts that cannot share a disk
between services; LocalDiskStorage is the stand-in most tests use. Owning rows keep only the
key; callers never build paths themselves.
"""

import io
import os
import re
import tempfile
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import BinaryIO, Protocol

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import stored_files
from app.db import get_engine
from app.imports.errors import StorageError

# Keys are server-generated: 32 hex characters plus a known extension. Validating on every
# call means a bad key can never escape the storage directory, whatever the caller passes.
# Always matched with fullmatch(): "$" would also accept a trailing newline.
# pdf, docx, txt and md are the knowledge-source documents (T-607), which share this key shape.
STORAGE_KEY_PATTERN = re.compile(r"[0-9a-f]{32}\.(csv|xlsx|pdf|docx|txt|md)")
COPY_CHUNK_BYTES = 1024 * 1024


class FileStorage(Protocol):
    """What the import code needs from a file store."""

    def save(self, key: str, source: BinaryIO) -> int:
        """Store the bytes of source under key; return the number of bytes written."""
        ...

    def open(self, key: str) -> BinaryIO:
        """Open the stored object for binary reading."""
        ...

    def delete(self, key: str) -> None:
        """Remove the stored object; removing a missing object is not an error."""
        ...


def new_storage_key(extension: str) -> str:
    """Return a fresh random storage key such as '3f2a...e9.csv'.

    Args:
        extension: 'csv', 'xlsx', 'pdf', 'docx', 'txt' or 'md' (no dot).

    Raises:
        ValueError: If the extension is not one the storage accepts.
    """
    key = f"{uuid.uuid4().hex}.{extension}"
    if not STORAGE_KEY_PATTERN.fullmatch(key):
        raise ValueError(f"unsupported storage extension: {extension!r}")
    return key


class DatabaseStorage:
    """Stores objects as rows of `stored_files`, readable by every process of the app.

    Each call uses its own short transaction, so like a disk write it takes effect at once and
    does not depend on the caller's session.
    """

    def __init__(self, sessions: Callable[[], Session] | None = None) -> None:
        """Take a session factory; tests pass one bound to their rolled-back connection."""
        self._sessions = sessions or (lambda: Session(get_engine()))

    def _check_key(self, key: str) -> None:
        """Refuse a key that does not have the server-generated shape.

        Raises:
            StorageError: If the key is not one new_storage_key() could have made.
        """
        if not STORAGE_KEY_PATTERN.fullmatch(key):
            raise StorageError("invalid storage key")

    def save(self, key: str, source: BinaryIO) -> int:
        """Store the bytes of source under key and return the size in bytes.

        Raises:
            StorageError: On an invalid key or a database failure.
        """
        self._check_key(key)
        content = source.read()
        try:
            with self._sessions() as db:
                stored_files.put_file(db, key, content)
                db.commit()
        except SQLAlchemyError as exc:
            raise StorageError("could not save the file") from exc
        return len(content)

    def open(self, key: str) -> BinaryIO:
        """Return the stored bytes as a readable binary stream.

        Raises:
            StorageError: On an invalid key, a missing file or a database failure.
        """
        self._check_key(key)
        try:
            with self._sessions() as db:
                content = stored_files.get_file(db, key)
        except SQLAlchemyError as exc:
            raise StorageError("could not read the file") from exc
        if content is None:
            raise StorageError("could not read the file")
        return io.BytesIO(content)

    def delete(self, key: str) -> None:
        """Delete the stored object if it exists.

        Raises:
            StorageError: On an invalid key or a database failure.
        """
        self._check_key(key)
        try:
            with self._sessions() as db:
                stored_files.delete_file(db, key)
                db.commit()
        except SQLAlchemyError as exc:
            raise StorageError("could not delete the file") from exc


class LocalDiskStorage:
    """Stores objects as files in one directory; the tests' stand-in for DatabaseStorage."""

    def __init__(self, root: Path) -> None:
        self._root = root

    def _path_for(self, key: str) -> Path:
        """Map a key to its file path inside the root.

        Raises:
            StorageError: If the key does not have the server-generated shape.
        """
        if not STORAGE_KEY_PATTERN.fullmatch(key):
            raise StorageError("invalid storage key")
        return self._root / key

    def save(self, key: str, source: BinaryIO) -> int:
        """Copy source to <root>/<key> atomically and return the size in bytes.

        The bytes go to a temporary file in the same directory and are then renamed, so a
        reader never sees a half-written file and a crash leaves no object under the key.

        Raises:
            StorageError: On an invalid key or any filesystem failure.
        """
        target = self._path_for(key)
        temp_name: str | None = None
        try:
            self._root.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=self._root, prefix=".tmp-", delete=False) as out:
                temp_name = out.name
                written = 0
                while chunk := source.read(COPY_CHUNK_BYTES):
                    out.write(chunk)
                    written += len(chunk)
            os.replace(temp_name, target)
            temp_name = None
            return written
        except OSError as exc:
            raise StorageError("could not save the file") from exc
        finally:
            if temp_name is not None:
                Path(temp_name).unlink(missing_ok=True)

    def open(self, key: str) -> BinaryIO:
        """Open <root>/<key> for reading.

        Raises:
            StorageError: On an invalid key or if the object is missing or unreadable.
        """
        try:
            return self._path_for(key).open("rb")
        except OSError as exc:
            raise StorageError("could not read the file") from exc

    def delete(self, key: str) -> None:
        """Delete <root>/<key> if it exists.

        Raises:
            StorageError: On an invalid key or a filesystem failure other than "missing".
        """
        try:
            self._path_for(key).unlink(missing_ok=True)
        except OSError as exc:
            raise StorageError("could not delete the file") from exc


def get_file_storage() -> FileStorage:
    """FastAPI dependency: the database file store (tests override it)."""
    return DatabaseStorage()
