"""Scheduler sidecar — 把 `tasks` 表里 status='queued' 的任务公平地派发到 Celery。

独立进程运行（`python -m worker.scheduler`，docker compose 里一个 service）。
每 `SCHEDULER_LOOP_SEC` 秒扫一次库，选出可派发的任务 → 标 processing → `apply_async`。

## 为什么不是 API 直接 apply_async

把「谁先跑」的决策集中到一个地方，才能做公平与背压：

1. **优先级**：high > normal > low
2. **同优先级内按用户 round-robin**：一个用户提 50 个任务不会独占整条队列
3. **每用户在跑上限**（`SCHEDULER_MAX_PER_USER`，默认 6）
4. **每 skill 在跑上限**（`SCHEDULER_MAX_PER_SKILL`，默认 3）：防某个重 skill 挤满 worker
5. **per-queue 物理槽位背压**：目标队列（default/slow/fast）没有空闲 worker 槽时**不派**，
   任务留在 queued 下轮重排——不堆 broker，也不会出现「状态 processing 但没人执行」的假象

## 两条硬纪律（踩过坑）

- **commit-before-publish**：先把 status 改成 processing 并 commit，再 `apply_async`。
  发消息失败立刻回滚成 queued。反过来（先发后改）会在 worker 抢先执行时状态错乱。
- **`FOR UPDATE SKIP LOCKED` 抢锁**：多个 scheduler 实例并存也不会重复派发同一行。

状态机：`queued` →（scheduler 派发）→ `processing`（worker 收到后自己写）→
`completed` / `failed` / `cancelled`。

## 自愈

`reap_stuck_processing()`：processing 超过 `SCHEDULER_STUCK_PROCESSING_SEC`（默认 4h）
且**已不持有 task_lock** 的任务重置回 queued。
⚠️ 仍持 task_lock = worker 还活着（只是慢），绝不能动它——墙钟超时不是死亡证据，
task_lock 消失才是。误判会把活 worker 的任务重派成双跑。
"""
from __future__ import annotations

import logging
import os
import signal
import time
import traceback
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text

from worker.celery_app import app as celery_app
from worker.db import get_sync_session

logging.basicConfig(
    level=os.environ.get('LOG_LEVEL', 'INFO'),
    format='%(asctime)s [%(levelname)s] %(name)s: %(message)s',
)
logger = logging.getLogger('scheduler')

# ── 容量：每队列的物理槽位 = 副本数 × 并发数（与 docker-compose 的 worker 服务对齐）──
WORKER_REPLICAS = int(os.environ.get('WORKER_REPLICAS', 3))
WORKER_CONCURRENCY = int(os.environ.get('WORKER_CONCURRENCY', 3))
WORKER_SLOW_CONCURRENCY = int(os.environ.get('WORKER_SLOW_CONCURRENCY', 2))
WORKER_FAST_CONCURRENCY = int(os.environ.get('WORKER_FAST_CONCURRENCY', 5))
QUEUE_CAPACITY = {
    'default': WORKER_REPLICAS * WORKER_CONCURRENCY,
    'slow': WORKER_SLOW_CONCURRENCY,
    'fast': WORKER_FAST_CONCURRENCY,
}
TOTAL_CAPACITY = sum(QUEUE_CAPACITY.values())

# ── 公平算法参数 ──
MAX_ACTIVE_PER_USER = int(os.environ.get('SCHEDULER_MAX_PER_USER', 6))
MAX_ACTIVE_PER_SKILL = int(os.environ.get('SCHEDULER_MAX_PER_SKILL', 3))
LOOP_INTERVAL_SEC = float(os.environ.get('SCHEDULER_LOOP_SEC', 1.0))
QUEUED_SCAN_LIMIT = int(os.environ.get('SCHEDULER_QUEUED_SCAN_LIMIT', 300))

# ── 自愈 / 观测 ──
STUCK_PROCESSING_THRESHOLD_SEC = int(os.environ.get('SCHEDULER_STUCK_PROCESSING_SEC', 14400))
REAP_EVERY_N_LOOPS = int(os.environ.get('SCHEDULER_REAP_EVERY', 30))
HEARTBEAT_TTL_SEC = int(os.environ.get('SCHEDULER_HEARTBEAT_TTL_SEC', 15))

PRIORITY_RANK = {'high': 0, 'normal': 1, 'low': 2}

_running = True
_loop_iter = 0


def _signal_shutdown(signum: int, _frame: Any) -> None:
    global _running
    logger.info('scheduler shutting down (signal=%s)', signum)
    _running = False


signal.signal(signal.SIGTERM, _signal_shutdown)
signal.signal(signal.SIGINT, _signal_shutdown)


def main() -> None:
    logger.info('scheduler online · capacity=%d %s · max_per_user=%d · loop=%.1fs',
                TOTAL_CAPACITY, dict(QUEUE_CAPACITY), MAX_ACTIVE_PER_USER, LOOP_INTERVAL_SEC)
    global _loop_iter
    while _running:
        try:
            schedule_once()
            # 心跳必须在 schedule_once 成功之后写。放 try 外的话，每轮都崩也会刷新心跳，
            # 外部 watcher 就会误判「调度还活着」。
            _write_heartbeat()
        except Exception:
            logger.error('schedule_once crashed:\n%s', traceback.format_exc())
        _loop_iter += 1
        if _loop_iter % REAP_EVERY_N_LOOPS == 0:
            try:
                n = reap_stuck_processing()
                if n:
                    logger.warning('reap_stuck_processing reset %d stuck tasks', n)
            except Exception:
                logger.error('reap_stuck_processing crashed:\n%s', traceback.format_exc())
        time.sleep(LOOP_INTERVAL_SEC)
    logger.info('scheduler exited')


# ─────────────────────────────── 自愈 ───────────────────────────────

def _is_stuck_processing(started_at, now: datetime, threshold_sec: int) -> bool:
    """processing 任务是否卡死：started_at 早于 now-threshold。纯函数，便于测试。"""
    if started_at is None:
        return False
    if getattr(started_at, 'tzinfo', None) is None:
        started_at = started_at.replace(tzinfo=timezone.utc)
    return (now - started_at).total_seconds() > threshold_sec


def _task_lock_held(task_id: str) -> bool:
    """worker 执行级分布式锁（`stage_runner.TaskLock`，带心跳续租）是否仍被持有。

    持有 = worker 活着（只是慢）。查不到 / 异常 → **保守返回 True**：宁可不自愈，
    也绝不误剥离活 worker 的任务（fail-safe）。
    """
    try:
        from worker.redis_client import get_redis
        r = get_redis()
        if r is None:
            return True
        return bool(r.exists(f'skillhub:task_lock:{task_id}'))
    except Exception:
        return True


def reap_stuck_processing() -> int:
    """把「卡死」的 processing 任务重置回 queued，返回重置数（幂等）。

    覆盖：commit-before-publish 之后 apply_async 失败、worker 被 OOM-kill 没走终态路径、
    以及其它让任务永久卡 processing 的边角情况。stage-aware 的 skill 重派后会从断点续跑。
    """
    reset = 0
    with get_sync_session() as session:
        try:
            rows = session.execute(text("""
                SELECT id, started_at FROM tasks
                WHERE status = 'processing' AND deleted_at IS NULL
                  AND started_at IS NOT NULL
                  AND started_at < NOW() - make_interval(secs => :thr)
            """), {'thr': STUCK_PROCESSING_THRESHOLD_SEC}).fetchall()
        except Exception:
            logger.exception('reap_stuck_processing query failed')
            return 0
        for tid, started_at in rows:
            tid = str(tid)
            if _task_lock_held(tid):
                logger.info('reap_stuck_processing: task %s 仍持 task_lock（worker 活着）→ 跳过', tid)
                continue
            try:
                session.execute(text(
                    "UPDATE tasks SET status='queued', started_at=NULL "
                    "WHERE id=:id AND status='processing' AND deleted_at IS NULL"
                ), {'id': tid})
                reset += 1
                logger.warning('reap_stuck_processing reset stuck task %s (started_at=%s) → queued',
                               tid, started_at)
            except Exception:
                logger.exception('reap_stuck_processing reset failed for %s', tid)
        if reset:
            session.commit()
    return reset


def _write_heartbeat() -> None:
    """活性心跳（TTL 15s）。调度僵死时 key 过期 → 外部 watcher 据此告警。失败不影响调度。"""
    try:
        from worker.redis_client import get_redis
        r = get_redis()
        if r is not None:
            r.set('scheduler:heartbeat', int(time.time()), ex=HEARTBEAT_TTL_SEC)
    except Exception:
        pass


# ─────────────────────────────── 容量 ───────────────────────────────

def queue_capacity(queue: str) -> int:
    return QUEUE_CAPACITY.get(queue, QUEUE_CAPACITY['default'])


def queue_has_slot(queue: str, per_queue_active: dict, sched_queue: dict) -> bool:
    """目标队列是否还有空闲 worker 槽（已在跑 + 本轮已派 < 容量）。"""
    used = per_queue_active.get(queue, 0) + sched_queue.get(queue, 0)
    return used < queue_capacity(queue)


def compute_total_remaining(per_queue_active: dict) -> int:
    """全部队列剩余槽位合计（本轮派发数量的上界）。"""
    return sum(max(0, queue_capacity(q) - per_queue_active.get(q, 0)) for q in QUEUE_CAPACITY)


# ─────────────────────────────── 调度 ───────────────────────────────

def schedule_once() -> None:
    """调度循环的一轮：统计在跑 → 抢锁取 queued → 公平挑选 → commit-before-publish 派发。"""
    from worker.tasks.dispatch import queue_for_skill

    with get_sync_session() as session:
        # Step 1 — 在跑任务的分布（按用户 / skill / 队列）
        active_rows = session.execute(text("""
            SELECT user_id, skill, COUNT(*) AS n
            FROM tasks
            WHERE status = 'processing' AND deleted_at IS NULL
            GROUP BY user_id, skill
        """)).fetchall()
        per_user_active: dict[int, int] = defaultdict(int)
        per_skill_active: dict[str, int] = defaultdict(int)
        per_queue_active: dict[str, int] = defaultdict(int)
        for uid, skill_name, n in active_rows:
            per_user_active[uid] += int(n)
            per_skill_active[str(skill_name)] += int(n)
            per_queue_active[queue_for_skill(str(skill_name))] += int(n)

        total_remaining = compute_total_remaining(per_queue_active)
        if total_remaining <= 0:
            return

        # Step 2 — 抢锁取 queued（优先级 → 先到先得）
        queued_rows = session.execute(text(f"""
            SELECT id, user_id, skill, priority, input_params, input_files
            FROM tasks
            WHERE status = 'queued' AND deleted_at IS NULL
            ORDER BY
                CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 WHEN 'low' THEN 2 ELSE 1 END,
                created_at
            FOR UPDATE SKIP LOCKED
            LIMIT {QUEUED_SCAN_LIMIT}
        """)).fetchall()
        if not queued_rows:
            return

        # Step 3 — 同优先级内按用户 round-robin + 三层 cap
        by_priority: dict[int, dict[int, list[Any]]] = defaultdict(lambda: defaultdict(list))
        for row in queued_rows:
            prio_rank = PRIORITY_RANK.get(str(row[3] or 'normal').lower(), 1)
            by_priority[prio_rank][row[1]].append(row)

        scheduled: list[Any] = []
        sched_user: dict[int, int] = defaultdict(int)
        sched_skill: dict[str, int] = defaultdict(int)
        sched_queue: dict[str, int] = defaultdict(int)
        for prio_rank in sorted(by_priority.keys()):
            if len(scheduled) >= total_remaining:
                break
            user_queues = by_priority[prio_rank]
            users = list(user_queues.keys())
            iters = 0
            max_iters = sum(len(q) for q in user_queues.values()) * 2 + 10
            while users and len(scheduled) < total_remaining and iters < max_iters:
                iters += 1
                user = users[iters % len(users)]
                if not user_queues[user]:
                    users.remove(user)
                    continue
                if per_user_active.get(user, 0) + sched_user[user] >= MAX_ACTIVE_PER_USER:
                    users.remove(user)   # 该用户本轮到顶，整体跳过
                    continue
                row = user_queues[user][0]
                skill_name = str(row[2])
                tgt_queue = queue_for_skill(skill_name)
                # 目标队列没空槽 → 本轮跳过这条（仍留 queued，下轮重排），不堆 broker
                if not queue_has_slot(tgt_queue, per_queue_active, sched_queue):
                    user_queues[user].pop(0)
                    continue
                if per_skill_active.get(skill_name, 0) + sched_skill[skill_name] >= MAX_ACTIVE_PER_SKILL:
                    user_queues[user].pop(0)
                    continue
                scheduled.append(user_queues[user].pop(0))
                sched_user[user] += 1
                sched_skill[skill_name] += 1
                sched_queue[tgt_queue] += 1

        if not scheduled:
            return

        # Step 4 — commit-before-publish 派发
        for row in scheduled:
            task_id, user_id, skill, _priority, params, files = row
            params_dict = dict(params) if isinstance(params, dict) else {}
            files_dict = files if isinstance(files, dict) else {}
            queue = queue_for_skill(skill)

            updated = session.execute(text(
                "UPDATE tasks SET status='processing', started_at=NOW() "
                "WHERE id=:id AND status='queued' AND deleted_at IS NULL"
            ), {'id': task_id}).rowcount
            if not updated:
                continue     # 被别的实例抢走 / 用户已取消
            session.commit()

            try:
                celery_app.send_task(
                    'worker.tasks.execute_skill',
                    args=[task_id, skill, params_dict, files_dict],
                    queue=queue,
                )
                logger.info('dispatched task=%s skill=%s user=%s queue=%s', task_id, skill, user_id, queue)
            except Exception:
                # 发消息失败 → 回滚成 queued，下轮重派（否则任务会永久卡 processing）
                logger.error('apply_async failed for %s, rolling back to queued:\n%s',
                             task_id, traceback.format_exc())
                session.execute(text(
                    "UPDATE tasks SET status='queued', started_at=NULL "
                    "WHERE id=:id AND status='processing'"
                ), {'id': task_id})
                session.commit()


if __name__ == '__main__':
    main()
