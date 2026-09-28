import os
from pathlib import Path
from celery import Celery
from celery.schedules import crontab

# Load .env so workers get the correct paths even if started without source
_env_path = Path(__file__).resolve().parent.parent / '.env'
if _env_path.exists():
    with open(_env_path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, _, val = line.partition('=')
            key, val = key.strip(), val.strip()
            if key and key not in os.environ:
                os.environ[key] = val

REDIS_URL = os.environ.get('REDIS_URL', 'redis://localhost:6379/0')
DEFAULT_QUEUE = 'default'
VISIBILITY_TIMEOUT_SEC = int(os.environ.get('CELERY_VISIBILITY_TIMEOUT_SEC', '86400'))

app = Celery('skillhub', broker=REDIS_URL, backend=REDIS_URL)
app.conf.update(
    task_serializer='json',
    accept_content=['json'],
    result_serializer='json',
    timezone='UTC',
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    # 2026-06-19 企业级审计 — worker 死亡(OOM/部署 SIGKILL/崩溃)时立即把 acks_late 任务
    # 重投给另一 worker，而非干等 visibility_timeout(24h)。配合 execute_skill 的重投上限断路器
    # (MAX_TASK_REDELIVERIES，默认 3) 防 OOM 毒丸雪崩(gemini 评审)：反复把 worker 跑死的任务
    # 达上限后标 failed 不再跑。stage-aware 的 skill 重投后会从断点续跑。
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    # Long official-export/SOP tasks can exceed Redis' 1h default. With
    # acks_late, that default re-delivers a still-running task to a second
    # worker. Keep this above the maximum expected task runtime.
    broker_transport_options={'visibility_timeout': VISIBILITY_TIMEOUT_SEC},
    result_backend_transport_options={'visibility_timeout': VISIBILITY_TIMEOUT_SEC},
    visibility_timeout=VISIBILITY_TIMEOUT_SEC,
    worker_concurrency=int(os.environ.get('WORKER_CONCURRENCY', 3)),
    # v2.6.54 — explicit default queue. Worker containers each start with
    # `-Q slow`, `-Q fast`, or `-Q default` to bind to their own queue.
    # Without setting task_default_queue, any apply_async() without queue=
    # would fall on Celery's built-in 'celery' queue which no worker listens
    # to → silent task drop. This makes 'default' the only fallback.
    task_default_queue=DEFAULT_QUEUE,
    beat_schedule={
        # 每日孤儿产物巡检。默认只检测不删：DB 里已无对应任务的 `data/output/<task_id>/`
        # 写进 audit_logs；要真删设 ORPHAN_OUTPUT_CLEANUP_DELETE=1。
        'orphan-output-scan-daily': {
            'task': 'worker.tasks.maintenance.scan_orphan_outputs',
            'schedule': crontab(hour=2, minute=0),
            'options': {'expires': 3600, 'queue': DEFAULT_QUEUE},
        },
        # 健康巡检 watcher：scheduler 心跳丢失 + 队列积压 → 告警。
        # 特意路由到 fast 队列：default 被重 skill 占满时，watcher 恰恰最该跑却跑不了。
        'monitor-check-every-2min': {
            'task': 'worker.tasks.monitor.check',
            'schedule': 120.0,
            'options': {'expires': 100, 'queue': 'fast'},
        },
    },
)

# Import task modules to register them with Celery
import worker.tasks.dispatch  # noqa: F401, E402
import worker.tasks.maintenance  # noqa: F401, E402
import worker.tasks.monitor  # noqa: F401, E402
