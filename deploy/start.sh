#!/usr/bin/env bash
# Bring the database up to date, then run both halves. If either stops, stop the container so the host restarts it.
set -euo pipefail
export WEB_ORIGIN=${WEB_ORIGIN:-${RENDER_EXTERNAL_URL:-http://localhost:3000}}
cd /app/backend
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers &
HOSTNAME=0.0.0.0 node /app/site/web/server.js &
trap 'kill $(jobs -p) 2>/dev/null' TERM INT EXIT
wait -n
