"""Progress reporting facade — v2.6.0 → v2.6.7.

v2.6.7 — `publish_task_event(task_id, kind)` redis pub/sub fanout for SSE.
Hook挂在 3 处写入路径之后（update_task_status / update_task_progress /
ProgressReporter._write）让前端 EventSource 能即时收到任务状态变化，避免
1-2s polling 延迟。原 v2.6.0+:

Replaces direct `update_task_progress` calls with a richer ProgressReporter
that handles:

- 500ms write throttle so high-frequency `tick()` calls don't pound PG
- 60-second sliding-window ETA (no historical mean fallback in v2.6.0;
  Phase C will add Redis-backed historical baseline)
- merge-on-write: never blow away retryLog / residual_pct / stage / unknown
  extension fields written by other code paths
- explicit heartbeat() for long synchronous IO
- schemaVersion=2 + lastUpdate stamp so the UI can compute staleness via
  `serverNow - lastUpdate` (worker clock + API clock — bypasses the
  Windows desktop client's local-time skew).

`progress` JSON shape (post v2.6.0):
    {
      // legacy / v1 fields (kept verbatim for fallback rendering)
      step, total, detail, stepLabel, percent,
      itemDone, itemTotal, itemFailed, itemLabel,
      subTasks: [{name, label, itemDone, itemTotal, itemFailed, status}],
      retryLog, residual_pct, stage,
      // v2 additions
      schemaVersion: 2,
      lastUpdate: ISO timestamp,
      etaSeconds: int | omitted (omitted when sample size < 5),
      ratePerMin: int | omitted,
    }

`serverNow` is NOT written to DB — the API layer injects it at response
time so the staleness calculation uses one consistent clock.
"""
from __future__ import annotations

import json
import logging
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone

from sqlalchemy import update

from worker.db import get_sync_session
from worker.models import Task

logger = logging.getLogger(__name__)


# v2.6.22 — 200ms throttle（之前 500ms）— 提升任务进度响应及时性。PG 写入
# 频率上限 ~5/s 仍可接受（典型任务 30-60s × 5 = 150-300 次 write）。
TICK_THROTTLE_MS = 200

# Step transitions and final state must always flush regardless of throttle.
ETA_WINDOW_SEC = 60
ETA_MIN_SAMPLES = 5

# Whitelist of fields a Reporter is allowed to write. Anything else in the
# stored progress object is preserved verbatim during merge — this is how we
# avoid blowing away retryLog / residual_pct / stage / future extensions.
REPORTER_FIELDS = {
    'step', 'total', 'detail', 'stepLabel', 'percent',
    'itemDone', 'itemTotal', 'itemFailed', 'itemLabel',
    'subTasks', 'stage',
    'schemaVersion', 'lastUpdate', 'etaSeconds', 'ratePerMin',
}


def _now_ms() -> int:
    return int(time.monotonic() * 1000)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ----------------------------------------------------------------------
# SSE event fanout (v2.6.7)
# ----------------------------------------------------------------------

_PUBLISH_REDIS = None


def _get_publish_redis():
    """Lazy-init Redis client for publish only (separate from worker's celery
    broker connection — keeps connection lifecycles independent)."""
    global _PUBLISH_REDIS
    if _PUBLISH_REDIS is None:
        try:
            import os
            import redis as _redis_mod
            url = os.environ.get('REDIS_URL', 'redis://localhost:6379/0')
            # 2026-08-06：补 socket 超时（同类缺口）——SSE publish 是增强路径，
            # 调用方全链 try/except，快速失败优于挂死 progress 写入。
            _PUBLISH_REDIS = _redis_mod.from_url(url, socket_timeout=5, socket_connect_timeout=3)
        except Exception:
            return None
    return _PUBLISH_REDIS


def publish_task_event(task_id: str, kind: str = 'update') -> None:
    """Publish a minimal event into redis so SSE subscribers can revalidate.

    Channel routing: we resolve the task's user_id from PG (cached briefly
    in-process to avoid hot-path lookups) and publish to `tasks:user:<userId>`.
    Payload: `{"taskId": str, "kind": str, "ts": iso}`.

    Failures are silent — pub/sub is best-effort; SWR fallback poll covers
    SSE-down scenarios."""
    try:
        client = _get_publish_redis()
        if client is None:
            return
        user_id = _lookup_user_id(task_id)
        if user_id is None:
            return
        import json as _json
        payload = _json.dumps({'taskId': task_id, 'kind': kind, 'ts': _now_iso()})
        client.publish(f'tasks:user:{user_id}', payload)
    except Exception:
        pass


_USER_ID_CACHE: dict[str, int] = {}


# ----------------------------------------------------------------------
# v2.6.8 — Phase C: historical ETA baseline via redis
# ----------------------------------------------------------------------
#
# 任务完成后写一条 (skill, total_items, duration_sec) → redis hash 维护近 N
# 次平均速率。下次任务起始 ETA 就有兜底值（不用等 60s in-task 滑动窗口）。
#
# Key: `skill_runtime:<skill>` → list of last 20 durations (LPUSH + LTRIM)
# Read: `LRANGE skill_runtime:<skill> 0 -1` → list[str(duration_sec_per_item)]
# Aggregate: trimmed mean (drop top/bottom 10%) for robust baseline

HISTORY_KEEP_COUNT = 20
HISTORY_MIN_SAMPLES = 3  # below this, no baseline


def record_skill_runtime(skill: str, total_items: int, duration_sec: float) -> None:
    """Called from worker on task completion. Stores per-item rate so future
    runs of same skill can show ETA from start. Failures silent."""
    if total_items <= 0 or duration_sec <= 0:
        return
    try:
        client = _get_publish_redis()
        if client is None:
            return
        rate_sec_per_item = duration_sec / total_items
        key = f'skill_runtime:{skill}'
        client.lpush(key, f'{rate_sec_per_item:.4f}')
        client.ltrim(key, 0, HISTORY_KEEP_COUNT - 1)
    except Exception:
        pass


def lookup_baseline_rate(skill: str) -> float | None:
    """Trimmed-mean seconds-per-item. Returns None if too few samples."""
    try:
        client = _get_publish_redis()
        if client is None:
            return None
        raw = client.lrange(f'skill_runtime:{skill}', 0, HISTORY_KEEP_COUNT - 1)
        if not raw or len(raw) < HISTORY_MIN_SAMPLES:
            return None
        rates = sorted(float(r) for r in raw)
        # 10% trim each tail (when N>=10), else simple mean
        if len(rates) >= 10:
            trim = max(1, len(rates) // 10)
            rates = rates[trim:-trim]
        if not rates:
            return None
        return sum(rates) / len(rates)
    except Exception:
        return None


def _lookup_user_id(task_id: str) -> int | None:
    """Cache task_id → user_id mapping in-process. Each task's user_id is
    immutable so cache lifetime = worker process lifetime."""
    if task_id in _USER_ID_CACHE:
        return _USER_ID_CACHE[task_id]
    try:
        with get_sync_session() as s:
            t = s.get(Task, task_id)
            if t and getattr(t, 'user_id', None) is not None:
                _USER_ID_CACHE[task_id] = t.user_id
                return t.user_id
    except Exception:
        pass
    return None


@dataclass
class _EtaSample:
    t: float  # monotonic seconds
    item_done: int


class ProgressReporter:
    """High-level progress facade. One instance per task.

    Usage:
        reporter = ProgressReporter(task_id, total_steps=5,
                                    step_labels=['load', 'process', 'save'])
        reporter.step(1, detail='Loading...')
        for i, item in enumerate(items):
            ...
            reporter.tick(done=i+1, total=len(items), label='ASIN')
        reporter.subtask('sales', label='MJ销量', done=45, total=67)
        reporter.heartbeat()  # during long blocking IO
        reporter.done(output_file='打包下载.zip')
    """

    def __init__(
        self,
        task_id: str,
        total_steps: int,
        step_labels: list[str],
        *,
        skill: str | None = None,
    ) -> None:
        """v2.6.8 — `skill` enables Phase C historical ETA baseline. Caller
        passes skill name (same as celery task name); leave None to skip."""
        if total_steps < 1:
            raise ValueError(f'total_steps must be >= 1, got {total_steps}')
        if len(step_labels) != total_steps:
            raise ValueError(
                f'step_labels length ({len(step_labels)}) must match '
                f'total_steps ({total_steps})'
            )
        self.task_id = task_id
        self.total_steps = total_steps
        self.step_labels = step_labels
        self.skill = skill

        self._last_write_ms = 0
        self._buffered_patch: dict | None = None

        self._eta_samples: deque[_EtaSample] = deque(maxlen=120)
        self._buffered_eta_total: int | None = None
        self._started_monotonic = time.monotonic()

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def step(self, idx: int, *, detail: str = '', extra: dict | None = None) -> None:
        """Advance to step `idx` (1-indexed). Always flushes immediately —
        step transitions are user-visible and must not be throttled."""
        if idx < 1 or idx > self.total_steps:
            raise ValueError(f'step idx must be 1..{self.total_steps}, got {idx}')
        patch = {
            'step': idx,
            'total': self.total_steps,
            'detail': detail,
            'stepLabel': self.step_labels[idx - 1],
            'percent': round(idx / self.total_steps * 100),
        }
        if extra:
            patch.update({k: v for k, v in extra.items() if k in REPORTER_FIELDS})
        self._write(patch, force=True)

    def tick(
        self,
        *,
        done: int,
        total: int,
        label: str = 'ASIN',
        failed: int = 0,
        detail_template: str = '{label} {done}/{total}',
    ) -> None:
        """High-frequency item progress within the current step.

        Writes are throttled to TICK_THROTTLE_MS to avoid PG hammering on
        N=10000 loops. Final tick (done == total) flushes immediately."""
        self._record_eta_sample(done, total)
        detail = detail_template.format(done=done, total=total, label=label)
        patch: dict = {
            'detail': detail,
            'itemDone': done,
            'itemTotal': total,
            'itemFailed': failed,
            'itemLabel': label,
        }
        eta_seconds, rate_per_min = self._compute_eta()
        if eta_seconds is not None:
            patch['etaSeconds'] = eta_seconds
            patch['ratePerMin'] = rate_per_min
        force = (done >= total) or (failed > 0)
        self._write(patch, force=force)

    def subtask(
        self,
        sub_id: str,
        *,
        label: str,
        done: int,
        total: int,
        failed: int = 0,
        status: str = 'processing',
    ) -> None:
        """Update one fan-out sub-task. Field names match existing
        TaskSubProgress (`name/itemDone/itemTotal/itemFailed/status`) so the
        existing UI keeps working unchanged."""
        existing_sub = self._read_existing_subtasks()
        merged: list[dict] = []
        replaced = False
        for s in existing_sub:
            if s.get('name') == sub_id:
                merged.append({
                    'name': sub_id,
                    'label': label,
                    'itemDone': done,
                    'itemTotal': total,
                    'itemFailed': failed,
                    'status': status,
                })
                replaced = True
            else:
                merged.append(s)
        if not replaced:
            merged.append({
                'name': sub_id,
                'label': label,
                'itemDone': done,
                'itemTotal': total,
                'itemFailed': failed,
                'status': status,
            })
        # Force flush on first creation or terminal status / failure so the UI
        # sees subtask status changes immediately, not after the throttle window.
        force = not replaced or failed > 0 or status in ('completed', 'failed')
        self._write({'subTasks': merged}, force=force)

    def heartbeat(self) -> None:
        """Force a `lastUpdate` bump even when no other field changed.

        Worker should call this during long synchronous IO (external probe,
        large xlsx parse) so the UI staleness indicator doesn't go red."""
        self._write({}, force=True)

    def done(self, *, output_file: str | None = None) -> None:
        """Final state. v2.6.8 — also records skill runtime → redis hash for
        Phase C historical ETA baseline. **Caller must invoke this BEFORE
        update_task_status('completed')** so UI doesn't stop polling at 95%."""
        patch = {
            'step': self.total_steps,
            'total': self.total_steps,
            'percent': 100,
            'stepLabel': self.step_labels[-1],
            'detail': '完成',
        }
        if output_file:
            patch['detail'] = f'完成 · {output_file}'
        self._write(patch, force=True)

        # Record runtime for next-task ETA baseline (Phase C). Only when we
        # tracked item totals during the task — step-only tasks skip.
        if self.skill and self._buffered_eta_total and self._buffered_eta_total > 0:
            duration = time.monotonic() - self._started_monotonic
            record_skill_runtime(self.skill, self._buffered_eta_total, duration)

    # ------------------------------------------------------------------
    # ETA — sliding 60s window
    # ------------------------------------------------------------------

    def _record_eta_sample(self, item_done: int, item_total: int) -> None:
        """Track samples for sliding-window ETA. Trims anything older than
        ETA_WINDOW_SEC. We restart the window on item_total change because
        that signals a different sub-stage."""
        if self._buffered_eta_total != item_total:
            self._eta_samples.clear()
            self._buffered_eta_total = item_total
        now = time.monotonic()
        self._eta_samples.append(_EtaSample(t=now, item_done=item_done))
        cutoff = now - ETA_WINDOW_SEC
        while self._eta_samples and self._eta_samples[0].t < cutoff:
            self._eta_samples.popleft()

    def _compute_eta(self) -> tuple[int | None, int | None]:
        """In-task sliding window first; fall back to historical baseline
        when in-task samples insufficient (Phase C)."""
        samples = list(self._eta_samples)
        item_total = self._buffered_eta_total
        if item_total is None or item_total <= 0:
            return None, None

        # In-task linear from sliding window
        if len(samples) >= ETA_MIN_SAMPLES:
            first, last = samples[0], samples[-1]
            elapsed = last.t - first.t
            delta_done = last.item_done - first.item_done
            if elapsed > 0 and delta_done > 0:
                rate_per_sec = delta_done / elapsed
                remaining = item_total - last.item_done
                if remaining <= 0:
                    return 0, int(rate_per_sec * 60)
                return int(remaining / rate_per_sec), int(rate_per_sec * 60)

        # Phase C fallback — historical baseline (sec per item)
        if self.skill:
            baseline_sec_per_item = lookup_baseline_rate(self.skill)
            if baseline_sec_per_item and baseline_sec_per_item > 0:
                done_so_far = samples[-1].item_done if samples else 0
                remaining = item_total - done_so_far
                if remaining <= 0:
                    return 0, int(60 / baseline_sec_per_item) if baseline_sec_per_item else None
                return int(remaining * baseline_sec_per_item), int(60 / baseline_sec_per_item)

        return None, None

    # ------------------------------------------------------------------
    # Throttle + merge-write
    # ------------------------------------------------------------------

    def _write(self, patch: dict, *, force: bool) -> None:
        """Buffer the patch; if `force` or throttle window elapsed, flush.

        Merge logic: read current `tasks.progress` JSONB → overlay patch
        keys (only REPORTER_FIELDS) → write back. Unknown fields like
        retryLog / residual_pct stay untouched."""
        # Merge into pending buffer (multiple ticks within the throttle
        # window collapse to one write).
        if self._buffered_patch is None:
            self._buffered_patch = {}
        self._buffered_patch.update(patch)

        now_ms = _now_ms()
        if not force and (now_ms - self._last_write_ms) < TICK_THROTTLE_MS:
            return

        merge_patch = self._buffered_patch
        merge_patch['schemaVersion'] = 2
        merge_patch['lastUpdate'] = _now_iso()

        try:
            with get_sync_session() as session:
                existing = session.get(Task, self.task_id)
                stored: dict = {}
                if existing and existing.progress:
                    raw = existing.progress
                    parsed = json.loads(raw) if isinstance(raw, str) else raw
                    if isinstance(parsed, dict):
                        stored = parsed
                # Overlay only whitelisted fields.
                for k, v in merge_patch.items():
                    stored[k] = v
                session.execute(
                    update(Task)
                    .where(Task.id == self.task_id)
                    .values(progress=json.dumps(stored, ensure_ascii=False))
                )
        except Exception as exc:
            logger.warning('ProgressReporter write failed for %s: %s', self.task_id, exc)
        finally:
            self._buffered_patch = None
            self._last_write_ms = now_ms
        # v2.6.7 — fanout SSE event after successful PG write.
        publish_task_event(self.task_id, 'progress')

    def _read_existing_subtasks(self) -> list[dict]:
        try:
            with get_sync_session() as session:
                existing = session.get(Task, self.task_id)
                if not existing or not existing.progress:
                    return []
                raw = existing.progress
                parsed = json.loads(raw) if isinstance(raw, str) else raw
                if isinstance(parsed, dict):
                    subs = parsed.get('subTasks') or []
                    if isinstance(subs, list):
                        return [s for s in subs if isinstance(s, dict)]
        except Exception as exc:
            logger.warning('Reporter._read_existing_subtasks failed for %s: %s', self.task_id, exc)
        return []
