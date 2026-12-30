#!/bin/sh
# Starts the whole backend in one container: migrations, background worker and API.
# Needed because a host such as Speedock runs one command per app, and the API and worker must
# share the upload folder. The Dockerfile's default command; local compose sets its own commands.
set -eu

# A failed migration stops here, so the API never serves against an outdated schema.
alembic upgrade head

# Applying the queue schema fails when it already exists, which is normal after the first start.
# Same handling as the compose worker; a real failure shows up when the worker starts.
procrastinate --app=app.worker.app schema --apply ||
    echo "Procrastinate schema already applied, continuing"

procrastinate --app=app.worker.app worker &
worker_pid=$!
uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" &
api_pid=$!

stop_all() {
    kill "$worker_pid" "$api_pid" 2>/dev/null || true
    wait
}

# A redeploy or restart sends TERM: let both processes finish cleanly.
trap 'stop_all; exit 0' TERM INT

# If either process exits, stop the other and fail so the host restarts the container. Otherwise a
# dead worker would go unnoticed behind a healthy API.
while kill -0 "$worker_pid" 2>/dev/null && kill -0 "$api_pid" 2>/dev/null; do
    sleep 1
done
echo "The API or the worker stopped, shutting down" >&2
stop_all
exit 1
