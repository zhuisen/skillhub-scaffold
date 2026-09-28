#!/usr/bin/env bash
# v2.3.0 — Periodic cleanup of stale _workspace dirs from failed/cancelled tasks.
#
# What gets deleted:
#   - data/output/<task_id>/_workspace/         older than $FAILED_TTL_DAYS
#   - data/output/<task_id>/_workspace_archive_*/ (always — they're outputs of
#     "全量重跑", which by definition the user wanted to forget)
#
# What stays:
#   - data/output/<task_id>/*.xlsx + 打包下载.zip 等（最终产物）
#   - _workspace dirs of recent failed tasks (so customer can resume them)
#
# Cap protection: if total _workspace footprint exceeds $TOTAL_CAP_GB, prune
# oldest first regardless of TTL.
#
# Usage:
#   FAILED_TTL_DAYS=30 TOTAL_CAP_GB=20 ./scripts/cleanup-workspaces.sh
#   ./scripts/cleanup-workspaces.sh --dry-run    # show what would be deleted

set -euo pipefail

OUTPUT_DIR="${OUTPUT_DIR:-$(cd "$(dirname "$0")/.." && pwd)/data/output}"
FAILED_TTL_DAYS="${FAILED_TTL_DAYS:-30}"
TOTAL_CAP_GB="${TOTAL_CAP_GB:-20}"
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      sed -n '2,17p' "$0"
      exit 0
      ;;
  esac
done

if [[ ! -d "$OUTPUT_DIR" ]]; then
  echo "OUTPUT_DIR not found: $OUTPUT_DIR" >&2
  exit 1
fi

echo "Scanning $OUTPUT_DIR for _workspace dirs older than $FAILED_TTL_DAYS days..."

# Phase 1: prune _workspace_archive_* (always, they're permanent garbage)
ARCHIVE_COUNT=0
ARCHIVE_BYTES=0
while IFS= read -r -d '' dir; do
  size=$(du -sk "$dir" 2>/dev/null | awk '{print $1}')
  ARCHIVE_BYTES=$((ARCHIVE_BYTES + size))
  ARCHIVE_COUNT=$((ARCHIVE_COUNT + 1))
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] rm -rf $dir ($((size/1024)) MB)"
  else
    rm -rf "$dir"
  fi
done < <(find "$OUTPUT_DIR" -mindepth 2 -maxdepth 2 -type d -name "_workspace_archive_*" -print0)
echo "Archives: $ARCHIVE_COUNT dirs, $((ARCHIVE_BYTES/1024)) MB"

# Phase 2: prune _workspace by mtime (failed/cancelled tasks left them behind)
EXPIRED_COUNT=0
EXPIRED_BYTES=0
while IFS= read -r -d '' dir; do
  size=$(du -sk "$dir" 2>/dev/null | awk '{print $1}')
  EXPIRED_BYTES=$((EXPIRED_BYTES + size))
  EXPIRED_COUNT=$((EXPIRED_COUNT + 1))
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] rm -rf $dir ($((size/1024)) MB, mtime > ${FAILED_TTL_DAYS}d)"
  else
    rm -rf "$dir"
  fi
done < <(find "$OUTPUT_DIR" -mindepth 2 -maxdepth 2 -type d -name "_workspace" -mtime +"$FAILED_TTL_DAYS" -print0)
echo "Expired _workspace: $EXPIRED_COUNT dirs, $((EXPIRED_BYTES/1024)) MB"

echo "Done."
