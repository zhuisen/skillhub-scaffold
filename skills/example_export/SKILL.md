---
target_user: 框架使用者（开发者本人）
business_context: 这是框架自带的示例，不服务任何真实业务
purpose: 演示「表单 → 排队 → 多阶段处理 → 进度/日志 → xlsx 产物」整条链路，作为新增 skill 的活模板
what_it_is_NOT:
  - 不是真实业务功能，别拿它当参考口径
  - 不连任何外部服务，看不出凭证 / 配额相关的接线
upstream_systems: 无（用户在表单里粘文本）
downstream_systems: 无（用户直接下载 xlsx）
stability: stable
freshness: 2026-08-08
---

# Skill identity: `example_export`

> 框架示例。**照着它抄一个新 skill**，比读文档快。
> 实现：`worker/tasks/example_export.py`（每段都有注释解释为什么这么写）。

## 它做什么

用户粘几行文本 → worker 分三阶段处理（解析输入 / 逐条处理 / 生成表格）→ 产出一个 xlsx。

零外部依赖：新克隆的仓库跑起来就能提交一单，用来验证「前端 / 队列 / worker / 产物下载」这条链是通的。

## 它演示了哪些框架能力

| 能力 | 在代码里的位置 |
|---|---|
| 任务锁（防同一任务并发双跑） | `with task_lock(task_id)` + 单独的 `except TaskLockBusy` 分支 |
| 多阶段 + 断点续跑 | `StageRunner` / `StageSpec` / `is_done` / `mark_done` |
| 参数指纹（改了参数才失效对应阶段） | `_normalise_params` + `detect_param_change` |
| 进度（步进 + 元素级） | `ProgressReporter.step()` / `.tick()` |
| 运行日志（用户可见） | `log_info` / `log_warn` / `log_error` |
| 原子落盘 + 等线字体 | `_write_xlsx`（tmp → `replace`，`enforce_dengxian`） |
| 产物命名带任务 id | `f'{batch}-{task_id}.xlsx'` |
| 取消 / 删除即时生效 | 循环里的 `check_task_alive(task_id)` |

## 参数

| 键 | 类型 | 说明 |
|---|---|---|
| `items` | textarea | 每行一条，必填。去空行 + 去重保序 |
| `batch_name` | text | 选填，决定产物文件名前缀 |
| `mode` | radio `fast` / `detailed` | 只影响示例处理耗时 |

## 怎么验证它是通的

1. 起本地栈（见仓库 README「快速开始」）
2. 打开 `/skill/example_export`，`items` 粘三行，提交
3. 任务详情页应能看到：3 步进度条走完 → 「运行日志」有逐条打点 → 「产物」里有 xlsx 可下载
4. 想验断点续跑：任务跑起来后 kill worker，再重启 —— 日志里会出现「复用上次已处理的 N 条」
