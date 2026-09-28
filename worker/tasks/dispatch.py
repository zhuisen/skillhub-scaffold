"""Celery 派发入口 —— 所有 skill 都经由 `execute_skill` 这一个 task 进来。

## 新增 skill 要动的两处

1. 上面 import 一行 + `TASK_MAP` 加一行（key = skill 名，与前端 `skills-registry.ts` 一致）
2. 若该 skill 不该跑在 default 队列，`SKILL_QUEUE` 加一行

完整接线清单见 `.claude/rules/worker-pipeline.md`「新增 skill 的接线点」。

## 这一层负责的三件事（skill 实现里不要重复造）

- **终态守卫**：broker 重投的陈旧消息不得把已完成 / 等待人工输入的任务重新打开
- **重投断路器**：反复把 worker 跑死（OOM）的任务达上限即标 failed，避免级联拖垮整个池
- **任务锁忙时延迟重试**：绝不静默 ack —— 那会把消息永久丢弃，持有者若已死，任务就永远卡住
"""
from worker.celery_app import app
from worker.tasks import example_export

TASK_MAP = {
    'example_export': example_export.run,
}

# 按任务画像拆队列，避免长任务饿死短任务。每个队列跑在自己的 worker 容器里：
#   slow    — 多阶段 / 计算重的编排类        并发 1-2
#   fast    — 轻量外部 API 批量              并发 5
#   default — 其余（xlsx 加工、常规抓取）    并发 3
# 未登记的 skill 走 default（安全，只是少了隔离收益）。
SKILL_QUEUE: dict[str, str] = {
    # 'my_heavy_skill': 'slow',
    # 'my_light_skill': 'fast',
}


def queue_for_skill(skill: str) -> str:
    """skill → celery 队列名。未知 skill 落 default，不会因漏登记而卡住。"""
    return SKILL_QUEUE.get(skill, 'default')


def _redelivery_exceeded(count: int, limit: int) -> bool:
    """投递次数是否已超上限（断路器纯谓词，便于单测）。count == limit 不算超。"""
    return count > limit


def _redelivery_budget_exceeded(task_id: str) -> bool:
    """INCR 本任务投递计数并判断是否超 `MAX_TASK_REDELIVERIES`。

    `task_reject_on_worker_lost=True` 之下，一个能把 worker 跑死（OOM）的任务会被 broker
    无限重投 → 级联拖垮所有 worker。每次投递 +1，超上限则由调用方标 failed 停跑。
    scheduler 主动派发前会 DEL 这个 key —— 以此区分「worker-lost 重投」与「用户主动重试」。
    Redis 不可用时返回 False（fail-open：绝不因计数故障阻塞正常执行）。
    """
    import os
    try:
        from worker.redis_client import get_redis
        r = get_redis()
        if r is None:
            return False
        limit = int(os.environ.get('MAX_TASK_REDELIVERIES', 3))
        key = f'task:redeliveries:{task_id}'
        n = int(r.incr(key))
        r.expire(key, 86400)
        if _redelivery_exceeded(n, limit):
            r.delete(key)
            return True
        return False
    except Exception:
        return False


@app.task(bind=True, name='worker.tasks.execute_skill')
def execute_skill(self, task_id: str, skill_name: str, params: dict, files: dict):
    # 惰性 import：模块顶层 import 会造成 celery_app → dispatch → stage_runner → celery_app
    # 的循环 import，凡是先 import stage_runner 的入口都会直接炸。
    from worker.stage_runner import TaskLockBusy

    # 终态守卫：陈旧的 broker 消息不得重新打开已结束 / 等待人工输入的任务。
    # 主动 resume/retry 会先把 status 写回 queued，再由 scheduler 发新消息。
    from worker.tasks.base import terminal_task_status
    terminal_status = terminal_task_status(task_id)
    if terminal_status:
        import logging
        logging.getLogger(__name__).info(
            'execute_skill: skipping terminal task %s (skill=%s, status=%s)',
            task_id, skill_name, terminal_status,
        )
        return

    if _redelivery_budget_exceeded(task_id):
        import logging
        from worker.tasks.base import update_task_status
        logging.getLogger(__name__).error(
            'execute_skill: task %s exceeded redelivery budget (likely OOM poison) → fail', task_id)
        update_task_status(
            task_id, 'failed',
            error='任务反复使 worker 退出（疑似批量过大 / 内存耗尽）→ 已达重投上限，停止重试。'
                  '请减小输入批量后重新提交。')
        return

    fn = TASK_MAP.get(skill_name)
    if not fn:
        raise ValueError(f'Unknown skill: {skill_name}')

    try:
        fn(task_id, params, files)
    except TaskLockBusy as exc:
        # 任务锁被占：另一投递正在跑（并发双投），或持有者刚崩溃、锁 TTL 还没过期。
        # **绝不静默 ack** —— 那会把这条消息永久丢弃；持有者若已死，任务从此卡 processing
        # 无人再投。延迟重试才是闭环：持有者活着 → 下轮被终态守卫拦下或再次 busy；
        # 已死 → 锁过期后本轮拿到锁，从 checkpoint 续跑。
        import logging
        logging.getLogger(__name__).warning(
            'execute_skill: task %s lock busy → retry in 90s (%s)', task_id, exc)
        # busy-retry 不是 worker-lost 重投，退还刚 INCR 的断路器预算，
        # 否则陪跑 3 轮就会被误标 failed。
        try:
            from worker.redis_client import get_redis
            r = get_redis()
            if r is not None:
                r.decr(f'task:redeliveries:{task_id}')
        except Exception:
            pass
        if self.request.retries >= 39:
            from worker.tasks.base import update_task_status
            update_task_status(
                task_id, 'failed',
                error='任务锁长期被占（>1 小时）—— 上一投递可能异常退出且锁未释放，请稍后重试本任务。')
            return
        raise self.retry(exc=exc, countdown=90, max_retries=40)
