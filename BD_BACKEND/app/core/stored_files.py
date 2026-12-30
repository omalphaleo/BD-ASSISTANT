"""Save, read and delete uploaded file bytes in the `stored_files` table.

Needed so the API and the worker can read the same files without a shared disk; imports,
knowledge documents and campaign attachments all go through these functions. Nothing here
commits, so the caller decides which transaction a file belongs to.
"""

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.models import StoredFile


def put_file(db: Session, key: str, content: bytes) -> None:
    """Store content under key, replacing any earlier content."""
    db.merge(StoredFile(key=key, content=content))
    db.flush()


def get_file(db: Session, key: str) -> bytes | None:
    """Return the bytes stored under key, or None when there is no such file."""
    return db.scalar(select(StoredFile.content).where(StoredFile.key == key))


def delete_file(db: Session, key: str) -> None:
    """Remove the file under key; a missing file is not an error."""
    db.execute(delete(StoredFile).where(StoredFile.key == key))
