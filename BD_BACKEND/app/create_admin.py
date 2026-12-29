"""One-time command that creates the first admin from ADMIN_EMAIL and ADMIN_PASSWORD.

Needed because a fresh deployment has no user who could create others and the host offers no
interactive terminal; the `create-admin` Compose service runs `python -m app.create_admin`.
"""

import os
import sys

from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import user_services
from app.db import get_engine

# Read straight from the environment, not through Settings: a settings validation error can
# echo its input values, and the password must never reach a log.
EMAIL_VARIABLE = "ADMIN_EMAIL"
PASSWORD_VARIABLE = "ADMIN_PASSWORD"


def _fail(message: str) -> int:
    """Print an error to stderr and return the failing exit status."""
    print(f"create-admin: error: {message}", file=sys.stderr)
    return 1


def main() -> int:
    """Create the first admin; never prints the email or password.

    Returns:
        0 if the admin was created or one already existed, 1 on any error (nothing changed).
    """
    email = os.environ.get(EMAIL_VARIABLE, "").strip()
    password = os.environ.get(PASSWORD_VARIABLE, "")
    required = {EMAIL_VARIABLE: email, PASSWORD_VARIABLE: password}
    missing = [name for name, value in required.items() if not value]
    if missing:
        return _fail(f"set the environment variable(s): {', '.join(missing)}")

    try:
        with Session(get_engine()) as db:
            created = user_services.create_first_admin(db, email=email, password=password)
    except user_services.InvalidAdminCredentialsError as error:
        return _fail(str(error))
    except user_services.EmailAlreadyExistsError:
        return _fail(f"{EMAIL_VARIABLE} belongs to a user who is not an admin. Nothing changed.")
    except ValidationError:
        return _fail("the application settings are invalid; check DATABASE_URL and APP_ENV.")
    except SQLAlchemyError as error:
        # Only the class name: the full message can contain the values sent to the database.
        return _fail(f"database error ({type(error).__name__}). Nothing changed.")

    if created:
        print("create-admin: admin user created.")
    else:
        print("create-admin: an admin already exists; nothing changed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
