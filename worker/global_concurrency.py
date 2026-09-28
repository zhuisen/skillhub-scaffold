"""外部接口全局并发闸 —— 对同一外部服务的总并发上限（跨任务、跨 worker）。

为什么需要：外部服务大多按 IP 限速。单个任务并发看着不高，多个任务同时跑就会叠加，
把出口 IP 打到软封（表现为大量空响应 / 超时），而每个任务自己的重试又会放大压力。
这里做全局配额：不论有几个任务在跑，对某个 endpoint 的在途请求数 ≤ N。

  - 与 cpu_gate 区别：cpu_gate 限的是本机 CPU 密集段，本模块限的是对外请求数。

模型：Redis ZSET + Lua atomic + poll 100ms。
"""
from __future__ import annotations

import logging
import os
import time
import uuid
from contextlib import contextmanager
from typing import Iterator

logger = logging.getLogger(__name__)

GLOBAL_KEY_PREFIX = 'vendor:global:'  # vendor:global:<endpoint>
SALES_GLOBAL_CAP = int(os.environ.get('SALES_GLOBAL_CAP', 40))
KEEPA_GLOBAL_CAP = int(os.environ.get('KEEPA_GLOBAL_CAP', 40))
SLOT_TTL_MS = int(os.environ.get('GLOBAL_SLOT_TTL_MS', 60_000))
ACQUIRE_TIMEOUT_SEC = float(os.environ.get('GLOBAL_ACQUIRE_TIMEOUT_SEC', 30))
POLL_INTERVAL_SEC = 0.1

_redis = None
_acquire_script = None
_release_script = None


def _get_redis():
    global _redis
    if _redis is None:
        try:
            import redis as _redis_mod
            url = os.environ.get('REDIS_URL', 'redis://localhost:6379/0')
            # 2026-08-06 第三批收尾（cross-review #1 同类缺口一并补）：redis 半开
            # （容器冻结/OOM，非 connection refused）时无超时的 RPC 无限阻塞在 recv；
            # 补 socket 超时让其快速抛错走既有异常分支（同机 docker redis，5s 极宽裕）。
            _redis = _redis_mod.from_url(url, decode_responses=True,
                                         socket_timeout=5, socket_connect_timeout=3)
        except Exception as e:
            logger.warning('global_concurrency redis init failed: %s', e)
            return None
    return _redis


_ACQUIRE_LUA = """
local stale_before = tonumber(ARGV[3]) - tonumber(ARGV[4])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', tostring(stale_before))
local active = redis.call('ZCARD', KEYS[1])
if active >= tonumber(ARGV[1]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[3], ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[4])
return 1
"""

_RELEASE_LUA = """
redis.call('ZREM', KEYS[1], ARGV[1])
if redis.call('ZCARD', KEYS[1]) == 0 then redis.call('DEL', KEYS[1]) end
return 1
"""


def _scripts():
    global _acquire_script, _release_script
    r = _get_redis()
    if r is None:
        return None
    if _acquire_script is None:
        _acquire_script = r.register_script(_ACQUIRE_LUA)
    if _release_script is None:
        _release_script = r.register_script(_RELEASE_LUA)
    return r


def _cap_for_endpoint(endpoint: str) -> int:
    if endpoint == 'sales':
        return SALES_GLOBAL_CAP
    if endpoint == 'keepa':
        return KEEPA_GLOBAL_CAP
    return 100  # 兜底高 cap


@contextmanager
def acquire_global_slot(endpoint: str) -> Iterator[bool]:
    """Block until vendor 端 endpoint 全局 active 数 < cap，then ZADD."""
    r = _scripts()
    if r is None:
        # B3 (审计) — 全局 vendor endpoint cap fail-open，接告警：失效则同 endpoint
        # 并发可突破 cap（sales/keepa 40）→ vendor IP 软封。
        from worker.alerts import send_alert
        send_alert('fail-open', f'全局 {endpoint} 并发 cap Redis 不可用 → 放行（IP 软封风险）',
                   dedupe_key=f'fail-open-global-{endpoint}')
        yield True
        return

    cap = _cap_for_endpoint(endpoint)
    req_uuid = uuid.uuid4().hex[:16]
    key = f'{GLOBAL_KEY_PREFIX}{endpoint}'
    start = time.time()
    acquired = False

    while time.time() - start < ACQUIRE_TIMEOUT_SEC:
        try:
            now_ms = int(time.time() * 1000)
            ok = _acquire_script(
                keys=[key],
                args=[cap, req_uuid, now_ms, SLOT_TTL_MS],
            )
            if int(ok) == 1:
                acquired = True
                break
        except Exception:
            logger.exception('acquire_global_slot %s Lua failed', endpoint)
            from worker.alerts import send_alert
            send_alert('fail-open', f'全局 {endpoint} 并发 cap Lua 失败 → 放行（IP 软封风险）',
                       dedupe_key=f'fail-open-global-{endpoint}')
            yield True
            return
        time.sleep(POLL_INTERVAL_SEC)

    if not acquired:
        logger.warning('global slot acquire timeout endpoint=%s after %.1fs',
                       endpoint, ACQUIRE_TIMEOUT_SEC)
        yield False
        return

    try:
        yield True
    finally:
        try:
            _release_script(keys=[key], args=[req_uuid])
        except Exception:
            logger.exception('release_global_slot %s Lua failed', endpoint)


def get_active_count(endpoint: str) -> int:
    """Diagnostic：当前 endpoint 全局 active 数。"""
    r = _get_redis()
    if r is None:
        return 0
    try:
        return r.zcard(f'{GLOBAL_KEY_PREFIX}{endpoint}') or 0
    except Exception:
        return 0
