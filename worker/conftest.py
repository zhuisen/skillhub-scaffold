"""worker/ 测试全局夹具。

R7 纪律：本机 localhost:6379 是 docker 栈的**真 redis**——测试绝不能真实读写。
cpu_gate 包裹了 mj_clean / finalize_incell / pdp / MPE 等大量既有被测函数，
默认全局关闸，否则每个走到这些函数的测试都会真实 ZADD cpu:gate（依赖 redis
在线且互相干扰）。test_cpu_gate.py 自测时在用例内显式重新打开并 stub redis。
"""
import threading

import pytest

from worker import cpu_gate as _cg


@pytest.fixture(autouse=True)
def _disable_cpu_gate(monkeypatch):
    monkeypatch.setattr(_cg, 'CPU_GATE_ENABLED', False)
    _cg._local = threading.local()  # 防跨用例重入深度残留
    yield
