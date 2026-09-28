# worker 侧工程规范

> 编辑 `worker/**` 时自动注入。这些是原项目**踩坑换来的**约束，不是风格偏好 ——
> 每条都写了「为什么」，删之前先确认那个坑在你的项目里不存在。

## 新增 skill 的接线点（漏一条 = 看似上线实则半死）

| # | 位置 | 改什么 |
|---|---|---|
| 1 | `worker/tasks/<skill>.py` | 实现（照 `example_export.py` 抄） |
| 2 | `worker/tasks/dispatch.py` | import + `TASK_MAP` 一行（+ `SKILL_QUEUE` 若非 default 队列）|
| 3 | `worker/tests/test_dispatch_guard.py` | stub 的 `module_names` 加一行 —— 漏了会让真模块被 import → stage_runner 去找 stub celery_app 的 `REDIS_URL` → ImportError，该文件的测试全红 |
| 4 | `src/lib/skills-registry.ts` | 卡片 + 表单字段定义 |
| 5 | `src/lib/ui-constants.ts` | `SKILL_UI_META` + `SKILL_EMOJI` |
| 6 | `src/components/task/progress-steps.tsx` | `SKILL_STEPS`（**步数必须等于 worker 的 `TOTAL_STEPS`**）|
| 7 | `src/app/(app)/skill/[name]/page.tsx` | 走 split 布局的话：`SPLIT_LAYOUT_SKILLS` + `splitTextareaName`（+ 可选 `FILES_RIGHT_ONLY_SKILLS`）|
| 8 | `Dockerfile.worker` | 仅当 worker 进程内 import 自己的 `code/` 时加 COPY（见下）|
| 9 | `skill_visibility` 表 | 仅超管可见的 skill：上线后**手动 INSERT 生产行**（migrator 只推 schema 不带 data）|
| 10 | `worker/tests/test_skill_step_coverage.py` | 无多步进度的瞬时 skill 登记进 `NO_PROGRESS_SKILLS` |
| 11 | `skills/<name>/` | 从 `_template/` 复制文档，写 SKILL.md |
| 12 | `skills/README.md` | 速查表补一行（与 SKILL.md frontmatter `purpose` 同源）|

有外部凭证的项目还要加一条：**凭证服务登记**（哪个 skill 用哪个平台的凭证）。
这条在原项目里是**最常漏的** —— 漏了则创建任务时不注入凭证，worker 报「找不到可用凭证」，
可池子里明明有。

## Stage-aware 任务模式

多阶段 + 需要断点续跑的 skill **必须**用 `worker/stage_runner.StageRunner`，
不要自己写 `tempfile.mkdtemp` + `finally rmtree` 那套。参考实现：`worker/tasks/example_export.py`。

### 关键 primitives

| 类 / 函数 | 作用 |
|---|---|
| `StageSpec(name, depends_on=[...])` | 静态阶段描述，skill 启动时声明 |
| `StageRunner(task_id, skill, skill_version, stages, output_root)` | 一任务一实例，管 manifest + 锁 + 阶段状态 |
| `task_lock(task_id)` | Redis 分布式锁，防重复派发导致双跑 |
| `Manifest` | `_workspace/manifest.json` 的内存表示，原子写盘 |
| `force_full_rerun(task_id, output_root)` | API `?full=1` 用：归档旧 workspace 后全新跑 |

### 必须遵守的规则

1. **每个元素要有终态**：批处理 skill 的 per-元素状态必须有 5 种
   （`success / permanent_failed / transient_failed / cancelled / quota_exhausted`），
   **只有前两个算终态**。否则永久失败的元素会让阶段永远「未完成」，无限重试。

2. **原子写**：写 xlsx / json 必须 tmp + rename。落地后校验（`is_zipfile()` / `json.load()`），
   半写文件视为 `transient_failed`。**看起来正常、其实半写**的产物流到下游是最难查的一类 bug。

3. **参数指纹只算用户参数**，**禁止**掺 `skill_version` / 代码 hash。
   历史教训：某次把版本号算进指纹，一次部署（0.8.6 → 0.8.7）让所有进行中的任务
   在提交下一步时误判「参数变了」→ `invalidate_from` 清空已完成阶段并重跑，
   烧掉大量已完成的工作。**代码改动想强制重跑 → 走显式 `?full=1` 或 `resume_from`，
   绝不能靠 deploy 隐式触发**。（失败 / partial 的阶段本来就不是 done，重试自然拿新代码跑，
   不需要指纹耦合版本。）

   **3b. 新增指纹键必须「未设置就不输出」**。指纹按「键是否存在」收录，present-but-None
   也会进 payload —— 无条件输出新键 = 上线瞬间所有存量任务的下游阶段指纹漂移，
   任何一次不带 `resume_from` 的派发都会误 invalidate 已完成阶段、重烧成本。

   **3c. 想传给 worker 的键必须落 DB `input_params`**。scheduler 派发时是从 DB 重建参数的，
   只随请求体传的键会被丢掉。一次性动作 flag 的正确做法 = 路由落库（每次 resume 先删旧值）
   + worker 跑完自清（防不走该路由的重派发误触发）。

4. **cleanup 时机**：必须在重建产物**之后**才 `cleanup_workspace()`，否则产物阶段读不到工作区数据。

5. **失败任务保留 workspace**，让用户重试时能续跑；由 `scripts/cleanup-workspaces.sh` 定期清理。

## `Dockerfile.worker` 是 COPY 白名单（不变量）

`Dockerfile.worker` **不**整体 COPY `skills/`，只逐条 COPY 那些被 worker **进程内 import** 的
skill 目录（`worker/tasks/<x>.py` 里 `_import_skill_module('x')` 或 `APP_ROOT / 'skills' / 'x' / 'code'`）。

**不变量**：新增任何「worker 进程内 import 自己 `code/`」的 skill，**必须**加一行
`COPY skills/<name>/ /app/skills/<name>/`。否则代码明明提交了、路径解析也对，
镜像里就是没这个文件 → 运行时 `code missing`。这个坑在原项目里踩过两次。

`worker/tests/test_dockerfile_skill_coverage.py` 守这条：扫 `worker/tasks/*.py` 的
in-process skill 引用 ⊆ Dockerfile COPY 集合，漏了在测试就红。

## 运行日志 + 进度（用户可见性硬约束）

每个异步 skill 都要让用户在**运行日志**看到「发生了什么」、在**进度条**看到「走到第几步」。
两条都是硬约束，新增 / 改 skill 必须同时满足，否则视为未完成。

### 1. 必须写 `_run.log`

worker **必须** `from worker.task_logger import log_info, log_warn, log_error`，
以下每类节点至少打一条：

| 节点 | 级别 | 内容 |
|---|---|---|
| 任务启动 | `log_info` | 参数摘要（数量 / 窗口 / 模式等）|
| 外部调用前后 | `log_info` | 命令 / 产物摘要 + 退出码 |
| 每批 / 每元素的成功-失败计数 | `log_info` | 批处理 skill 必须有 |
| 凭证失效 / 配额耗尽 / 降级 | `log_warn` | **不得静默吞掉** |
| 产物落盘 | `log_info` | 文件名 + 行数（在标 `completed` 之前打）|
| 任意 except 分支 | `log_error` | `str(exc)[:500]` |

- **红线**：`grep -c "log_info\|log_warn\|log_error" worker/tasks/<skill>.py` 必须 > 0。
  为 0 → 日志查看器直接 404，用户对中间过程完全不可见。
- **严禁**把中间信息只走 `print` / stderr —— 子进程 stderr 默认不进 `_run.log`，用户看不到。
  子进程要可见就把它的 stdout 摘要逐行 `log_info`。

### 2. 进度必须有命名步骤

- 多步 skill **必须**用 `ProgressReporter(task_id, total, STEP_LABELS)`，
  **禁止**全程 `total=1, step=1` 且不传 `step_label`。
- `STEP_LABELS` 贴合实际流程、简洁，一般 3–6 步。
- **完成时的 `step_label` 必须指向最后一步 `STEP_LABELS[-1]`**，不能停在中间索引。

### 3. worker `STEP_LABELS` 与前端 `SKILL_STEPS` 必须一致

前端 `src/components/task/progress-steps.tsx` 的 `SKILL_STEPS` 是**第二份真值源**。
缺条目时进度条退化成单步「处理中」，等于把整条流程藏起来 = 等同没有进度条。

- **硬不变量**：前端步数必须与 worker `total` **完全相等**（不等的话 step=N 时高亮会落到不存在的位置）。
- 步数随参数变化的 skill → 用前端 `dynamicStepNames(task)` 读 `inputParams` 推导，
  逐字镜像 worker 的动态构造，**不能用静态列表**。
- 瞬时 / 纯前端 skill（worker 立即标完成）无多步进度 → 登记进
  `worker/tests/test_skill_step_coverage.py` 的 `NO_PROGRESS_SKILLS`。

`test_skill_step_coverage.py` 守这条：每个可派发 skill 必须 ∈
`SKILL_STEPS ∪ DYNAMIC_STEP_SKILLS ∪ NO_PROGRESS_SKILLS`。

### 4. `tick()` 报任务处理量，步内进度用 `subtask()`

`ProgressReporter` 里**只有 `tick()` 会写顶层 `itemTotal`**，而前端的「体量」列、进度 rail、
ETA 都把顶层 `itemTotal` 当作「这个任务要处理多少个」。所以：

- **`tick(done, total, label)`** 只在「整个任务就是一个元素循环」时用，
  且 `total` **必须等于任务处理量**（例：遍历 100 个条目 → `tick(total=100, label='条目')`）。
- **多阶段 / 编排类 skill**（下载 → 清洗 → 合并 → 落盘）：每个阶段的进度用
  **`subtask(sub_id, label=, done=, total=)`**，**绝不 `tick()`**。
  这样顶层 `itemTotal` 保持缺席，体量列 / ETA 自动回退到输入列表的处理量，全部正确。
- **红线**：别用 `tick(done=<第几个文件>, total=<文件数>, label='落盘')` 报步内进度 ——
  它会把顶层 `itemTotal` 污染成文件数。原项目实锤：一个 285 元素的任务，
  因为落盘步写了 `tick(total=5)`，体量列显示成了「5」。

## 循环导入

在 worker 容器里交互式调用某个 skill 的函数时，**必须先 `import worker.celery_app`**，
再 `from worker.tasks.<skill> import ...`；直接 import 会因循环导入报
`AttributeError: no attribute 'run'`。pytest 里 import `worker.tasks.*` 的测试同理。

## 单测纪律

- 凡走到 redis 的路径**必须 stub `worker.redis_client`** —— 否则会打到本机真 Redis 做真实 INCR，
  测试按计数周期性挂（跑三次过一次挂）。单测绝不碰真实外部服务。
- 纯计算逻辑要放在**不带 import 副作用**的模块里（`worker/utils/`），由编排层去 import 它。
  判断标准：如果为了测一个函数需要 `sys.modules` 打桩，说明这个函数放错文件了 ——
  该移文件，而不是把桩越写越大。
- **异常类型是契约的一部分**：库 / 服务层不要抛 `SystemExit`（它会穿过 `except Exception`
  直接杀掉 celery 子进程，触发重投，最后以一个完全无关的错误信息出现在用户面前）。
  只有 CLI 的 `main()` 可以把领域错误转成退出码。
