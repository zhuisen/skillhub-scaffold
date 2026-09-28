#!/usr/bin/env bash
#
# Skill Hub health check — 9 self-tests for customer ops.
#
# Usage:
#   ./scripts/health-check.sh           # report only
#   ./scripts/health-check.sh --fix     # try to auto-recover what's broken
#   ./scripts/health-check.sh --quiet   # exit code only, no per-check log
#
# Exit code:
#   0  all green
#   1  one or more checks failed
#   2  prerequisite missing (docker not installed, etc)
#
# Designed to run from the repo root on the Mac that's hosting the deployment.
# Curl uses --noproxy '*' because the Mac is behind Clash and localhost calls
# would otherwise hit the SOCKS proxy and fail.

set -uo pipefail

cd "$(dirname "$0")/.." || exit 2

FIX=false
QUIET=false
for arg in "$@"; do
  case "$arg" in
    --fix) FIX=true ;;
    --quiet) QUIET=true ;;
    -h|--help)
      grep -E "^# " "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
  esac
done

GREEN='\033[0;32m'; RED='\033[0;31m'; YELLOW='\033[0;33m'; BLUE='\033[0;34m'; NC='\033[0m'
PASS_COUNT=0
FAIL_COUNT=0
WARN_COUNT=0

log()  { $QUIET || echo -e "$@"; }
pass() { PASS_COUNT=$((PASS_COUNT+1)); log "${GREEN}✓${NC} $1"; }
fail() { FAIL_COUNT=$((FAIL_COUNT+1)); log "${RED}✗${NC} $1"; [ -n "${2:-}" ] && log "    ${YELLOW}fix:${NC} $2"; }
warn() { WARN_COUNT=$((WARN_COUNT+1)); log "${YELLOW}!${NC} $1"; }
section() { log "\n${BLUE}── $1 ──${NC}"; }

COMPOSE=(docker compose)
PROD_STACK=false
if [ -f docker-compose.prod.yml ] && [ -f .env ] && grep -qE '^PUBLIC_HOSTNAME=.+' .env; then
  if docker compose -f docker-compose.yml -f docker-compose.prod.yml config --services >/dev/null 2>&1; then
    COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)
    PROD_STACK=true
  fi
fi
compose_cmd() { "${COMPOSE[@]}" "$@"; }

# ─── prereqs ────────────────────────────────────────────
if ! command -v docker >/dev/null 2>&1; then
  echo "docker not installed — install Docker Desktop first" >&2
  exit 2
fi

# ─── 1. Docker daemon ───────────────────────────────────
section "1/9  Docker daemon"
if docker info >/dev/null 2>&1; then
  pass "docker daemon running"
else
  fail "docker daemon not running" "open Docker Desktop, wait 10s, retry"
  if $FIX; then
    log "    → attempting to start Docker Desktop..."
    open -a Docker 2>/dev/null && sleep 15
    docker info >/dev/null 2>&1 && pass "docker started" || fail "still down"
  fi
fi

# ─── 2. Compose services ────────────────────────────────
section "2/9  Compose services up"
EXPECTED=(postgres redis nextjs dispatch worker beat)
RUNNING=$(compose_cmd ps --services --filter "status=running" 2>/dev/null | tr '\n' ' ')
MISSING=()
for svc in "${EXPECTED[@]}"; do
  if echo " $RUNNING " | grep -q " $svc "; then
    pass "$svc running"
  else
    MISSING+=("$svc")
    fail "$svc not running" "${COMPOSE[*]} up -d $svc"
  fi
done
if $FIX && [ ${#MISSING[@]} -gt 0 ]; then
  log "    → bringing up: ${MISSING[*]}"
  compose_cmd up -d "${MISSING[@]}" 2>&1 | tail -5
fi

# ─── 3. Postgres reachable ──────────────────────────────
section "3/9  Postgres ping"
if compose_cmd exec -T postgres psql -U skillhub -d skillhub -c "select 1" >/dev/null 2>&1; then
  pass "postgres responds to SELECT 1"
else
  fail "postgres not responding" "${COMPOSE[*]} restart postgres"
  $FIX && compose_cmd restart postgres
fi

# ─── 4. Redis reachable ─────────────────────────────────
section "4/9  Redis ping"
if [ "$(compose_cmd exec -T redis redis-cli ping 2>/dev/null | tr -d '\r\n')" = "PONG" ]; then
  pass "redis PONG"
else
  fail "redis not responding" "${COMPOSE[*]} restart redis"
  $FIX && compose_cmd restart redis
fi

# ─── 5. Next.js HTTP ────────────────────────────────────
section "5/9  Next.js HTTP 200"
if $PROD_STACK; then
  HTTP_CODE=$(compose_cmd exec -T caddy sh -c "wget -S -O /dev/null http://nextjs:3000/api/auth/me 2>&1 | awk '/HTTP\\// {print \$2; exit}'" 2>/dev/null | tr -d '\r\n')
  HTTP_CODE=${HTTP_CODE:-000}
else
  HTTP_CODE=$(curl --noproxy '*' -sSo /dev/null -w "%{http_code}" --max-time 8 http://127.0.0.1:3000/api/auth/me 2>/dev/null || echo "000")
fi
if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "401" ]; then
  pass "nextjs responds on :3000 (HTTP $HTTP_CODE)"
else
  fail "nextjs unreachable (HTTP $HTTP_CODE)" "${COMPOSE[*]} logs nextjs | tail -30"
  if $FIX; then
    compose_cmd restart nextjs && sleep 5
    if $PROD_STACK; then
      NEW_CODE=$(compose_cmd exec -T caddy sh -c "wget -S -O /dev/null http://nextjs:3000/api/auth/me 2>&1 | awk '/HTTP\\// {print \$2; exit}'" 2>/dev/null | tr -d '\r\n')
      NEW_CODE=${NEW_CODE:-000}
    else
      NEW_CODE=$(curl --noproxy '*' -sSo /dev/null -w "%{http_code}" --max-time 8 http://127.0.0.1:3000/api/auth/me 2>/dev/null || echo "000")
    fi
    [ "$NEW_CODE" = "401" ] && pass "recovered after restart" || fail "still down (HTTP $NEW_CODE)"
  fi
fi

# ─── 6. Cache-Control headers (cf-tunnel deploy critical) ──
section "6/9  Cache-Control headers correct"
if $PROD_STACK; then
  HTML_CACHE=$(compose_cmd exec -T caddy sh -c "wget -S -O /dev/null http://nextjs:3000/dashboard 2>&1 | grep -i '^[[:space:]]*cache-control:' | head -1" 2>/dev/null | sed 's/^[[:space:]]*//' | tr -d '\r\n')
else
  HTML_CACHE=$(curl --noproxy '*' -sI --max-time 5 http://127.0.0.1:3000/dashboard 2>/dev/null | grep -i '^cache-control:' | head -1 | tr -d '\r\n')
fi
if echo "$HTML_CACHE" | grep -qi 'no-store'; then
  pass "HTML pages send no-store (cf-tunnel safe)"
else
  fail "HTML missing no-store header" "check src/middleware.ts; rebuild & restart nextjs"
  log "    got: ${HTML_CACHE:-<none>}"
fi

STATIC_FILE=$(compose_cmd exec -T nextjs sh -c 'ls .next/static/chunks/*.js 2>/dev/null | head -1 | xargs basename' 2>/dev/null | tr -d '\r')
if [ -n "$STATIC_FILE" ]; then
  if $PROD_STACK; then
    STATIC_CACHE=$(compose_cmd exec -T caddy sh -c "wget -S -O /dev/null 'http://nextjs:3000/_next/static/chunks/$STATIC_FILE' 2>&1 | grep -i '^[[:space:]]*cache-control:' | head -1" 2>/dev/null | sed 's/^[[:space:]]*//' | tr -d '\r\n')
  else
    STATIC_CACHE=$(curl --noproxy '*' -sI --max-time 5 "http://127.0.0.1:3000/_next/static/chunks/$STATIC_FILE" 2>/dev/null | grep -i '^cache-control:' | head -1 | tr -d '\r\n')
  fi
  if echo "$STATIC_CACHE" | grep -qi 'immutable'; then
    pass "static chunks long-cached (immutable)"
  else
    warn "static chunks missing immutable: ${STATIC_CACHE:-<none>}"
  fi
fi

# ─── 6b. Caddyfile {$PUBLIC_HOSTNAME} 块存在 (cf 525 regression guard) ──
# 2026-07-01: 加 其他站点域名到 caddy/Caddyfile 时曾误删 skillhub 的
# {$PUBLIC_HOSTNAME} reverse_proxy 块 → caddy 对该 SNI 无证书 → Cloudflare 525。
# 守这条防复发（只认 TLS site 块开头，排除注释行与 http:// redirect 块）。
section "6b   Caddyfile {\$PUBLIC_HOSTNAME} 块 (cf 525 guard)"
if [ -f caddy/Caddyfile ]; then
  if grep -qE '^[[:space:]]*\{\$PUBLIC_HOSTNAME\}[[:space:]]*\{' caddy/Caddyfile; then
    pass "Caddyfile 含 {\$PUBLIC_HOSTNAME} site 块"
  else
    fail "Caddyfile 缺 {\$PUBLIC_HOSTNAME} 块 → Cloudflare 525" "恢复 '{\$PUBLIC_HOSTNAME} { reverse_proxy nextjs:3000 ... }' 块（见 caddy/Caddyfile.bak.*）"
  fi
else
  warn "caddy/Caddyfile 不存在（非 prod stack?）"
fi

# ─── 7. DB schema up to date (v1.2.0+ has cookie health columns) ──
section "7/9  DB schema current"
COOKIE_COLS=$(compose_cmd exec -T postgres psql -U skillhub -d skillhub -tA -c \
  "SELECT count(*) FROM information_schema.columns WHERE table_name='cookies' AND column_name IN ('last_tested_at','last_test_status','last_test_message','last_test_account')" \
  2>/dev/null | tr -d '\r\n')
if [ "$COOKIE_COLS" = "4" ]; then
  pass "cookies table has 4 health-check columns"
else
  fail "cookies missing health columns ($COOKIE_COLS/4)" "${COMPOSE[*]} up migrator"
  $FIX && compose_cmd up migrator 2>&1 | tail -3
fi

# ─── 8. Worker registered cookie_health task ────────────
section "8/9  Worker has cookie_health.check_all"
HAS_TASK=$(compose_cmd exec -T worker python -c \
  "from worker.celery_app import app; print('cookie_health.check_all' in app.tasks)" 2>/dev/null | tr -d '\r\n')
if [ "$HAS_TASK" = "True" ]; then
  pass "cookie_health.check_all registered"
else
  fail "cookie_health task not registered" "${COMPOSE[*]} build worker && ${COMPOSE[*]} up -d --force-recreate worker"
fi


# ─── 9. Cookie health task ran recently (< 1h ago) ────────
section "9/9  Cookie health beat ran < 1h ago"
LAST_TEST=$(compose_cmd exec -T postgres psql -U skillhub -d skillhub -tA -c \
  "SELECT EXTRACT(EPOCH FROM (NOW() - MAX(last_tested_at)))::int FROM cookies WHERE last_tested_at IS NOT NULL" \
  2>/dev/null | tr -d '\r\n')
if [ -z "$LAST_TEST" ] || [ "$LAST_TEST" = "" ]; then
  warn "no cookie has ever been tested (run the worker beat task once: 'docker compose exec worker python -c \"from worker.celery_app import app; app.send_task(\\\"cookie_health.check_all\\\")\"')"
elif [ "$LAST_TEST" -lt 3600 ]; then
  MINS=$((LAST_TEST / 60))
  pass "last cookie test ran ${MINS} min ago"
else
  HOURS=$((LAST_TEST / 3600))
  fail "last cookie test was ${HOURS}h ago (beat may be down)" "${COMPOSE[*]} restart beat"
  $FIX && compose_cmd restart beat
fi

# ─── summary ──────────────────────────────────────────────
log ""
log "${BLUE}─────────────────────────────${NC}"
log "${GREEN}✓ pass: $PASS_COUNT${NC}   ${YELLOW}! warn: $WARN_COUNT${NC}   ${RED}✗ fail: $FAIL_COUNT${NC}"
log "${BLUE}─────────────────────────────${NC}"

if [ "$FAIL_COUNT" -gt 0 ]; then
  log "\n${YELLOW}Tip:${NC} re-run with ${BLUE}--fix${NC} to attempt auto-recovery."
  exit 1
fi
exit 0
