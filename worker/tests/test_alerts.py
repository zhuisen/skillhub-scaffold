"""C2/B3 (2026-06-18 企业级审计) — 告警 sink 单元测试。

锁定不变量：
- send_alert 永不抛异常（告警链路故障不能打断主流程）；webhook 未配 → 只 log、不 HTTP。
- _throttled 进程内兜底：Redis 不可用时同 dedupe_key 在窗口内只放行一次（防 fail-open 刷屏）。
"""
from __future__ import annotations

import pytest


def test_throttle_local_fallback_when_redis_down(monkeypatch):
    import worker.alerts as al
    import worker.redis_client as cp
    monkeypatch.setattr(cp, 'get_redis', lambda: None)   # 强制走进程内兜底
    monkeypatch.setattr(al, '_LOCAL_LAST', {})
    monkeypatch.setattr(al, 'ALERT_THROTTLE_SEC', 300)

    assert al._throttled('k1') is False    # 首次 → 放行
    assert al._throttled('k1') is True     # 窗口内 → 节流
    assert al._throttled('k2') is False    # 不同 key → 放行
    assert al._throttled('') is False      # 空 key 不节流


def test_send_alert_no_webhook_never_raises(monkeypatch):
    import worker.alerts as al
    import worker.redis_client as cp
    monkeypatch.setattr(cp, 'get_redis', lambda: None)
    monkeypatch.setattr(al, '_LOCAL_LAST', {})
    monkeypatch.setattr(al, 'ALERT_WEBHOOK_URL', '')

    # webhook 未配 → 只 log，不应抛、不应发 HTTP
    called = {'http': False}

    def _boom(*a, **k):
        called['http'] = True
        raise AssertionError('should not POST when webhook unset')

    monkeypatch.setattr(al.urllib.request, 'urlopen', _boom)
    al.send_alert('fail-open', 'redis down', dedupe_key='dk')
    assert called['http'] is False


def test_send_alert_swallows_webhook_errors(monkeypatch):
    """webhook 配了但 POST 抛 → send_alert 仍不抛（吞掉）。"""
    import worker.alerts as al
    import worker.redis_client as cp
    monkeypatch.setattr(cp, 'get_redis', lambda: None)
    monkeypatch.setattr(al, '_LOCAL_LAST', {})
    monkeypatch.setattr(al, 'ALERT_WEBHOOK_URL', 'https://example.com/hook')
    monkeypatch.setattr(al.urllib.request, 'urlopen',
                        lambda *a, **k: (_ for _ in ()).throw(OSError('network down')))
    # 不抛 = 通过
    al.send_alert('e', 'd', dedupe_key='dk2')


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-v"]))
