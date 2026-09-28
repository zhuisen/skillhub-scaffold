"""C2/C3 watcher（2026-06-18 企业级审计）— beat 周期检查并发告警。

检查两件外部无法自知的事：
  1. scheduler 活性：scheduler 每 loop 写 scheduler:heartbeat(TTL 15s)。这里读，丢失=
     scheduler livelock/挂了 → 所有新任务永久 queued、用户转圈、无人知（"Workflow 崩了
     空挂 84 分钟"同类）。
  2. 队列积压：queued 任务数超阈值 → 派发跟不上（worker 槽不够 / 调度卡住）。

scheduler 不能告警自己的死（它死了就不跑了），所以这个 watcher 必须跑在【另一个进程】
= beat。beat 也挂的话两者一起静默，但 beat 比 scheduler 简单得多、更不易卡。
"""
from __future__ import annotations

import logging
import os

from worker.celery_app import app

logger = logging.getLogger(__name__)

QUEUE_BACKLOG_ALERT_THRESHOLD = int(os.environ.get('QUEUE_BACKLOG_ALERT_THRESHOLD', 50))


@app.task(name='worker.tasks.monitor.check')
def check() -> dict:
    """beat 调度的健康巡检。返回诊断 dict（也写日志/告警）。"""
    from worker.alerts import send_alert

    result = {'heartbeat': None, 'queued': None, 'alerts': []}

    # 1. scheduler 心跳
    try:
        from worker.redis_client import get_redis as _get_redis
        r = _get_redis()
        if r is not None:
            hb = r.get('scheduler:heartbeat')
            result['heartbeat'] = 'alive' if hb else 'lost'
            if hb is None:
                send_alert(
                    'scheduler-heartbeat-lost',
                    'scheduler:heartbeat 不存在/已过期 → scheduler 可能 livelock 或已挂；新任务将永久卡 queued',
                    dedupe_key='scheduler-heartbeat-lost', level='error',
                )
                result['alerts'].append('scheduler-heartbeat-lost')
    except Exception:
        logger.exception('monitor: heartbeat check failed')

    # 2. 队列积压
    try:
        from sqlalchemy import text

        from worker.db import get_sync_session
        with get_sync_session() as s:
            n = int(s.execute(text(
                "SELECT COUNT(*) FROM tasks WHERE status='queued' AND deleted_at IS NULL"
            )).scalar() or 0)
        result['queued'] = n
        if n > QUEUE_BACKLOG_ALERT_THRESHOLD:
            send_alert(
                'queue-backlog',
                f'queued 任务积压 {n} 个（阈值 {QUEUE_BACKLOG_ALERT_THRESHOLD}）—派发跟不上，查 worker 槽 / 调度',
                dedupe_key='queue-backlog',
            )
            result['alerts'].append('queue-backlog')
    except Exception:
        logger.exception('monitor: queue backlog check failed')

    return result
