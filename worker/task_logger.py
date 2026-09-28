"""Per-task run log file helper (v2.2.0).

Each task gets one append-only log file at:
    data/output/<task_id>/_run.log

Format: ``[UTC+8] LEVEL message`` — one event per line so the SSE stream
endpoint can naturally chunk by newline. The file is durable across worker
restarts and survives container recreation (because OUTPUT_DIR is a mounted
volume).

Why file-based instead of a structured events table:
- Single-customer dev/debug use case (per 2026-05-10 confirmation)
- Existing vendor scripts already print [N/Total] lines that we want verbatim
- No new schema, no DB write pressure during high-volume sales runs
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Lock

# Per-task append lock — protects against interleaved bytes when sales-lane and
# keepa-lane both write. SQLAlchemy / Redis already serialise their own writes;
# this is purely about line atomicity in the run.log.
_locks: dict[str, Lock] = {}
_locks_lock = Lock()
RUN_LOG_TZ = timezone(timedelta(hours=8), 'UTC+8')


def _get_lock(task_id: str) -> Lock:
    with _locks_lock:
        lk = _locks.get(task_id)
        if lk is None:
            lk = Lock()
            _locks[task_id] = lk
        return lk


def _run_log_path(task_id: str) -> Path:
    # 惰性 import：不在模块级耦合 worker.tasks.base —— 单测常把 base stub 成只含
    # update_task_status，模块级 `from worker.tasks.base import task_output_dir` 会在 import 期
    # 就 ImportError 拖垮所有 import task_logger 的 skill 的测试。延迟到真正写日志时再解析。
    from worker.tasks.base import task_output_dir
    return task_output_dir(task_id) / '_run.log'


def log_run(task_id: str, message: str, level: str = 'INFO') -> None:
    """Append one line to the task's run.log. Best-effort — IO errors are
    swallowed so a transient FS issue can't poison the worker."""
    try:
        path = _run_log_path(task_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(RUN_LOG_TZ).strftime('%Y-%m-%d %H:%M:%S')
        line = f'[{ts}] {level} {message}\n'
        with _get_lock(task_id):
            with open(path, 'a', encoding='utf-8') as f:
                f.write(line)
    except Exception:
        # best-effort：写日志失败绝不拖垮任务（含 base 未就绪的惰性 import 失败 / FS 瞬时故障）。
        pass


def log_info(task_id: str, message: str) -> None:
    log_run(task_id, message, 'INFO')


def log_warn(task_id: str, message: str) -> None:
    log_run(task_id, message, 'WARN')


def log_error(task_id: str, message: str) -> None:
    log_run(task_id, message, 'ERROR')


def log_debug(task_id: str, message: str) -> None:
    log_run(task_id, message, 'DEBUG')


def append_raw(task_id: str, raw_bytes: bytes | str) -> None:
    """Append raw bytes (e.g. vendor subprocess stdout) to the run.log without
    adding our timestamp prefix — the source is presumed to format itself.
    Used by `_run_vendor_task` to avoid double-formatting `[N/Total]` lines.
    """
    try:
        path = _run_log_path(task_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        text = raw_bytes.decode('utf-8', errors='replace') if isinstance(raw_bytes, bytes) else raw_bytes
        with _get_lock(task_id):
            with open(path, 'a', encoding='utf-8') as f:
                f.write(text)
    except Exception:
        # best-effort：写日志失败绝不拖垮任务（含 base 未就绪的惰性 import 失败 / FS 瞬时故障）。
        pass
