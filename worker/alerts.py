"""轻量告警 sink（C2/B3，2026-06-18 企业级审计）。

设计目标：把"凭证静默衰减/fail-open 超卖/调度器挂了/队列积压"从"无人知"变成主动推送，
但不引入 Prometheus/Grafana 整套（4GB VPS 跑不起，三方评审共识砍掉）。

- env `ALERT_WEBHOOK_URL` 配了 → POST（默认飞书自定义机器人 text 格式）；没配 → 只 log（永不抛）。
- 双层节流：同 dedupe_key 在 ALERT_THROTTLE_SEC 内只发一次。Redis SET NX EX 为主；Redis 不可用
  （恰是 fail-open 告警的场景）退进程内时间节流，防 Redis outage 期间 webhook 被刷屏。
- send_alert 永不抛异常：告警链路故障绝不能反过来打断主流程。
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.request

logger = logging.getLogger(__name__)

ALERT_WEBHOOK_URL = os.environ.get('ALERT_WEBHOOK_URL', '').strip()
ALERT_THROTTLE_SEC = int(os.environ.get('ALERT_THROTTLE_SEC', 300))

# Redis 不可用时的进程内节流兜底（每进程独立；N worker 最多各发 1 条/窗口，可接受）。
_LOCAL_LAST: dict[str, float] = {}


def _throttled(dedupe_key: str) -> bool:
    """True = 在节流窗口内（本次不发）。"""
    if not dedupe_key:
        return False
    # 主：Redis SET NX EX —— 抢到=首发(不节流)，抢不到=窗口内(节流)。跨进程一致。
    try:
        from worker.redis_client import get_redis as _get_redis
        r = _get_redis()
        if r is not None:
            got = r.set(f'alert:throttle:{dedupe_key}', '1', nx=True, ex=ALERT_THROTTLE_SEC)
            return not got
    except Exception:
        pass
    # 兜底：进程内时间节流（Redis 挂了时防刷屏）。
    now = time.time()
    last = _LOCAL_LAST.get(dedupe_key, 0.0)
    if now - last < ALERT_THROTTLE_SEC:
        return True
    _LOCAL_LAST[dedupe_key] = now
    return False


def _post_webhook(msg: str) -> None:
    """实际发 webhook（在 daemon 线程里跑，绝不阻塞调用方）。"""
    try:
        body = json.dumps({'msg_type': 'text', 'content': {'text': msg}}).encode('utf-8')
        req = urllib.request.Request(
            ALERT_WEBHOOK_URL, data=body,
            headers={'Content-Type': 'application/json'}, method='POST',
        )
        urllib.request.urlopen(req, timeout=5).read()
    except Exception as e:
        try:
            logger.warning('alert webhook POST failed: %s', e)
        except Exception:
            pass


def send_alert(event: str, detail: str, *, dedupe_key: str | None = None, level: str = 'warning') -> None:
    """发一条告警。env 未配 webhook → 只 log。永不抛异常、永不阻塞调用方。

    event: 短事件名（'fail-open' / 'scheduler-heartbeat-lost' / 'queue-backlog' / 'external-api-error'）。
    dedupe_key: 节流键（默认=event）；同键 ALERT_THROTTLE_SEC 内只发一次。
    """
    try:
        key = dedupe_key if dedupe_key is not None else event
        if _throttled(key):
            return
        msg = f'[skill-hub][{level}] {event}: {detail}'
        (logger.error if level == 'error' else logger.warning)('ALERT %s', msg)
        if not ALERT_WEBHOOK_URL:
            return
        # 评审 gemini Bug3 / codex — webhook POST 放后台 daemon 线程。send_alert 装在
        # scheduler/worker 的并发热路径上，同步 urlopen(timeout=5) 会在 webhook 慢/卡时
        # livelock 单线程调度 5s → 全平台派发停摆。fire-and-forget。
        threading.Thread(target=_post_webhook, args=(msg,), daemon=True, name='alert-post').start()
    except Exception as e:  # 告警失败绝不影响主流程
        try:
            logger.warning('send_alert failed (%s): %s', event, e)
        except Exception:
            pass
