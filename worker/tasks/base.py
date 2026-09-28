import json
import logging
import shutil
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import text, update

from worker.config import OUTPUT_DIR
from worker.models import Task
from worker.db import get_sync_session

logger = logging.getLogger(__name__)


def task_output_dir(task_id: str) -> Path:
    """Per-task output sub-dir: OUTPUT_DIR/<task_id>/.

    All artifacts (individual files, zip, summary.json) live under here so
    customers see clean original filenames in the UI download list (no
    '<task_id>__' prefix). Routes resolve files relative to this dir."""
    p = OUTPUT_DIR / task_id
    p.mkdir(parents=True, exist_ok=True)
    return p


def publish_individual_files(task_id: str, src_dir: Path, *, glob: str = '*', subdir: str | None = None) -> int:
    """Layer 1 publication — copy individuals into per-task subdir keeping
    the original basename. Returns count published.

    Layout (subdir=None, default): OUTPUT_DIR/<task_id>/<original_basename>
    Layout (subdir='_individual'): OUTPUT_DIR/<task_id>/_individual/<original_basename>

    v2.3.7 — pass `subdir='_individual'` for batch skills (100+ ASIN /
    100+ image runs) where listing every per-element xlsx in the workspace
    UI clutters the artifacts grid. Outputs route filters entries starting
    with `_`, so `_individual/` is hidden but xlsx remain on disk for
    retry merge (see `_rebuild_zip_for_retry`).

    Layer 2 (zip) still writes into the per-task root (visible)."""
    if not src_dir.exists():
        return 0
    target_dir = task_output_dir(task_id)
    if subdir:
        target_dir = target_dir / subdir
        target_dir.mkdir(parents=True, exist_ok=True)
    count = 0
    for f in src_dir.rglob(glob):
        if not f.is_file():
            continue
        shutil.copy2(str(f), str(target_dir / f.name))
        count += 1
    return count


def get_task_title(task_id: str) -> str | None:
    """读任务标题（产物命名用，例：「任务名-业务名-任务id.xlsx」）。
    查不到 / 出错返回 None，调用方自备回退名——命名美化绝不能阻断产物发布。"""
    try:
        with get_sync_session() as session:
            row = session.execute(
                text('SELECT title FROM tasks WHERE id = :id'), {'id': task_id},
            ).fetchone()
        title = (row[0] or '').strip() if row else ''
        return title or None
    except Exception:
        return None


def update_task_status(task_id: str, status: str, **kwargs) -> bool:
    values = {'status': status}
    if 'output_file' in kwargs:
        values['output_file'] = kwargs['output_file']
    if 'error' in kwargs:
        values['error'] = kwargs['error']
    if status == 'processing':
        values['started_at'] = datetime.now(timezone.utc)
    if status in ('completed', 'failed', 'cancelled'):
        values['finished_at'] = datetime.now(timezone.utc)

    # Cancelled-guard: 'cancelled' is a terminal state set by the user (or by
    # admin SQL). Any worker-driven transition trying to overwrite it back to
    # 'processing' (e.g. redis broker re-delivers a task message after worker
    # restart while acks_late is on) creates a zombie loop where the task
    # never finishes. Filter cancelled out unless the caller is explicitly
    # writing terminal state back (no-op same status).
    updated = False
    try:
        with get_sync_session() as session:
            result = session.execute(
                update(Task)
                .where(Task.id == task_id)
                .where(Task.status != 'cancelled')
                .values(**values)
            )
            rowcount = getattr(result, 'rowcount', None)
            updated = rowcount is None or rowcount != 0
            if rowcount == 0:
                logger.warning(
                    'update_task_status matched 0 rows for %s (status=%s); '
                    'task may be missing or cancelled',
                    task_id, status,
                )
    except Exception as exc:
        logger.warning('update_task_status failed for %s: %s', task_id, exc)
        return False
    # v2.6.7 — SSE fanout after status change so detail page can stop poll
    # immediately on completed/failed.
    try:
        from worker.progress import publish_task_event
        publish_task_event(task_id, f'status.{status}')
    except Exception:
        pass
    return updated


def update_task_progress(task_id: str, step: int, total: int, detail: str, *, step_label: str | None = None, percent: int | None = None, extra: dict | None = None):
    """Legacy progress writer. v2.6.0 — switched from full-overwrite to
    full merge-on-write so callers can no longer accidentally drop
    retryLog / residual_pct / stage / subTasks / any unknown extension
    fields written by other code paths.

    For new code prefer `worker.progress.ProgressReporter` which adds
    throttle + sliding-window ETA + heartbeat + schemaVersion stamping.
    """
    from datetime import datetime, timezone

    data: dict = {'step': step, 'total': total, 'detail': detail}
    if step_label:
        data['stepLabel'] = step_label
    if percent is not None:
        data['percent'] = percent
    if extra:
        data.update(extra)
    # v2.6.0 — uniform stamp so legacy callers also benefit from the
    # staleness indicator (UI sees lastUpdate even from non-Reporter calls).
    data['lastUpdate'] = datetime.now(timezone.utc).isoformat()

    try:
        with get_sync_session() as session:
            existing = session.get(Task, task_id)
            stored: dict = {}
            if existing and existing.progress:
                raw = existing.progress
                try:
                    parsed = json.loads(raw) if isinstance(raw, str) else raw
                except Exception:
                    parsed = None
                if isinstance(parsed, dict):
                    stored = parsed
            # Merge: caller's `data` overwrites for those keys; everything
            # else (retryLog, residual_pct, stage, subTasks, schemaVersion,
            # future fields) is preserved verbatim.
            stored.update(data)
            session.execute(
                update(Task).where(Task.id == task_id).values(progress=json.dumps(stored, ensure_ascii=False))
            )
    except Exception as exc:
        logger.warning('update_task_progress failed for %s: %s', task_id, exc)
    # v2.6.7 — SSE fanout for legacy update_task_progress callers (skills not
    # yet migrated to ProgressReporter still get real-time UI updates).
    try:
        from worker.progress import publish_task_event
        publish_task_event(task_id, 'progress')
    except Exception:
        pass


def append_retry_log_entry(task_id: str, entry: dict) -> None:
    """Append one item to progress.retryLog (creating the array if absent).

    重试跑完后由 skill 调用：把这次重试的记录持久化进 `tasks.progress`
    （就是 UI 已经在轮询的那份 JSON，不用新加列）。"""
    try:
        with get_sync_session() as session:
            existing = session.get(Task, task_id)
            if existing is None:
                return
            try:
                progress_obj = json.loads(existing.progress) if isinstance(existing.progress, str) else (existing.progress or {})
            except Exception:
                progress_obj = {}
            if not isinstance(progress_obj, dict):
                progress_obj = {}
            log = progress_obj.get('retryLog')
            if not isinstance(log, list):
                log = []
            log.append(entry)
            progress_obj['retryLog'] = log
            session.execute(
                update(Task).where(Task.id == task_id).values(progress=json.dumps(progress_obj))
            )
    except Exception as exc:
        logger.warning('append_retry_log_entry failed for %s: %s', task_id, exc)


def update_retry_log_last(task_id: str, patch: dict) -> None:
    """Update the last (in-flight) retryLog entry with completion data."""
    try:
        with get_sync_session() as session:
            existing = session.get(Task, task_id)
            if existing is None:
                return
            try:
                progress_obj = json.loads(existing.progress) if isinstance(existing.progress, str) else (existing.progress or {})
            except Exception:
                progress_obj = {}
            if not isinstance(progress_obj, dict):
                return
            log = progress_obj.get('retryLog')
            if not isinstance(log, list) or not log:
                return
            log[-1] = {**log[-1], **patch}
            progress_obj['retryLog'] = log
            session.execute(
                update(Task).where(Task.id == task_id).values(progress=json.dumps(progress_obj))
            )
    except Exception as exc:
        logger.warning('update_retry_log_last failed for %s: %s', task_id, exc)


def is_task_cancelled(task_id: str) -> bool:
    with get_sync_session() as session:
        task = session.get(Task, task_id)
        if task is None:
            return False
        return task.status == 'cancelled'


def terminal_task_status(task_id: str) -> str | None:
    """Return a DB terminal status that a stale Celery delivery must not reopen.

    Explicit resume/retry requests set the task back to ``queued`` before the
    scheduler publishes a new message, so skipping terminal deliveries does
    not block intentional reruns.
    """
    with get_sync_session() as session:
        task = session.get(Task, task_id)
        if task is None:
            return None
        if task.status in ('completed', 'failed', 'cancelled', 'awaiting_input'):
            return task.status
        return None


class TaskAbortedException(RuntimeError):
    """Raised when a worker detects that its task was deleted mid-flight."""


def is_task_deleted(task_id: str) -> bool:
    """Return True when the task row is missing or soft-deleted.

    This mirrors `is_task_cancelled()` for long-running workers that should
    stop cleanly once the user deletes the task. DB errors are fail-open so a
    transient Postgres hiccup does not abort healthy work.
    """
    try:
        with get_sync_session() as session:
            row = session.execute(
                text('SELECT deleted_at FROM tasks WHERE id = :tid LIMIT 1'),
                {'tid': task_id},
            ).first()
            if row is None:
                return True
            return row[0] is not None
    except Exception:
        return False


def check_task_alive(task_id: str) -> None:
    if is_task_deleted(task_id):
        raise TaskAbortedException(f'Task {task_id} deleted mid-flight')
    if is_task_cancelled(task_id):
        raise RuntimeError('Task cancelled')
