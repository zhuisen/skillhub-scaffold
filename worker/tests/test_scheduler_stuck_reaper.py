"""B5 (2026-06-18 企业级审计) — 卡死 processing 自愈谓词单元测试。

锁定不变量：_is_stuck_processing 只在 started_at 早于 now-threshold 时判卡死；
naive datetime 当 UTC；默认 4h 阈值不会误杀跑几十分钟的长任务。
"""
from __future__ import annotations

import sys
import types
from datetime import datetime, timedelta, timezone

import pytest


def _import_scheduler(monkeypatch):
    monkeypatch.setitem(
        sys.modules, "worker.celery_app",
        types.SimpleNamespace(app=object(), REDIS_URL="redis://localhost:6379/0"),
    )
    sys.modules.pop("worker.scheduler", None)
    import worker.scheduler as sched
    return sched


def test_is_stuck_processing(monkeypatch):
    sched = _import_scheduler(monkeypatch)
    now = datetime(2026, 6, 18, 12, 0, 0, tzinfo=timezone.utc)

    # None started_at → 未启动，不算卡死
    assert sched._is_stuck_processing(None, now, 100) is False
    # 新鲜（50s < 100s 阈值）→ 不卡
    assert sched._is_stuck_processing(now - timedelta(seconds=50), now, 100) is False
    # 超阈值（200s > 100s）→ 卡死
    assert sched._is_stuck_processing(now - timedelta(seconds=200), now, 100) is True
    # naive datetime（无 tz）当 UTC 处理
    assert sched._is_stuck_processing(datetime(2026, 6, 18, 8, 0, 0), now, 100) is True


def test_default_threshold_does_not_kill_legit_long_task(monkeypatch):
    sched = _import_scheduler(monkeypatch)
    now = datetime(2026, 6, 18, 12, 0, 0, tzinfo=timezone.utc)
    # 默认阈值 4h(14400s)：跑 50 分钟的长任务绝不被误判成卡死
    assert sched._is_stuck_processing(
        now - timedelta(minutes=50), now, sched.STUCK_PROCESSING_THRESHOLD_SEC) is False
    # 默认阈值远大于最长任务
    assert sched.STUCK_PROCESSING_THRESHOLD_SEC >= 4 * 3600


def test_task_lock_held_guard(monkeypatch):
    """评审 codex#1/gemini Bug4 — B5 只 reap 已无 task_lock 的任务（worker 退出即释放）。
    持有 task_lock = worker 活着，必须跳过；redis 不可用时保守返回 True（绝不误 reap）。"""
    sched = _import_scheduler(monkeypatch)
    import worker.redis_client as cp

    class _FakeRedis:
        def __init__(self, keys):
            self._keys = set(keys)

        def exists(self, k):
            return 1 if k in self._keys else 0

    monkeypatch.setattr(cp, 'get_redis', lambda: _FakeRedis({'skillhub:task_lock:t1'}))
    assert sched._task_lock_held('t1') is True    # 持锁 → worker 活着 → 不 reap
    assert sched._task_lock_held('t2') is False    # 无锁 → worker 已退出 → 可 reap

    monkeypatch.setattr(cp, 'get_redis', lambda: None)
    assert sched._task_lock_held('t1') is True     # redis 不可用 → 保守不 reap

    def _boom():
        raise RuntimeError('redis exploded')
    monkeypatch.setattr(cp, 'get_redis', _boom)
    assert sched._task_lock_held('t1') is True     # 异常 → fail-safe 不 reap


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-v"]))
