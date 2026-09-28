"""example_export —— 框架示例 skill，把「新增一个 skill」要做的事完整演一遍。

零外部依赖：不连任何第三方服务，粘几行文本就能跑通「提交 → 排队 → 三阶段处理 →
进度/日志可见 → 下载 xlsx」整条链路。照着改就能做自己的 skill。

演示的框架能力（每条都是硬约束，正文见 `.claude/rules/worker-pipeline.md`）：

1. **task_lock**：同一任务被并发投递时只有一个能跑；`TaskLockBusy` 上抛给 dispatch 延迟重试，
   **绝不能吞掉**（吞了 = ack 掉消息，持有者若已死，任务永远卡住）
2. **StageRunner 多阶段 + 断点续跑**：失败重试从没做完的阶段接着跑，不从头再来
3. **参数指纹**：只有用户改了参数才失效对应阶段。**只算用户参数**，绝不掺版本号 / 代码 hash
   （否则一次部署就会让所有在途任务误判「参数变了」而重跑，烧掉已完成的工作）
4. **进度**：`ProgressReporter` 步进 + 元素级 `tick`；前端 `SKILL_STEPS` 步数必须与 `TOTAL_STEPS` 相等
5. **运行日志**：关键节点 `log_info/log_warn/log_error` 落 `_run.log`，用户在「运行日志」tab 看得到
6. **原子落盘**：xlsx 先写临时文件再 `replace`，半写文件不会被当成成品
7. **产物命名**：文件名带任务 id 作区分符，多次下载不互相覆盖

## 新增自己的 skill 要同步改的地方

| 位置 | 改什么 |
|---|---|
| `worker/tasks/<skill>.py` | 复制本文件改实现 |
| `worker/tasks/dispatch.py` | import + `TASK_MAP` 加一行（非 default 队列再加 `SKILL_QUEUE`）|
| `worker/tests/test_dispatch_guard.py` | stub 的 `module_names` 加一行 |
| `src/lib/skills-registry.ts` | 卡片 + 表单字段定义 |
| `src/lib/ui-constants.ts` | `SKILL_UI_META` + `SKILL_EMOJI` |
| `src/components/task/progress-steps.tsx` | `SKILL_STEPS`（**步数必须等于** `TOTAL_STEPS`）|
| `skills/<skill>/` | SKILL.md 等文档 |
| `Dockerfile.worker` | 仅当 worker 进程内 import 自己的 `code/` 时才需要加 COPY |
"""
from __future__ import annotations

import json
import time
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from worker.celery_app import app
from worker.progress import ProgressReporter
from worker.stage_runner import Manifest, StageRunner, StageSpec, TaskLockBusy, task_lock
from worker.task_logger import log_error, log_info, log_warn
from worker.tasks.base import check_task_alive, task_output_dir, update_task_status
from worker.utils.filename import sanitize_filename
from worker.utils.xlsx_font import enforce_dengxian

SKILL = 'example_export'
SKILL_VERSION = '1.0.0'

# 步骤标签：**必须与前端 progress-steps.tsx 的 SKILL_STEPS 步数相等**，措辞尽量逐字一致。
STEP_LABELS = ['解析输入', '逐条处理', '生成表格']
TOTAL_STEPS = len(STEP_LABELS)

# 阶段：depends_on 表达依赖，前置阶段失效时后置阶段一并作废。
STAGES = [
    StageSpec(name='input'),
    StageSpec(name='process', depends_on=['input']),
    StageSpec(name='report', depends_on=['process']),
]


def _parse_items(params: dict) -> list[str]:
    """把用户粘的多行文本拆成条目（去空行 + 去重保序）。"""
    raw = params.get('items') or ''
    if isinstance(raw, list):
        lines = [str(x) for x in raw]
    else:
        lines = str(raw).splitlines()
    seen: set[str] = set()
    out: list[str] = []
    for line in lines:
        item = line.strip()
        if item and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def _normalise_params(params: dict) -> dict:
    """指纹用的参数投影。

    ★两条纪律：
    1. **只放用户参数**——绝不放 skill_version / 代码 hash。否则一次部署就会让所有
       在途任务的指纹漂移，误判「参数变了」而清掉已完成阶段重跑。想强制重跑走显式
       `?full=1`。
    2. **新增键必须「未设置就不输出」**——无条件输出新键 = 上线瞬间所有存量任务指纹变化，
       同样会误失效。
    """
    out: dict = {
        'items': _parse_items(params),
        'mode': str(params.get('mode') or 'fast'),
    }
    if params.get('batch_name'):
        out['batch_name'] = str(params['batch_name']).strip()
    return out


def _process_one(item: str, mode: str) -> dict:
    """单条处理（示例用假算法）。真实项目里这里是下载 / 调接口 / 计算。"""
    if mode == 'detailed':
        time.sleep(0.05)          # 模拟耗时
    return {
        'item': item,
        'length': len(item),
        'upper': item.upper(),
        'mode': mode,
    }


def _write_xlsx(rows: list[dict], dest: Path) -> int:
    """把结果写成 xlsx。

    ★原子写：先写 `.tmp` 再 `replace`。中途崩溃只会留下临时文件，
    不会出现「看起来正常、其实半写」的产物被下游当成成品。
    ★字体：项目约定 xlsx 一律等线（`enforce_dengxian` 兜底整簿）。
    """
    headers = ['条目', '长度', '大写', '处理方式']
    keys = ['item', 'length', 'upper', 'mode']

    wb = Workbook()
    ws = wb.active
    ws.title = 'result'
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(name='等线', size=10, bold=True)
    for row in rows:
        ws.append([row.get(k) for k in keys])
    # 列宽：中文按 2 个宽度估，数字列给足下限，避免渲染成 ###
    for idx, header in enumerate(headers, 1):
        width = max(
            sum(2 if ord(ch) > 0x2E80 else 1 for ch in str(header)),
            *(sum(2 if ord(ch) > 0x2E80 else 1 for ch in str(r.get(keys[idx - 1], ''))) for r in rows),
        ) if rows else 10
        ws.column_dimensions[get_column_letter(idx)].width = min(max(width + 2, 10), 60)
    ws.freeze_panes = 'A2'

    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix('.xlsx.tmp')
    wb.save(tmp)
    enforce_dengxian(tmp)
    tmp.replace(dest)
    return len(rows)


@app.task(bind=True, name='worker.tasks.example_export')
def run(self, task_id: str, params: dict, files: dict):
    update_task_status(task_id, 'processing')
    reporter = ProgressReporter(task_id, TOTAL_STEPS, STEP_LABELS, skill=SKILL)
    log_info(task_id, f'任务启动 — {SKILL} v{SKILL_VERSION}')
    try:
        # task_lock：防同一任务被并发投递而双跑。TaskLockBusy 会冒泡给 dispatch 延迟重试。
        with task_lock(task_id):
            out_dir = task_output_dir(task_id)
            sr = StageRunner(
                task_id=task_id, skill=SKILL, skill_version=SKILL_VERSION,
                stages=STAGES, output_root=out_dir.parent,
            )
            # manifest 损坏（半写 / 手工改坏）→ 清空重来，别让后续阶段读到垃圾状态
            if sr.workspace_exists() and not Manifest.load(sr.manifest_path):
                log_warn(task_id, 'manifest 损坏，清空 workspace 重跑')
                sr.wipe_workspace()
            sr.init_manifest_if_absent()

            normalised = _normalise_params(params)
            level = sr.detect_param_change(
                normalised,
                download_keys={'items'},     # 改了它 → 处理阶段作废
                analysis_keys={'mode'},      # 改了它 → 只有报表阶段作废
            )
            if level:
                log_info(task_id, f'参数变化 → 从 {level} 阶段起重跑')
                sr.invalidate_from(level)
            sr.set_input_snapshot(normalised)

            items = normalised['items']
            mode = normalised['mode']
            work = sr.workspace / 'rows.json'

            # ── 阶段 1：解析输入 ──
            reporter.step(1, detail=f'解析到 {len(items)} 条')
            if not sr.is_done('input'):
                if not items:
                    raise ValueError('条目列表为空——请每行填一条')
                log_info(task_id, f'输入解析完成：{len(items)} 条（去重后）')
                sr.mark_done('input', extras={'count': len(items)})

            # ── 阶段 2：逐条处理（可断点续跑）──
            reporter.step(2, detail='处理中')
            if sr.is_done('process') and work.exists():
                rows = json.loads(work.read_text(encoding='utf-8'))
                log_info(task_id, f'复用上次已处理的 {len(rows)} 条（断点续跑）')
            else:
                rows = []
                for i, item in enumerate(items, 1):
                    # 用户取消 / 任务被删 → 立刻停，别白烧资源
                    check_task_alive(task_id)
                    rows.append(_process_one(item, mode))
                    # tick 报的是**任务处理量**（这里 = 条目数）。
                    # ⚠️ 别用 tick 报「第几步 / 第几个文件」——那会污染前端的「体量」列与 ETA，
                    # 步内进度请用 reporter.subtask(...)。
                    reporter.tick(i, len(items), label='条目')
                work.parent.mkdir(parents=True, exist_ok=True)
                work.write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
                log_info(task_id, f'处理完成：{len(rows)} 条')
                sr.mark_done('process', extras={'rows': len(rows)})

            # ── 阶段 3：生成表格 ──
            reporter.step(3, detail='写 xlsx')
            batch = sanitize_filename(str(normalised.get('batch_name') or '')) or '示例导出'
            # 产物名必须带区分符（任务 id），否则用户多次下载会互相覆盖、也无法反查来源
            out_name = f'{batch}-{task_id}.xlsx'
            n = _write_xlsx(rows, out_dir / out_name)
            sr.mark_done('report', extras={'file': out_name})
            log_info(task_id, f'产物落盘 {out_name} · {n} 行')

            reporter.done(output_file=out_name)
            update_task_status(task_id, 'completed', output_file=out_name)
            # 只在成功路径清 workspace：失败要保留，用户重试才能断点续跑
            sr.cleanup_workspace()
    except TaskLockBusy:
        # 锁被占 = 同一任务的另一投递正在跑（或持有者刚崩、锁还没过期）。
        # **绝不能标 failed**（那是别人的活），也绝不能吞掉 —— 原样上抛，
        # 由 dispatch.execute_skill 延迟重试。
        log_info(task_id, '任务锁被占（另一投递在跑）→ 交给调度器稍后重试')
        raise
    except Exception as exc:
        log_error(task_id, f'{SKILL} 失败: {str(exc)[:500]}')
        update_task_status(task_id, 'failed', error=str(exc)[:500])
        raise
