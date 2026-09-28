# safe-deploy.sh — 不杀在跑任务的滚动部署

`scripts/safe-deploy.sh` 是 `docker compose ... up -d --build` 的安全替身。它先 build 新镜像、查在跑任务，再按情况选择「等待排空」或「逐池滚动」重建，避免重建 worker 容器时 SIGKILL 掉正在跑的长任务。

## 它解决的问题：「重建打断任务」

`docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build` 会：

1. 重建 worker 镜像；
2. **force-recreate 所有 worker 容器**。

而 worker 容器没设 `stop_grace_period`，用 Docker 默认 **10 秒**宽限。Celery 收到 SIGTERM 走 warm shutdown（停止取新任务、让在途任务跑完），但 10 秒后 Docker 直接 SIGKILL —— 一个 950-ASIN 销量任务远跑不完，于是被杀（今天就杀了一个）。

更糟的是恢复链路：`worker/celery_app.py` 配了 `task_acks_late=True` + `visibility_timeout=86400`（24h）。任务只有跑完才 ack，被杀的在途任务 **24 小时内不会自动重投**，用户只看到一个卡在 `processing` 的任务。stage-aware 的 skill（用 `worker/stage_runner.StageRunner`）能在下次重试时从 `_workspace/manifest.json` 断点续跑，但当前这一跑还是白费了；一次性 skill 则要手动重跑。

`safe-deploy.sh` 把「构建」和「重启」解耦，并在重启前看清在跑任务，把这一类误杀挡在部署动作之前。

## 工作流程

```
build 新镜像（不碰运行中容器）
        │
        ▼
查 status='processing' 任务数  ──（DB 直查，不靠 UI）
        │
   ┌────┴─────────────┐
   0 个               >0 个
   │                   │
 full recreate    无 mode → 列出任务 + exit 2（拒绝盲目重建）
 (migrator +      --wait   → 轮询到 0 再 full recreate（绝不打断任务）
  全量 up -d)     --rolling → migrator + 非 worker 服务正常重建，
                              worker / worker-slow / worker-fast 逐池
                              force-recreate，每池之间 sleep 让其它池接管
```

查在跑任务的核心 SQL（与 `worker/scheduler.py` 同口径，带 `deleted_at IS NULL`）：

```sql
select count(*) from tasks where status='processing' and deleted_at is null
```

## 三种模式

| 模式 | 命令 | 在途任务处理 | 用途 |
|---|---|---|---|
| full（默认） | `safe-deploy.sh` | 仅当 0 在跑时才执行；否则列出任务 + exit 2 | 没在跑任务时的常规部署 |
| `--wait` | `safe-deploy.sh --wait` | 轮询到 0 再全量重建，**绝不打断任务** | 想干净部署、能等任务跑完 |
| `--rolling` | `safe-deploy.sh --rolling` | worker 三池逐个 force-recreate，正在被重建那一池上的任务可能被打断/redeliver | 必须立刻上线、可容忍少量任务被打断重投 |

> `--rolling` 是**尽力而为**，不是硬保证。重建某一池仍会停掉该池当下在跑的任务。唯一从不打断任务的模式是 `--wait`。
>
> `worker` 服务在 prod overlay 是 `replicas: 3`，Compose 对副本服务只能一起重建（无法单副本滚动），所以「逐池」粒度是 `worker` / `worker-slow` / `worker-fast` 三池，而非单个副本容器。

## 何时用它 vs 直接 `up --build`

| 场景 | 用哪个 |
|---|---|
| VPS / 本地有在跑的长任务 | **`safe-deploy.sh --wait`**（能等）或 **`--rolling`**（要急） |
| 不确定有没有在跑任务 | **`safe-deploy.sh`**（默认会先查，安全：有任务就拦） |
| 确认 0 在跑任务、只想快速上线 | `safe-deploy.sh`（自动走 full）或老的 `up -d --build` 皆可 |
| 纯前端 / 纯文案改动、且确认无任务 | `up -d --build` 直接上也行，但用 `safe-deploy.sh` 不亏 |
| 改了 schema / Dockerfile（需 `--no-cache`） | `safe-deploy.sh --no-cache`（仍先查任务） |

经验法则：**生产 VPS 上任何重建，默认走 `safe-deploy.sh`**。它在没任务时和 `up --build` 等价，在有任务时才介入，没有下行风险。

## 常用命令

```bash
# 生产 VPS：等任务排空再部署（最干净）
./scripts/safe-deploy.sh --prod --wait

# 生产 VPS：急上线 + 顺手 bump 版本，逐池滚动
./scripts/safe-deploy.sh --prod --rolling --bump 2.6.154

# 等最多 2 小时再部署
./scripts/safe-deploy.sh --prod --wait --wait-timeout 7200

# 本地：没任务就直接全量（自动检测，非交互加 --yes）
./scripts/safe-deploy.sh --yes
```

## 选项

| 选项 | 作用 | 默认 |
|---|---|---|
| `--wait` / `--rolling` | 选择有任务时的模式（互斥） | 无（有任务则 exit 2） |
| `--bump X.Y.Z` | build 前 bump `package.json`（与 `deploy-local.sh` 同机制） | 不改 |
| `--no-cache` | `docker build --no-cache`（schema/Dockerfile 大改时） | 关 |
| `--wait-timeout SEC` | `--wait` 最长等待秒数，`0`=无限 | 3600 |
| `--poll SEC` | `--wait` / 排空轮询间隔 | 15 |
| `--roll-sleep SEC` | `--rolling` 各 worker 池之间 sleep | 20 |
| `--prod` | 叠加 `docker-compose.prod.yml`（cwd 为 `/srv/skillhub-framework` 或 `COMPOSE_FILE` 含 prod 时自动开） | 自动检测 |
| `--yes` / `-y` | full recreate 路径不交互确认 | 关 |
| `-h` / `--help` | 打印脚本头部 usage | — |

## 版本号 / 发版清单衔接

`--bump` 会改 `package.json`，部署后脚本对比 nextjs 容器内版本号，不一致直接 exit 1（提示加 `--no-cache`）。**版本号一动，记得同步 dashboard 的 `RELEASE_NOTE` 公告**（用户会抓包对版本，错配会投诉），完整发版清单见项目记忆「skillhub-framework 发版清单」。

## 退出码

| 码 | 含义 |
|---|---|
| 0 | 部署成功（或用户在 full 路径选择中止） |
| 1 | 版本号不匹配（容器 ≠ package.json） |
| 2 | 有在跑任务但没给 `--wait` / `--rolling`（已列出任务，需人工决策） |
| 3 | 读不到 postgres 在跑任务数（栈没起来？） |
| 4 | `--wait` 超时仍有任务在跑 |

## 相关文件

- `scripts/safe-deploy.sh` —— 本脚本
- `scripts/deploy-local.sh` —— 老的无脑全量重建（无任务感知，会杀任务）
- `worker/celery_app.py` —— `task_acks_late` / `visibility_timeout`（解释为何被杀任务 24h 不重投）
- `worker/stage_runner.py` —— stage-aware skill 的断点续跑（被打断后靠它 resume）
- `docs/DEPLOY_VPS.md` —— VPS 部署 runbook（`skup` 别名即老的 `up -d --build`）
