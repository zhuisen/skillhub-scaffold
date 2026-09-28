"""Operational maintenance tasks for Skill-Hub."""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import sys
from pathlib import Path
from typing import Any

from sqlalchemy import text

from worker.celery_app import app
from worker.config import OUTPUT_DIR
from worker.db import get_sync_session

log = logging.getLogger(__name__)

TASK_DIR_RE = re.compile(r"^\d+$")


def _env_flag(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _iter_task_dirs(output_dir: Path) -> list[Path]:
    if not output_dir.exists():
        return []
    return sorted(
        child
        for child in output_dir.iterdir()
        if child.is_dir() and TASK_DIR_RE.fullmatch(child.name)
    )


def _task_state(session: Any, task_id: str) -> str:
    row = session.execute(
        text("SELECT deleted_at FROM tasks WHERE id = :id LIMIT 1"),
        {"id": task_id},
    ).fetchone()
    if row is None:
        return "orphan"
    return "soft_deleted" if row[0] is not None else "alive"


def _write_audit(session: Any, result: dict[str, Any]) -> None:
    detail = json.dumps(result, ensure_ascii=False, sort_keys=True)[:8000]
    session.execute(
        text(
            """
            INSERT INTO audit_logs
              (actor_user_id, action, target, detail, ip, success, created_at)
            VALUES
              (NULL, 'ops.orphan_output_scan', 'data/output', :detail, NULL, :success, NOW())
            """
        ),
        {
            "detail": detail,
            "success": not result["orphans"] and not result["errors"],
        },
    )


def scan_orphan_output_dirs(
    output_dir: Path = OUTPUT_DIR,
    *,
    delete_orphans: bool = False,
) -> dict[str, Any]:
    """Scan per-task output directories and report DB-missing true orphans.

    By default this is detect-only. Set `delete_orphans=True` only for an
    explicit operator cleanup run; soft-deleted rows are intentionally retained
    for the future retention policy and are never deleted here.
    """
    output_dir = Path(output_dir)
    task_dirs = _iter_task_dirs(output_dir)
    result: dict[str, Any] = {
        "outputDir": str(output_dir),
        "scanned": len(task_dirs),
        "alive": 0,
        "orphans": [],
        "softDeleted": [],
        "deleted": [],
        "errors": [],
        "deleteOrphans": delete_orphans,
    }

    with get_sync_session() as session:
        for task_dir in task_dirs:
            task_id = task_dir.name
            try:
                state = _task_state(session, task_id)
                if state == "alive":
                    result["alive"] += 1
                    continue
                if state == "soft_deleted":
                    result["softDeleted"].append(task_id)
                    continue
                result["orphans"].append(task_id)
                if delete_orphans:
                    try:
                        shutil.rmtree(task_dir)
                        result["deleted"].append(task_id)
                    except Exception as exc:
                        result["errors"].append(f"{task_id}: {type(exc).__name__}: {exc}")
            except Exception as exc:
                result["errors"].append(f"{task_id}: {type(exc).__name__}: {exc}")

        _write_audit(session, result)

    if result["orphans"] or result["errors"]:
        log.warning(
            "orphan output scan: scanned=%d orphans=%d soft_deleted=%d deleted=%d errors=%d",
            result["scanned"],
            len(result["orphans"]),
            len(result["softDeleted"]),
            len(result["deleted"]),
            len(result["errors"]),
        )
    else:
        log.info("orphan output scan: scanned=%d no true orphans", result["scanned"])
    return result


def run_orphan_output_scan_from_env() -> dict[str, Any]:
    delete_orphans = _env_flag("ORPHAN_OUTPUT_CLEANUP_DELETE", default=False)
    return scan_orphan_output_dirs(OUTPUT_DIR, delete_orphans=delete_orphans)


@app.task(name="worker.tasks.maintenance.scan_orphan_outputs", bind=True, ignore_result=False)
def scan_orphan_outputs(self) -> dict[str, Any]:
    return run_orphan_output_scan_from_env()
