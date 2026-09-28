#!/usr/bin/env bash
# Local deploy helper — one-shot rebuild + migrate + restart + verify version.
#
# Why this exists:
#   docker compose build nextjs       → 不会重建 migrator → schema 不同步 → 上线后炸
#   docker compose build nextjs worker → 同上，migrator 还是老的
#   忘了 force-recreate → 旧容器还在跑，看到旧版本 / 旧 schema
#   忘了 hard-refresh 浏览器 → 看到旧 HTML 引用旧 chunk
#
# 这个脚本统一处理：
#   1. （可选）bump package.json version
#   2. 重建 nextjs + worker + migrator（三件套，保证 schema.ts 改动一定带上）
#   3. 跑 migrator 一次（drizzle-kit push --force 同步 schema）
#   4. force-recreate nextjs + worker
#   5. 等 nextjs 起来，curl 检查 + 报告版本
#   6. 提示浏览器要做的事（硬刷新 / 注销重登）
#
# Usage:
#   ./scripts/deploy-local.sh                # 不改版本，只重建+重启
#   ./scripts/deploy-local.sh --bump 1.9.0   # 先把 package.json bump 到 1.9.0
#   ./scripts/deploy-local.sh --no-cache     # 强制清缓存（schema/Dockerfile 大改时用）

set -euo pipefail

cd "$(dirname "$0")/.."

NO_CACHE=""
NEW_VERSION=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bump)
      NEW_VERSION="$2"
      shift 2
      ;;
    --no-cache)
      NO_CACHE="--no-cache"
      shift
      ;;
    -h|--help)
      grep '^# ' "$0" | sed 's/^# \?//'
      exit 0
      ;;
    *)
      echo "Unknown arg: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -n "$NEW_VERSION" ]]; then
  echo "→ Bumping package.json: $NEW_VERSION"
  # Use Node to do the JSON edit safely (preserves formatting)
  node -e "
    const fs = require('fs');
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    pkg.version = process.argv[1];
    fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
  " "$NEW_VERSION"
fi

VERSION=$(node -e "console.log(JSON.parse(require('fs').readFileSync('package.json','utf8')).version)")
echo "→ Target version: $VERSION"

echo "→ Building images (nextjs + worker + scheduler + beat + dispatch + migrator)..."
# v2.6.18 — cookie-pool 已废弃（v2.9.x 实验失败回滚）。所有 worker-image-based 服务都 rebuild。
docker compose build $NO_CACHE nextjs worker scheduler beat dispatch migrator

echo "→ Running migrator (drizzle-kit push --force)..."
docker compose run --rm migrator

echo "→ Force-recreating nextjs + worker + scheduler + beat + dispatch..."
docker compose up -d --force-recreate nextjs worker scheduler beat dispatch

echo "→ Waiting for nextjs healthcheck..."
for i in {1..20}; do
  if curl --noproxy '*' -sf http://127.0.0.1:3000/api/auth/me -o /dev/null 2>&1 \
     || curl --noproxy '*' -s http://127.0.0.1:3000 | grep -q "<!DOCTYPE html>"; then
    break
  fi
  sleep 1
done

CONTAINER_VERSION=$(docker compose exec -T nextjs sh -c "node -e \"console.log(JSON.parse(require('fs').readFileSync('package.json','utf8')).version)\"" 2>/dev/null | tr -d '\r')

echo ""
echo "═══════════════════════════════════════════════"
if [[ "$CONTAINER_VERSION" == "$VERSION" ]]; then
  echo " ✓ Deployed: v$VERSION  (container matches package.json)"
else
  echo " ✗ MISMATCH: package.json=$VERSION, container=$CONTAINER_VERSION"
  echo "   Try: ./scripts/deploy-local.sh --no-cache"
  exit 1
fi
echo "═══════════════════════════════════════════════"
echo ""
echo " Open http://localhost:3000 — sidebar should show v$VERSION"
echo " 如果还显示旧版本：浏览器硬刷新（macOS: Cmd+Shift+R）"
echo " 一直不刷新：DevTools → Application → Storage → Clear site data"
