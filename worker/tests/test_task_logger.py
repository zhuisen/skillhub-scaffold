from __future__ import annotations

import importlib
import sys
import types
from datetime import datetime, timedelta


def test_run_log_uses_utc_plus_8_timestamp(monkeypatch, tmp_path):
    monkeypatch.setitem(
        sys.modules,
        "worker.tasks.base",
        types.SimpleNamespace(task_output_dir=lambda task_id: tmp_path / task_id),
    )
    sys.modules.pop("worker.task_logger", None)
    task_logger = importlib.import_module("worker.task_logger")

    class FakeDateTime:
        @classmethod
        def now(cls, tz):
            assert tz.utcoffset(None) == timedelta(hours=8)
            return datetime(2026, 5, 27, 18, 30, 4, tzinfo=tz)

    monkeypatch.setattr(task_logger, "datetime", FakeDateTime)

    task_logger.log_info("task-utc8", "hello")

    assert (tmp_path / "task-utc8" / "_run.log").read_text(encoding="utf-8") == (
        "[2026-05-27 18:30:04] INFO hello\n"
    )
