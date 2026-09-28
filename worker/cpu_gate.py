"""跨进程 CPU-bound 段并发上限（性能第三批⑨，2026-08-06）。

2C/3.6G 生产机上 16 个 prefork 进程的 IO 重叠没问题，但 pandas 清洗 / openpyxl
全量写表这类 CPU-bound 段并发时抢核 + 挤内存（多个大 workbook 副本触发 swap），
把交互拖死。本模块 = 跨进程 BoundedSemaphore：数量归 gate（≤LIMIT 路 CPU 段同时跑），
优先级仍归 compose 的 cpu_shares——两层各管一事。

模型（拼装自两个既有先例，勿另造）：
  - ZSET token bucket + Lua 原子 acquire/release
  - 心跳续租线程（member 仍在才刷 score）—— 照 worker/stage_runner.TaskLock
  - process-local 重入计数：produce_*_wide_outputs→_atomic_xlsx_write、
    pdp step5→finalize_incell 天然嵌套，嵌套只耗 1 个 token（否则并发满时内层
    会自己等自己直到超时降级）。

★红线（code review 检查项）：只允许包**纯本地 CPU 段**（pandas/openpyxl/聚合）。
任何含外部 HTTP / CDN 下载的代码段禁止入 gate——否则 token 被 IO 段
占走，gate 名存实亡还拖慢 default 队列的 IO 重叠（IO 重叠是本模块的不动前提）。

降级语义：gate 只能让任务慢，不能让任务死。任何路径都不抛异常——
  - CPU_GATE_ENABLED=0 → 全放行（一键回滚）
  - redis 挂 / Lua 失败 → fail-open 放行 + send_alert（dedupe）
  - 等满 CPU_GATE_ACQUIRE_TIMEOUT_SEC 没拿到 → log_warn + 放行（不占名额，
    过载窗口自然收敛）

使用：
  from worker.cpu_gate import cpu_gate
  with cpu_gate('finalize_incell'):
      ...  # 纯 CPU 段
"""
from __future__ import annotations

import functools
import logging
import os
import random
import threading
import time
import uuid
from contextlib import contextmanager
from typing import Callable, Iterator, TypeVar

_F = TypeVar('_F', bound=Callable)

logger = logging.getLogger(__name__)

CPU_GATE_KEY = 'cpu:gate'  # 单桶，全 worker 容器共享 = 机器级信号量


def _env_num(name, default, cast):
    """cross-review #9：裸 int(env) 在畸形值时让 8 个 task 模块 import 全炸、worker
    起不来——恰是「观察期手滑改 env」最可能发生的事故。非法值 warn + 回落默认。"""
    raw = os.environ.get(name)
    if raw is None:
        return default
    try:
        return cast(raw)
    except (TypeError, ValueError):
        logger.warning('cpu_gate 非法 env %s=%r，回落默认 %s', name, raw, default)
        return default


CPU_GATE_ENABLED = os.environ.get('CPU_GATE_ENABLED', '1') not in ('0', 'false', 'False')
CPU_GATE_LIMIT = _env_num('CPU_GATE_LIMIT', 2, int)  # ≈物理核数；观察期可 env 降 1，不建议 >2（内存装不下第三个大 workbook）
CPU_GATE_TTL_MS = _env_num('CPU_GATE_TTL_MS', 120_000, int)  # 无心跳存活 2min（崩溃泄漏兜底）
CPU_GATE_HEARTBEAT_SEC = _env_num('CPU_GATE_HEARTBEAT_SEC', 20, float)  # TTL 的 1/6，与 TaskLock 比例同阶
CPU_GATE_ACQUIRE_TIMEOUT_SEC = _env_num('CPU_GATE_ACQUIRE_TIMEOUT_SEC', 300, float)

# 等待可达分钟级（前面是合法长段），不要用恒定 100ms poll
_POLL_START_SEC = 0.2
_POLL_BACKOFF = 1.5
_POLL_MAX_SEC = 2.0

_redis = None
_acquire_script = None
_release_script = None
_renew_script = None

_local = threading.local()  # 重入深度（prefork 单进程单任务线程，thread-local 即 process-local）


def _get_redis():
    global _redis
    if _redis is None:
        try:
            import redis as _redis_mod
            url = os.environ.get('REDIS_URL', 'redis://localhost:6379/0')
            # cross-review #1（high）：必须带 socket 超时——redis 半开（容器冻结/OOM，
            # 非 connection refused）时无超时的 RPC 会无限阻塞在 recv，acquire/心跳/
            # release 同时挂死全部 worker，fail-open 只覆盖快速抛错不覆盖 hang。
            # 超时抛异常后自然走既有 fail-open / TTL 蒸发分支，语义与设计一致。
            _redis = _redis_mod.from_url(url, decode_responses=True,
                                         socket_timeout=5, socket_connect_timeout=3)
        except Exception as e:
            logger.warning('cpu_gate redis init failed: %s', e)
            return None
    return _redis


_ACQUIRE_LUA = """
-- KEYS[1] = cpu:gate
-- ARGV[1] = limit, ARGV[2] = member, ARGV[3] = now_ms, ARGV[4] = ttl_ms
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

# 心跳续租：member 仍在才刷 score + key TTL（防止释放后误复活；照 TaskLock「仍持有才刷新」）
_RENEW_LUA = """
if redis.call('ZSCORE', KEYS[1], ARGV[1]) then
    redis.call('ZADD', KEYS[1], ARGV[2], ARGV[1])
    redis.call('PEXPIRE', KEYS[1], ARGV[3])
    return 1
end
return 0
"""


def _scripts():
    global _acquire_script, _release_script, _renew_script
    r = _get_redis()
    if r is None:
        return None
    if _acquire_script is None:
        _acquire_script = r.register_script(_ACQUIRE_LUA)
    if _release_script is None:
        _release_script = r.register_script(_RELEASE_LUA)
    if _renew_script is None:
        _renew_script = r.register_script(_RENEW_LUA)
    return r


def _alert_fail_open(reason: str) -> None:
    try:
        from worker.alerts import send_alert
        send_alert('fail-open', f'cpu_gate {reason} → 放行（CPU 段并发上限失效）',
                   dedupe_key='fail-open-cpu-gate')
    except Exception:
        logger.exception('cpu_gate send_alert failed')


def _heartbeat_loop(member: str, stop: threading.Event) -> None:
    """H5/H6 级别的段（7500 行嵌图 save）单段分钟级、远超 TTL——纯 TTL 方案不可用，
    合法长段靠心跳无限续；worker 被 OOM/SIGKILL 后心跳消失，token ≤TTL 自动蒸发。"""
    while not stop.wait(CPU_GATE_HEARTBEAT_SEC):
        try:
            if _scripts() is None:
                continue
            _renew_script(keys=[CPU_GATE_KEY],
                          args=[member, int(time.time() * 1000), CPU_GATE_TTL_MS])
        except Exception as e:
            logger.warning('cpu_gate heartbeat renew failed (transient, keep trying): %s', e)


@contextmanager
def _as_holder() -> Iterator[None]:
    """标记本进程「已在 gate 内」（含降级放行）——嵌套调用直接过，只耗 1 token。"""
    _local.depth = getattr(_local, 'depth', 0) + 1
    try:
        yield
    finally:
        _local.depth -= 1


@contextmanager
def cpu_gate(section: str = '') -> Iterator[bool]:
    """包住纯 CPU-bound 段。永不抛异常、永不让任务失败。

    yield True = 持 token（或 gate 关闭）/ False = 降级放行——调用方无需分支，仅供日志。
    """
    # 重入：外层已持 token（或已降级放行）→ 内层直接过
    if getattr(_local, 'depth', 0) > 0:
        with _as_holder():
            yield True
        return

    if not CPU_GATE_ENABLED:
        with _as_holder():
            yield True
        return

    r = _scripts()
    if r is None:
        _alert_fail_open(f'redis 不可用（section={section}）')
        with _as_holder():
            yield False
        return

    member = uuid.uuid4().hex[:16]
    start = time.time()
    acquired = False
    poll = _POLL_START_SEC

    while time.time() - start < CPU_GATE_ACQUIRE_TIMEOUT_SEC:
        try:
            now_ms = int(time.time() * 1000)
            ok = _acquire_script(keys=[CPU_GATE_KEY],
                                 args=[CPU_GATE_LIMIT, member, now_ms, CPU_GATE_TTL_MS])
        except Exception:
            logger.exception('cpu_gate acquire Lua failed (section=%s)', section)
            _alert_fail_open(f'Lua 失败（section={section}）')
            with _as_holder():
                yield False
            return
        if int(ok) == 1:
            acquired = True
            break
        time.sleep(poll * random.uniform(0.8, 1.2))
        poll = min(poll * _POLL_BACKOFF, _POLL_MAX_SEC)

    if not acquired:
        # 等 300s 还满 = 前面真有分钟级大活；再排会拖爆 slow 队列 2 槽的排队链。
        # 放行不占 ZSET 名额，过载窗口自然收敛。R4：此 log 是事后归因锚点，别删。
        # cross-review #4：持续饱和时等待者陆续越闸（LIMIT 被突破）是设计取舍，但
        # 不能只留静默日志——升级为 dedupe 告警，让「机器长期过载」变成可见信号。
        logger.warning('cpu_gate acquire timeout after %.0fs → 降级放行 (section=%s, limit=%d)',
                       CPU_GATE_ACQUIRE_TIMEOUT_SEC, section, CPU_GATE_LIMIT)
        _alert_fail_open(f'acquire 超时 {CPU_GATE_ACQUIRE_TIMEOUT_SEC:.0f}s（section={section}，'
                         f'持续饱和越闸，机器可能长期过载）')
        with _as_holder():
            yield False
        return

    # cross-review #3：Thread.start() 在线程耗尽时抛 RuntimeError——此刻 token 已
    # ZADD，若异常穿透则 token 泄漏到 TTL 且任务被判 failed（违反 never-throw 契约）。
    # 失败时无心跳继续执行：短段无影响；分钟级长段最坏被 TTL 误清，属既有崩溃恢复语义。
    stop = threading.Event()
    hb: threading.Thread | None = None
    try:
        hb = threading.Thread(target=_heartbeat_loop, args=(member, stop), daemon=True)
        hb.start()
    except Exception as e:
        hb = None
        logger.warning('cpu_gate heartbeat thread start failed（无心跳续租，长段可能被 TTL 清）: %s', e)
    try:
        with _as_holder():
            yield True
    finally:
        stop.set()
        if hb is not None:
            hb.join(timeout=2)
        try:
            _release_script(keys=[CPU_GATE_KEY], args=[member])
        except Exception:
            # TTL 兜底蒸发，不影响正确性
            logger.exception('cpu_gate release Lua failed (section=%s)', section)


def cpu_gated(section: str) -> Callable[[_F], _F]:
    """函数入口包裹版：整个函数体是纯 CPU 段时用（util 入口一行装饰即可）。
    ★红线同 cpu_gate：被装饰函数内不得含 vendor HTTP / 下载。"""
    def deco(fn: _F) -> _F:
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            with cpu_gate(section):
                return fn(*args, **kwargs)
        return wrapper  # type: ignore[return-value]
    return deco


def get_active_count() -> int:
    """Diagnostic: 当前持 token 数（近似值，不清 stale）。"""
    r = _get_redis()
    if r is None:
        return 0
    try:
        return r.zcard(CPU_GATE_KEY) or 0
    except Exception:
        return 0
