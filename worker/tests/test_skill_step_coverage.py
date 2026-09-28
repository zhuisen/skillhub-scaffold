"""守不变量：worker 可派发 skill ⊆ 前端进度步骤覆盖集。

前端 `src/components/task/progress-steps.tsx` 的 `SKILL_STEPS` 是任务进度的**第二份真值源**。
缺条目时 `ProgressSteps` 退化成单步 `['处理中']`，把整条 3–6 步流程隐藏 —— 体验等同没有进度条。

新增/改 skill 时漏登记前端，本测试即红，不必等线上才发现进度条退化。
（原项目审计时，21 个 skill 里有 7 个正踩这个坑。）

纯文本解析（不 import worker 模块）→ 快、无副作用，不依赖 celery/redis 起得来。
"""
from __future__ import annotations

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DISPATCH = REPO_ROOT / 'worker' / 'tasks' / 'dispatch.py'
PROGRESS_STEPS = REPO_ROOT / 'src' / 'components' / 'task' / 'progress-steps.tsx'

# 步数随参数变化的 skill 由前端 dynamicStepNames(task) 动态推导，不在静态 SKILL_STEPS 里。
DYNAMIC_STEP_SKILLS: set[str] = set()
# 纯前端 / 瞬时 skill：worker 立即标完成、无多步进度，合法地不需要 SKILL_STEPS 条目。
NO_PROGRESS_SKILLS: set[str] = set()


def _task_map_skills() -> set[str]:
    text = DISPATCH.read_text(encoding='utf-8')
    m = re.search(r'TASK_MAP\s*=\s*\{(.*?)\n\}', text, re.DOTALL)
    assert m, 'dispatch.py 里未找到 TASK_MAP'
    return set(re.findall(r"^\s*'([a-z0-9_]+)'\s*:", m.group(1), re.MULTILINE))


def _frontend_skill_steps_keys() -> set[str]:
    text = PROGRESS_STEPS.read_text(encoding='utf-8')
    m = re.search(r'const SKILL_STEPS[^=]*=\s*\{(.*?)\n\}', text, re.DOTALL)
    assert m, 'progress-steps.tsx 里未找到 SKILL_STEPS'
    return set(re.findall(r'^\s*([a-z0-9_]+)\s*:\s*\[', m.group(1), re.MULTILINE))


def test_every_dispatchable_skill_has_progress_steps():
    dispatchable = _task_map_skills()
    assert dispatchable, 'TASK_MAP 解析为空，正则可能失配'
    covered = _frontend_skill_steps_keys() | DYNAMIC_STEP_SKILLS | NO_PROGRESS_SKILLS
    missing = sorted(dispatchable - covered)
    assert not missing, (
        f'这些 skill 已在 worker TASK_MAP 注册，但前端 progress-steps.tsx 无进度步骤覆盖 '
        f'→ 进度条会退化成单步「处理中」，把整条流程隐藏：{missing}。\n'
        f'修法：在 SKILL_STEPS 加一条（措辞与 worker STEP_LABELS 一致、步数相等），'
        f'或确认它是瞬时 skill 后加入本测试的 NO_PROGRESS_SKILLS。'
    )


def test_progress_whitelists_are_actually_dispatchable():
    """防白名单里挂着已删除/改名的 skill，给人虚假安全感。"""
    dispatchable = _task_map_skills()
    stale = sorted((DYNAMIC_STEP_SKILLS | NO_PROGRESS_SKILLS) - dispatchable)
    assert not stale, f'进度白名单里的 skill 已不在 TASK_MAP（改名/删除？）：{stale}'
