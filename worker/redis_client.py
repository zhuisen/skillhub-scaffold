"""Shared Redis accessor for the worker side.

单一入口：所有 worker 模块（scheduler 心跳 / dispatch 断路器 / alerts 去重 / monitor）
都从这里取 client，不要各自 `redis.from_url`。

设计要点：
- **懒连接 + 单例**：首次调用才建连接，之后复用（celery prefork 下每个子进程一份）。
- **socket 超时是必须的**：redis 半开（容器冻结 / OOM，而非 connection refused）时，
  无超时的 RPC 会无限阻塞在 recv —— 调度循环会整个僵住。5s/3s 对同机 redis 极宽裕。
- **fail-open**：初始化失败返回 `None`，调用方须自行判空降级（redis 挂掉不该让任务派发死掉）。
"""
from __future__ import annotations

import logging
import os

logger = logging.getLogger(__name__)

REDIS_URL = os.environ.get('REDIS_URL', 'redis://localhost:6379/0')

_redis = None


def get_redis():
    """返回共享 redis client；不可用时返回 None（调用方判空降级）。"""
    global _redis
    if _redis is None:
        try:
            import redis as _redis_mod
            _redis = _redis_mod.from_url(
                REDIS_URL, decode_responses=True,
                socket_timeout=5, socket_connect_timeout=3,
            )
        except Exception as exc:
            logger.warning('redis init failed: %s', exc)
            return None
    return _redis


# 历史别名（旧代码用 _get_redis）
_get_redis = get_redis
