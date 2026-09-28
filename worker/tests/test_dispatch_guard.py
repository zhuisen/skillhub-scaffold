from __future__ import annotations

import importlib
import ast
import sys
import types
from pathlib import Path


class _FakeApp:
    def task(self, *args, **kwargs):
        def decorator(fn):
            return fn

        return decorator


class _FakeRedis:
    """毒丸预算计数用。只实现 _redelivery_budget_exceeded 摸到的方法。"""

    def __init__(self, incr_value: int):
        self._incr_value = incr_value
        self.deleted: list[str] = []

    def incr(self, _key: str) -> int:
        return self._incr_value

    def expire(self, _key: str, _ttl: int) -> None:
        pass

    def delete(self, key: str) -> None:
        self.deleted.append(key)


def _import_dispatch(
    monkeypatch,
    status: str | None,
    calls: list[str],
    *,
    redis: _FakeRedis | None = None,
    status_updates: list | None = None,
):
    def run(task_id: str, _params: dict, _files: dict):
        calls.append(task_id)

    task_module = types.SimpleNamespace(
        run=run,
        run_trend=run,
        run_sales=run,
        run_keepa=run,
    )
    module_names = [
        "example_export",
    ]
    # REDIS_URL：execute_skill 惰性 import stage_runner（TaskLockBusy），后者 from celery_app import REDIS_URL
    monkeypatch.setitem(sys.modules, "worker.celery_app", types.SimpleNamespace(app=_FakeApp(), REDIS_URL="redis://localhost:6379/0"))
    monkeypatch.setitem(sys.modules, "worker.tasks.base", types.SimpleNamespace(
        terminal_task_status=lambda _task_id: status,
        update_task_status=lambda *a, **k: (
            status_updates.append((a, k)) if status_updates is not None else None
        ),
    ))
    # 断路器计数走 redis_client.get_redis()。不 stub 会连上本机真 Redis
    # → 每跑一次套件就真实 INCR 一次，达上限后走断路器分支 → 测试间歇性挂。
    # 单测绝不碰真实外部服务。
    monkeypatch.setitem(sys.modules, "worker.redis_client", types.SimpleNamespace(
        get_redis=lambda: redis,
    ))
    worker_tasks = importlib.import_module("worker.tasks")
    for module_name in module_names:
        monkeypatch.setitem(sys.modules, f"worker.tasks.{module_name}", task_module)
        monkeypatch.setattr(worker_tasks, module_name, task_module, raising=False)
    sys.modules.pop("worker.tasks.dispatch", None)
    return importlib.import_module("worker.tasks.dispatch")


def test_terminal_redelivery_is_acknowledged_without_running_skill(monkeypatch):
    calls: list[str] = []
    mod = _import_dispatch(monkeypatch, "failed", calls)

    assert mod.execute_skill(None, "task-terminal", "example_export", {}, {}) is None
    assert calls == []


def test_processing_delivery_still_runs_skill(monkeypatch):
    calls: list[str] = []
    mod = _import_dispatch(monkeypatch, None, calls)

    assert mod.execute_skill(None, "task-active", "example_export", {}, {}) is None
    assert calls == ["task-active"]


def test_redelivery_budget_exceeded_marks_failed_without_running_skill(monkeypatch):
    """OOM 毒丸断路器：重投超上限 → 标 failed + 不再跑 skill + 计数键清掉。"""
    calls: list[str] = []
    updates: list = []
    fake_redis = _FakeRedis(incr_value=99)
    mod = _import_dispatch(monkeypatch, None, calls, redis=fake_redis, status_updates=updates)

    assert mod.execute_skill(None, "task-poison", "example_export", {}, {}) is None
    assert calls == []
    assert len(updates) == 1
    args, _kwargs = updates[0]
    assert args[0] == "task-poison"
    assert args[1] == "failed"
    assert fake_redis.deleted == ["task:redeliveries:task-poison"]


def test_redelivery_budget_fail_open_without_redis(monkeypatch):
    """Redis 不可用（get_redis 返回 None）→ 预算检查 fail-open，正常执行 skill。"""
    calls: list[str] = []
    mod = _import_dispatch(monkeypatch, None, calls, redis=None)

    assert mod.execute_skill(None, "task-no-redis", "example_export", {}, {}) is None
    assert calls == ["task-no-redis"]


def test_task_lock_busy_handlers_propagate_to_dispatch_retry():
    """所有 task_lock 入口都必须把 TaskLockBusy 上抛给 execute_skill。

    吞掉/return 会 ack broker 的重投；若原持锁 worker 已死，锁过期后也再无消息续跑。
    """
    tasks_dir = Path(__file__).resolve().parents[1] / 'tasks'
    guarded_files = []
    for path in tasks_dir.glob('*.py'):
        source = path.read_text(encoding='utf-8')
        if 'with task_lock(' not in source:
            continue
        guarded_files.append(path.name)
        tree = ast.parse(source, filename=str(path))
        handlers = [
            node for node in ast.walk(tree)
            if isinstance(node, ast.ExceptHandler)
            and isinstance(node.type, ast.Name)
            and node.type.id == 'TaskLockBusy'
        ]
        assert handlers, f'{path.name}: task_lock 入口缺 TaskLockBusy handler'
        for handler in handlers:
            assert any(isinstance(node, ast.Raise) for node in ast.walk(handler)), (
                f'{path.name}: TaskLockBusy 必须上抛给 dispatch retry'
            )
            assert not any(isinstance(node, ast.Return) for node in ast.walk(handler)), (
                f'{path.name}: TaskLockBusy 不能静默 return/ack'
            )
    assert guarded_files, '未发现 task_lock 任务，测试失去覆盖'
