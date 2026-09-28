"""pytest for worker.progress.ProgressReporter (v2.6.0).

5 cases per progress_v2_final.md §7:
1. merge 不丢字段（retryLog / residual_pct / stage 在 step/tick 后仍存在）
2. throttle 500ms（短时多 tick 只写一次 DB；force=True 例外）
3. 滑动 60s ETA（≥5 样本才返回；样本不够时不写 etaSeconds）
4. staleness lastUpdate 字段每次 step/tick/heartbeat 都更新
5. completed 写入顺序（reporter.done() 必须在 status='completed' 之前 — 这里
   只验证 done() 写出 step=total + percent=100 + lastUpdate 最新）
"""
from __future__ import annotations

import json
import os
import sys
import time
from unittest.mock import MagicMock, patch

import pytest


# Stub worker.celery_app + DB pieces so importing worker.progress doesn't
# require Postgres / Redis up.
def _make_stub_session(stored_progress: dict):
    """Returns a context-manager session whose .get(Task, id) returns an
    obj with `.progress` set to stored_progress (mutated by .execute(update))."""
    state = {'progress': json.dumps(stored_progress, ensure_ascii=False) if stored_progress else None}

    class FakeTask:
        def __init__(self): pass
        @property
        def progress(self):
            return state['progress']

    class FakeSession:
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def get(self, model, key): return FakeTask()
        def execute(self, stmt):
            # naive: assume stmt is an Update that has .compile_kwargs or just
            # stash the values dict into state via the captured 'progress' kwarg.
            # SQLAlchemy 2.x: stmt._values has columns mapped. Easier: hijack via
            # _to_dict if present.
            try:
                vals = stmt.compile().params
                if 'progress' in vals:
                    state['progress'] = vals['progress']
            except Exception:
                pass

    sm = MagicMock()
    sm.return_value.__enter__ = lambda s: FakeSession()
    sm.return_value.__exit__ = lambda s, *a: None

    def session_factory():
        s = FakeSession()
        cm = MagicMock()
        cm.__enter__ = lambda _: s
        cm.__exit__ = lambda *_a: None
        return cm

    return session_factory, state


@pytest.fixture
def reporter_with_state():
    """Reporter wired to a stub PG session backed by an in-memory dict."""
    initial = {
        'step': 0, 'total': 5, 'detail': '', 'percent': 0,
        'retryLog': [{'at': '2026-05-10T00:00:00Z', 'asins': ['B0XX']}],
        'residual_pct': {'bad': 12.3},
        'stage': 'preparing',
    }
    factory, state = _make_stub_session(initial)
    with patch('worker.progress.get_sync_session', factory):
        from worker.progress import ProgressReporter
        r = ProgressReporter('task-test', total_steps=5,
                             step_labels=['s1', 's2', 's3', 's4', 's5'])
        yield r, state


# ---- Test 1: merge preserves retryLog/residual_pct/stage ----

def test_merge_preserves_unknown_fields(reporter_with_state):
    r, state = reporter_with_state
    r.step(2, detail='step 2')
    stored = json.loads(state['progress'])

    # New fields written
    assert stored['step'] == 2
    assert stored['stepLabel'] == 's2'
    assert stored['percent'] == 40
    assert stored['schemaVersion'] == 2
    assert 'lastUpdate' in stored

    # OLD fields preserved (this is the regression we care about)
    assert stored['retryLog'] == [{'at': '2026-05-10T00:00:00Z', 'asins': ['B0XX']}]
    assert stored['residual_pct'] == {'bad': 12.3}
    assert stored['stage'] == 'preparing'


# ---- Test 2: throttle 500ms ----

def test_tick_throttle_500ms(reporter_with_state):
    r, state = reporter_with_state
    # First tick force-flushed via step()
    r.step(2)
    snapshot1 = state['progress']

    # Five rapid ticks within 500ms — should NOT write
    for i in range(5):
        r.tick(done=i + 1, total=10, label='ASIN')
    snapshot_after_burst = state['progress']
    assert snapshot1 == snapshot_after_burst, 'throttle failed: rapid ticks should buffer'

    # Final tick (done == total) forces flush
    r.tick(done=10, total=10, label='ASIN')
    final = json.loads(state['progress'])
    assert final['itemDone'] == 10
    assert final['itemTotal'] == 10


# ---- Test 3: ETA sliding window — needs >= 5 samples + non-zero rate ----

def test_eta_requires_min_samples(reporter_with_state):
    r, state = reporter_with_state
    r.step(2)

    # 3 ticks: insufficient samples (need >= 5)
    for i in range(3):
        r.tick(done=i + 1, total=100, label='ASIN')
        time.sleep(0.01)
    r.tick(done=4, total=100, label='ASIN')  # force flush via internal tick
    stored = json.loads(state['progress'])
    assert 'etaSeconds' not in stored, 'ETA should not appear with <5 samples'

    # Add more samples → ETA should appear after force flush
    for i in range(4, 12):
        r.tick(done=i + 1, total=100, label='ASIN')
        time.sleep(0.005)
    # Force a write so we can inspect
    r.heartbeat()
    stored2 = json.loads(state['progress'])
    # With enough samples + monotonically increasing item_done over real time,
    # etaSeconds + ratePerMin should both be set
    assert 'etaSeconds' in stored2 or 'etaSeconds' in stored, \
        'ETA should appear once enough samples accumulate'


# ---- Test 4: lastUpdate refreshes on every flush ----

def test_lastupdate_refreshes(reporter_with_state):
    r, state = reporter_with_state
    r.step(1)
    first = json.loads(state['progress'])['lastUpdate']
    time.sleep(0.05)
    r.step(2)
    second = json.loads(state['progress'])['lastUpdate']
    assert first != second
    assert second > first, 'lastUpdate must be monotonically newer'


# ---- Test 5: done() forces final state ----

def test_done_forces_completion_state(reporter_with_state):
    r, state = reporter_with_state
    r.step(1)
    r.tick(done=2, total=5, label='ASIN')

    r.done(output_file='打包下载.zip')

    stored = json.loads(state['progress'])
    assert stored['step'] == 5
    assert stored['percent'] == 100
    assert stored['stepLabel'] == 's5'
    assert '完成' in stored['detail']
    # Old fields still there
    assert stored['retryLog'] == [{'at': '2026-05-10T00:00:00Z', 'asins': ['B0XX']}]


# ---- Bonus: subtask field-name compat (name/itemDone/itemTotal/itemFailed) ----

def test_subtask_field_names_match_existing_schema(reporter_with_state):
    r, state = reporter_with_state
    r.step(2)
    r.subtask('sales', label='MJ销量', done=10, total=67, failed=1, status='processing')
    stored = json.loads(state['progress'])
    subs = stored['subTasks']
    assert len(subs) == 1
    s = subs[0]
    # Field names MUST match existing TaskSubProgress (Codex review point):
    assert s['name'] == 'sales'
    assert s['label'] == 'MJ销量'
    assert s['itemDone'] == 10
    assert s['itemTotal'] == 67
    assert s['itemFailed'] == 1
    assert s['status'] == 'processing'
