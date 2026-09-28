"""cpu_gate 单测（性能第三批⑨）。

R7 纪律：凡走 _get_redis 的路径必须 stub——本机 localhost:6379 是 docker 栈真 redis，
不 stub 会真实 ZADD 导致测试周期性挂。用内存 FakeRedis 模拟 ZSET + Lua 语义。
覆盖五条路径：acquire/release、嵌套重入只耗 1 token、并发满超时降级放行、
ENABLED=0 直通、redis 挂 fail-open。
"""
from __future__ import annotations

import threading
import time
import unittest

import pytest

from worker import cpu_gate as cg


class FakeZSetRedis:
    """最小 ZSET 语义：acquire/release/renew 三段 Lua 的等价内存实现。"""

    def __init__(self):
        self.zset: dict[str, float] = {}
        self.lock = threading.Lock()

    # register_script 返回可调用——按 Lua 内容分派
    def register_script(self, lua: str):
        if 'ZCARD' in lua and 'ZADD' in lua and 'stale_before' in lua:
            return self._acquire
        if 'ZREM' in lua:
            return self._release
        if 'ZSCORE' in lua:
            return self._renew
        raise AssertionError(f'unknown lua: {lua[:60]}')

    def _acquire(self, keys, args):
        limit, member, now_ms, ttl_ms = int(args[0]), args[1], int(args[2]), int(args[3])
        with self.lock:
            stale_before = now_ms - ttl_ms
            self.zset = {m: s for m, s in self.zset.items() if s >= stale_before}
            if len(self.zset) >= limit:
                return 0
            self.zset[member] = now_ms
            return 1

    def _release(self, keys, args):
        with self.lock:
            self.zset.pop(args[0], None)
        return 1

    def _renew(self, keys, args):
        member, now_ms = args[0], int(args[1])
        with self.lock:
            if member in self.zset:
                self.zset[member] = now_ms
                return 1
        return 0

    def zcard(self, key):
        return len(self.zset)


@pytest.fixture()
def fake_redis(monkeypatch):
    fake = FakeZSetRedis()
    monkeypatch.setattr(cg, '_redis', fake)
    monkeypatch.setattr(cg, '_acquire_script', None)
    monkeypatch.setattr(cg, '_release_script', None)
    monkeypatch.setattr(cg, '_renew_script', None)
    monkeypatch.setattr(cg, 'CPU_GATE_ENABLED', True)
    monkeypatch.setattr(cg, 'CPU_GATE_LIMIT', 2)
    # 测试不等真实 300s
    monkeypatch.setattr(cg, 'CPU_GATE_ACQUIRE_TIMEOUT_SEC', 0.5)
    monkeypatch.setattr(cg, '_POLL_START_SEC', 0.02)
    # 隔离 thread-local 残留
    cg._local = threading.local()
    return fake


def test_acquire_release_roundtrip(fake_redis):
    with cg.cpu_gate('t1') as held:
        assert held is True
        assert len(fake_redis.zset) == 1
    assert len(fake_redis.zset) == 0  # 释放后清空


def test_nested_reentry_uses_single_token(fake_redis):
    """嵌套只耗 1 token（produce_wide→_atomic_xlsx_write / step5→finalize_incell 范式）。"""
    with cg.cpu_gate('outer') as outer_held:
        assert outer_held is True
        assert len(fake_redis.zset) == 1
        with cg.cpu_gate('inner') as inner_held:
            assert inner_held is True
            assert len(fake_redis.zset) == 1  # 没有第二个 token
        assert len(fake_redis.zset) == 1  # 内层退出不误释放外层
    assert len(fake_redis.zset) == 0


def test_at_capacity_timeout_degrades_to_passthrough(fake_redis):
    """并发满 → 等到超时后放行（held=False），不抛异常、不占名额。"""
    fake_redis.zset = {'m1': time.time() * 1000, 'm2': time.time() * 1000}
    start = time.time()
    with cg.cpu_gate('t3') as held:
        assert held is False
        assert len(fake_redis.zset) == 2  # 降级放行不 ZADD
    assert time.time() - start >= 0.4  # 真等了 timeout 窗口


def test_disabled_bypasses_redis(monkeypatch):
    monkeypatch.setattr(cg, 'CPU_GATE_ENABLED', False)
    cg._local = threading.local()

    def _boom():
        raise AssertionError('disabled 时不应触 redis')

    monkeypatch.setattr(cg, '_scripts', _boom)
    with cg.cpu_gate('t4') as held:
        assert held is True


def test_redis_down_fails_open_with_alert(monkeypatch):
    monkeypatch.setattr(cg, 'CPU_GATE_ENABLED', True)
    monkeypatch.setattr(cg, '_scripts', lambda: None)
    cg._local = threading.local()
    alerts = []
    monkeypatch.setattr(cg, '_alert_fail_open', lambda reason: alerts.append(reason))
    with cg.cpu_gate('t5') as held:
        assert held is False  # 降级放行，不阻塞不抛
    assert len(alerts) == 1


def test_heartbeat_renews_score(fake_redis, monkeypatch):
    """心跳把 score 刷新到新时间（长段不被 stale 清理）。
    轮询等待而非固定 sleep——负载高时固定 0.2s 窗口可能一次心跳都没调度到（flaky）。"""
    monkeypatch.setattr(cg, 'CPU_GATE_HEARTBEAT_SEC', 0.05)
    with cg.cpu_gate('t6'):
        member, score0 = next(iter(fake_redis.zset.items()))
        deadline = time.time() + 3.0
        while time.time() < deadline and fake_redis.zset.get(member, score0) <= score0:
            time.sleep(0.05)
        assert fake_redis.zset[member] > score0
    assert len(fake_redis.zset) == 0


def test_degraded_passthrough_still_marks_reentry(monkeypatch):
    """降级放行路径也要标记重入——内层不得再去抢 token。"""
    monkeypatch.setattr(cg, 'CPU_GATE_ENABLED', True)
    monkeypatch.setattr(cg, '_scripts', lambda: None)
    cg._local = threading.local()
    monkeypatch.setattr(cg, '_alert_fail_open', lambda reason: None)
    with cg.cpu_gate('outer') as held:
        assert held is False
        inner_calls = []
        monkeypatch.setattr(cg, '_scripts', lambda: inner_calls.append(1))
        with cg.cpu_gate('inner') as inner_held:
            assert inner_held is True  # 重入直通
        assert inner_calls == []  # 内层没有触 redis


def test_heartbeat_start_failure_does_not_leak_or_raise(fake_redis, monkeypatch):
    """cross-review #3：Thread.start() 抛 RuntimeError 时不外抛、release 仍执行。"""
    class BoomThread:
        def __init__(self, *a, **k): pass
        def start(self): raise RuntimeError("can't start new thread")
        def join(self, timeout=None): pass

    monkeypatch.setattr(cg.threading, 'Thread', BoomThread)
    with cg.cpu_gate('t8') as held:
        assert held is True
        assert len(fake_redis.zset) == 1
    assert len(fake_redis.zset) == 0  # token 未泄漏


def test_env_num_malformed_falls_back(monkeypatch):
    """cross-review #9：畸形 env 不应让模块级解析炸掉，warn + 回落默认。"""
    monkeypatch.setenv('CPU_GATE_LIMIT_TESTPROBE', 'two')
    assert cg._env_num('CPU_GATE_LIMIT_TESTPROBE', 2, int) == 2
    monkeypatch.setenv('CPU_GATE_LIMIT_TESTPROBE', ' 3 ')
    assert cg._env_num('CPU_GATE_LIMIT_TESTPROBE', 2, int) == 3  # int() 容忍空白


if __name__ == '__main__':
    unittest.main()
