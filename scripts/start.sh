#!/bin/bash
# One-shot Docker bootstrap. The 'migrator' service applies the Drizzle schema
# automatically before nextjs/worker start. Re-run safely.
set -euo pipefail

if [ ! -f .env ]; then
  echo "ERROR: .env not found. Run: cp .env.example .env  and edit AUTH_SECRET." >&2
  exit 1
fi

echo "==> Building and starting services (postgres / redis / migrator / dispatch / nextjs / worker)"
docker compose up -d --build

cat <<EOF

Skill Hub is starting at http://localhost:3000

First-time setup: open http://localhost:3000/register to create the bootstrap
admin account (the first registered user is auto-promoted to admin).
After bootstrap, REGISTRATION_MODE=first-admin-only blocks further signups.

Tail logs:
  docker compose logs -f nextjs migrator dispatch worker
EOF
