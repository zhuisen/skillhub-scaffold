#!/usr/bin/env bash
# safe-deploy.sh — rebuild + deploy skill-hub WITHOUT killing in-flight tasks.
#
# Why this exists:
#   `docker compose ... up -d --build` rebuilds the worker image and then
#   RECREATES every worker container. Docker's default stop_grace_period is 10s,
#   so any task still running gets SIGKILL'd after 10s — far short of a
#   950-ASIN sales job (今天就这么杀了一个). Celery is configured with
#   task_acks_late=True + visibility_timeout=86400 (worker/celery_app.py), so a
#   killed in-flight task is NOT auto-redelivered for 24h; the user just sees a
#   task stuck in 'processing'. The stage-aware skills can resume from their
#   _workspace manifest on the next run, but the running job is still lost.
#
# What this script does instead:
#   (a) BUILD the new images first — does NOT touch running containers.
#   (b) Query the live DB for status='processing' task count.
#   (c) If tasks are in flight, refuse the blunt full recreate and offer:
#         --wait     poll until processing==0, then do a full `up -d` recreate
#         --rolling  recreate the worker pools ONE AT A TIME (worker / worker-slow
#                    / worker-fast), sleeping between each so the other pools keep
#                    draining + can pick up redelivered work. nextjs / dispatch /
#                    scheduler / beat are recreated normally (they hold no task).
#       Without a mode flag, it DEFAULTS to --wait (drain to zero) when tasks are in flight.
#   (d) If NO tasks are in flight, do the normal full `up -d` recreate.
#
#   Rolling is best-effort, not a hard guarantee: recreating a worker pool still
#   stops whatever is running on it. The ONLY mode that never interrupts a task
#   is --wait. Use --rolling when you must ship now and can tolerate redelivery
#   of the few tasks on the pool currently being recreated (stage-aware skills
#   resume; one-shot skills get requeued by visibility_timeout / a manual retry).
#
# Usage:
#   ./scripts/safe-deploy.sh [--wait | --rolling] [options]
#
# Modes (mutually exclusive):
#   --wait              Build, then poll until 0 processing tasks, then full recreate.
#   --rolling           Build, then recreate worker pools one at a time + the rest.
#   (no mode)           Build; if tasks in flight, default to --wait (drain); else full recreate.
#
# Options:
#   --bump X.Y.Z        Bump package.json version before build (mirrors deploy-local.sh).
#   --no-cache          docker build --no-cache (schema / Dockerfile big changes).
#   --wait-timeout SEC  Max seconds to wait in --wait mode (default 3600; 0 = forever).
#   --poll SEC          Poll interval for --wait / drain checks (default 15).
#   --roll-sleep SEC    Sleep between worker pools in --rolling mode (default 20).
#   --prod              Use docker-compose.prod.yml overlay (VPS). Auto-on if
#                       COMPOSE_FILE already includes it; on by default when
#                       /srv/skill-hub is the cwd. Otherwise base compose only.
#   --yes               Don't prompt for confirmation on the full recreate path.
#   -h | --help         Print this header.
#
# Examples:
#   ./scripts/safe-deploy.sh --prod --rolling --bump 2.6.154
#   ./scripts/safe-deploy.sh --wait --wait-timeout 7200
#   ./scripts/safe-deploy.sh                       # no in-flight tasks → full deploy
set -euo pipefail

cd "$(dirname "$0")/.."

# ── arg parse ──────────────────────────────────────────────────────────────
MODE=""                 # "", "wait", "rolling"
NEW_VERSION=""
NO_CACHE=""
WAIT_TIMEOUT=3600
POLL=15
ROLL_SLEEP=20
ASSUME_YES=0
USE_PROD=0
PROD_EXPLICIT=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --wait)        MODE="wait"; shift ;;
    --rolling)     MODE="rolling"; shift ;;
    --bump)        NEW_VERSION="${2:?--bump needs a version}"; shift 2 ;;
    --no-cache)    NO_CACHE="--no-cache"; shift ;;
    --wait-timeout) WAIT_TIMEOUT="${2:?--wait-timeout needs seconds}"; shift 2 ;;
    --poll)        POLL="${2:?--poll needs seconds}"; shift 2 ;;
    --roll-sleep)  ROLL_SLEEP="${2:?--roll-sleep needs seconds}"; shift 2 ;;
    --prod)        USE_PROD=1; PROD_EXPLICIT=1; shift ;;
    --yes|-y)      ASSUME_YES=1; shift ;;
    -h|--help)     grep '^# ' "$0" | sed 's/^# \?//'; exit 0 ;;
    *) echo "Unknown arg: $1 (try --help)" >&2; exit 1 ;;
  esac
done

if [[ -n "$MODE" && "$MODE" == "wait" ]] && [[ "$WAIT_TIMEOUT" != "0" ]] \
   && ! [[ "$WAIT_TIMEOUT" =~ ^[0-9]+$ ]]; then
  echo "Bad --wait-timeout: $WAIT_TIMEOUT" >&2; exit 1
fi

# ── compose file resolution ────────────────────────────────────────────────
# Prefer an explicit --prod. Otherwise auto-detect: if COMPOSE_FILE env already
# names the prod overlay, or cwd is the VPS clone (/srv/skill-hub), use prod.
if [[ "$PROD_EXPLICIT" -eq 0 ]]; then
  if [[ "${COMPOSE_FILE:-}" == *docker-compose.prod.yml* ]]; then
    USE_PROD=1
  elif [[ "$PWD" == /srv/skill-hub* ]]; then
    USE_PROD=1
  fi
fi

COMPOSE=(docker compose -f docker-compose.yml)
if [[ "$USE_PROD" -eq 1 ]]; then
  COMPOSE+=(-f docker-compose.prod.yml)
fi
echo "→ compose: ${COMPOSE[*]}"

# Services that hold a running task (must be handled carefully).
WORKER_POOLS=(worker worker-slow worker-fast)
# Services safe to recreate any time (hold no in-flight task state).
SAFE_SERVICES=(nextjs dispatch scheduler beat)

# ── optional version bump (same mechanism as deploy-local.sh) ──────────────
if [[ -n "$NEW_VERSION" ]]; then
  echo "→ Bumping package.json → $NEW_VERSION"
  node -e "
    const fs=require('fs');
    const p=JSON.parse(fs.readFileSync('package.json','utf8'));
    p.version=process.argv[1];
    fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n');
  " "$NEW_VERSION"
fi
# Read version without hard-depending on node — the VPS `deploy` user has no node
# (deploys historically used deploy_v*.sh). Fall back to python3, then grep.
VERSION=$(node -e "console.log(JSON.parse(require('fs').readFileSync('package.json','utf8')).version)" 2>/dev/null \
  || python3 -c "import json;print(json.load(open('package.json'))['version'])" 2>/dev/null \
  || grep -m1 '"version"' package.json | sed -E 's/.*"version"[^"]*"([^"]+)".*/\1/')
echo "→ Target version: v$VERSION"

# ── (a) BUILD new images — does NOT touch running containers ────────────────
echo "→ Building images (does not restart anything yet)..."
"${COMPOSE[@]}" build $NO_CACHE nextjs worker worker-slow worker-fast scheduler beat dispatch migrator

# ── (b) count in-flight tasks straight from the live DB ────────────────────
count_processing() {
  "${COMPOSE[@]}" exec -T postgres \
    psql -U skillhub -d skillhub -tAc \
    "select count(*) from tasks where status='processing' and deleted_at is null" \
    2>/dev/null | tr -d '[:space:]'
}

list_processing() {
  "${COMPOSE[@]}" exec -T postgres \
    psql -U skillhub -d skillhub -c \
    "select id, user_id, skill, started_at, now()-started_at as running_for
       from tasks where status='processing' and deleted_at is null
       order by started_at" 2>/dev/null || true
}

PROCESSING=$(count_processing)
if ! [[ "$PROCESSING" =~ ^[0-9]+$ ]]; then
  echo "✗ Could not read processing-task count from postgres." >&2
  echo "  Is the stack up? Try: ${COMPOSE[*]} ps" >&2
  exit 3
fi
echo "→ In-flight tasks (status='processing'): $PROCESSING"

# ── migrator (schema sync) — one-shot, safe regardless of mode ─────────────
run_migrator() {
  echo "→ Running migrator (drizzle-kit push --force)..."
  "${COMPOSE[@]}" run --rm migrator
}

# ── full recreate (the blunt path — only when safe / drained) ───────────────
full_recreate() {
  run_migrator
  echo "→ Full recreate: ${SAFE_SERVICES[*]} ${WORKER_POOLS[*]}..."
  "${COMPOSE[@]}" up -d --force-recreate \
    "${SAFE_SERVICES[@]}" "${WORKER_POOLS[@]}"
}

# ── rolling worker recreate: one pool at a time ─────────────────────────────
rolling_recreate() {
  run_migrator

  echo "→ Recreating non-worker services first (hold no task): ${SAFE_SERVICES[*]}"
  "${COMPOSE[@]}" up -d --no-deps --force-recreate "${SAFE_SERVICES[@]}"

  for pool in "${WORKER_POOLS[@]}"; do
    local before
    before=$(count_processing)
    echo "→ Rolling pool '$pool' (in-flight platform-wide right now: $before)"
    # --no-deps: don't drag postgres/redis. --force-recreate: pick up new image.
    # For the replicated 'worker' service this recreates all its replicas
    # together (compose limitation), but the other two pools + redelivery keep
    # the platform serving. Stage-aware skills resume from their manifest.
    "${COMPOSE[@]}" up -d --no-deps --force-recreate "$pool"
    echo "  ↳ '$pool' recreated. Sleeping ${ROLL_SLEEP}s so other pools drain/absorb..."
    sleep "$ROLL_SLEEP"
  done
}

# ── --wait: drain to zero then full recreate ───────────────────────────────
wait_drain_then_full() {
  # 2026-06-18 企业级审计 A(codex) — 先暂停 scheduler 再 drain。否则 scheduler 每 1s
  # 把新 queued 任务标 processing，count 永远回不到 0 → drain 死等。scheduler 不持任务
  # 状态(SAFE_SERVICES)，stop 后 full_recreate 的 `up -d` 会把它重新拉起。
  echo "→ --wait: pausing scheduler so no NEW tasks enter 'processing'..."
  "${COMPOSE[@]}" stop scheduler >/dev/null 2>&1 || true
  echo "→ --wait: polling until 0 processing tasks (timeout ${WAIT_TIMEOUT}s, poll ${POLL}s)..."
  local waited=0
  while :; do
    local n
    n=$(count_processing)
    if [[ "$n" == "0" ]]; then
      echo "  ↳ drained: 0 in-flight tasks. Proceeding to full recreate."
      break
    fi
    if [[ "$WAIT_TIMEOUT" != "0" && "$waited" -ge "$WAIT_TIMEOUT" ]]; then
      echo "✗ --wait timed out after ${waited}s with $n task(s) still processing:" >&2
      list_processing >&2
      echo "  Re-run with --rolling to ship now, or a larger --wait-timeout." >&2
      echo "  Restarting the paused scheduler before exit..." >&2
      "${COMPOSE[@]}" start scheduler >/dev/null 2>&1 || true
      exit 4
    fi
    echo "  ↳ still $n in flight (${waited}s elapsed); sleeping ${POLL}s..."
    sleep "$POLL"
    waited=$((waited + POLL))
  done
  full_recreate   # 'up -d --force-recreate' 含 scheduler(SAFE_SERVICES) → 重新上线
}

# ── decide ──────────────────────────────────────────────────────────────────
echo "════════════════════════════════════════════════════════════════"
if [[ "$PROCESSING" -eq 0 ]]; then
  echo " No in-flight tasks → safe to do a full recreate."
  if [[ -n "$MODE" ]]; then
    echo " (mode --$MODE given but unnecessary; doing full recreate.)"
  fi
  if [[ "$ASSUME_YES" -eq 0 ]]; then
    read -r -p " Proceed with full recreate to v$VERSION? [y/N] " ans
    [[ "$ans" =~ ^[Yy]$ ]] || { echo "Aborted."; exit 0; }
  fi
  full_recreate
else
  echo " ⚠ $PROCESSING task(s) currently RUNNING. A full recreate would KILL them"
  echo "   (Docker default 10s grace; Celery acks_late → no auto-redelivery for 24h)."
  echo ""
  list_processing
  echo ""
  case "$MODE" in
    wait)    wait_drain_then_full ;;
    rolling) rolling_recreate ;;
    *)
      # 2026-06-18 企业级审计 A — 默认走 --wait(drain)：零中断是默认，不再退 2 让人选。
      # 需立即上线、可容忍重投 → 显式 --rolling。
      echo " No mode flag → defaulting to --wait (drain to zero; NEVER interrupts a task)."
      echo " (Need to ship NOW and can tolerate redelivery? re-run with --rolling.)"
      wait_drain_then_full
      ;;
  esac
fi

# ── (e) summary ─────────────────────────────────────────────────────────────
echo ""
echo "→ Waiting for nextjs to answer..."
for _ in $(seq 1 20); do
  if curl --noproxy '*' -sf http://127.0.0.1:3000/api/auth/me -o /dev/null 2>&1 \
     || curl --noproxy '*' -s http://127.0.0.1:3000 | grep -q "<!DOCTYPE html>"; then
    break
  fi
  sleep 1
done

CONTAINER_VERSION=$("${COMPOSE[@]}" exec -T nextjs sh -c \
  "node -e \"console.log(JSON.parse(require('fs').readFileSync('package.json','utf8')).version)\"" \
  2>/dev/null | tr -d '\r' || true)
POST_PROCESSING=$(count_processing || echo '?')

echo ""
echo "════════════════════════════════════════════════════════════════"
echo " safe-deploy summary"
echo "   target version     : v$VERSION"
echo "   nextjs container    : v${CONTAINER_VERSION:-unknown}"
echo "   mode               : ${MODE:-full (no in-flight tasks)}"
echo "   in-flight before    : $PROCESSING"
echo "   in-flight after     : $POST_PROCESSING"
echo "════════════════════════════════════════════════════════════════"

if [[ -n "$CONTAINER_VERSION" && "$CONTAINER_VERSION" != "$VERSION" ]]; then
  echo " ✗ VERSION MISMATCH: package.json=$VERSION container=$CONTAINER_VERSION"
  echo "   Re-run with --no-cache if a stale layer was cached." >&2
  exit 1
fi
echo " ✓ Deployed v$VERSION."
echo " Reminder: bump dashboard RELEASE_NOTE if the version changed (users 抓包过错配)."
echo " If a --rolling deploy interrupted a stage-aware task, it resumes on retry"
echo " (worker/stage_runner manifest). One-shot skills may need a manual re-run."
