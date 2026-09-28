#!/bin/bash
# Local-dev mode: postgres + redis run in Docker, Next.js / dispatch / celery
# run on the host so you can hot-reload them.
set -euo pipefail

if [ ! -f .env ]; then
  echo "ERROR: .env not found. Run: cp .env.example .env" >&2
  exit 1
fi

echo "==> Starting postgres + redis in Docker"
docker compose up -d postgres redis

echo "==> Waiting for postgres"
until docker compose exec -T postgres pg_isready -U skillhub >/dev/null 2>&1; do
  sleep 1
done

echo "==> Applying Drizzle schema"
npx drizzle-kit push

cat <<'EOF'

Infra ready. Start the three host processes in separate terminals:

  # Terminal 1 — Next.js dev server (http://localhost:3000)
  npm run dev

  # Terminal 2 — Python dispatch API (http://localhost:8001)
  .venv/bin/python -m worker.dispatch_server

  # Terminal 3 — Celery worker
  .venv/bin/celery -A worker.celery_app worker --loglevel=info

First-time setup (only once):
  npm install
  python3 -m venv .venv && .venv/bin/pip install -r requirements-worker.txt
EOF
