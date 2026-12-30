"""Tests for start.sh, the backend image's default command.

Needed because a deployment relies on it to migrate the database and to run the worker beside
the API; the real programs are replaced by stubs, so no database or server is started.
"""

import os
import signal
import subprocess
import time
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "start.sh"
TIMEOUT_SECONDS = 15


def _stub_commands(folder: Path, **bodies: str) -> dict[str, str]:
    """Write fake alembic, procrastinate and uvicorn programs and return an env that uses them.

    Each stub appends its name and arguments to calls.log, then runs its body (default: exit 0).
    """
    for name in ("alembic", "procrastinate", "uvicorn"):
        stub = folder / name
        stub.write_text(
            f'#!/bin/sh\necho "{name} $*" >> "{folder}/calls.log"\n{bodies.get(name, "")}\n'
        )
        stub.chmod(0o755)
    return {**os.environ, "PATH": f"{folder}{os.pathsep}{os.environ['PATH']}", "PORT": "8123"}


def test_failed_migration_starts_nothing(tmp_path: Path) -> None:
    """Migration fails: the script exits non-zero and starts neither worker nor API."""
    env = _stub_commands(tmp_path, alembic="exit 3")

    result = subprocess.run(["sh", str(SCRIPT)], env=env, timeout=TIMEOUT_SECONDS)

    assert result.returncode == 3
    assert (tmp_path / "calls.log").read_text().splitlines() == ["alembic upgrade head"]


def test_dead_worker_stops_the_api(tmp_path: Path) -> None:
    """Worker exits while the API runs: the script stops the API and fails."""
    env = _stub_commands(tmp_path, uvicorn="exec sleep 60")

    result = subprocess.run(["sh", str(SCRIPT)], env=env, timeout=TIMEOUT_SECONDS)

    assert result.returncode == 1
    calls = (tmp_path / "calls.log").read_text()
    assert "uvicorn app.main:app --host 0.0.0.0 --port 8123" in calls


def test_term_stops_both_processes(tmp_path: Path) -> None:
    """TERM while both run (schema already applied): both stop and the script exits 0."""
    keep_running = "exec sleep 60"
    env = _stub_commands(
        tmp_path,
        procrastinate=f'case "$*" in *schema*) exit 1 ;; esac\n{keep_running}',
        uvicorn=keep_running,
    )
    script = subprocess.Popen(["sh", str(SCRIPT)], env=env)
    log = tmp_path / "calls.log"
    deadline = time.monotonic() + TIMEOUT_SECONDS
    while not (log.exists() and "worker" in log.read_text() and "uvicorn" in log.read_text()):
        assert time.monotonic() < deadline, "the worker and API were not started"
        time.sleep(0.1)

    script.send_signal(signal.SIGTERM)

    # The script waits for both children, so returning at all means neither is still running.
    assert script.wait(timeout=TIMEOUT_SECONDS) == 0
