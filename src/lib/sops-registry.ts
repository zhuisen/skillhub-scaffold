/* SOPs registry — kept parallel to skills-registry.ts so SOPs feel like
   the twin module to Skills. Each SOP packages multiple skill calls into a
   multi-step wizard (one task per SOP run, state-machine internal). */

export interface SopDef {
  name: string
  displayName: string
  emoji: string
  description: string
  /* The Celery skill name this SOP wizard creates tasks against — used for
     `/api/tasks?skill=...` filtering in the wizard's history tab. */
  skill: string
  /* Number of visible steps in the wizard for UI badge. */
  steps: number
  /* Per-UI-step labels for the SOP task rail (/tasks/[id] SopStepRail).
     Length must equal `steps`. These are the WIZARD's UI steps (not the worker's
     internal progress steps, which may differ — pd worker has 6, UI has 5). */
  stepLabels: string[]
  /* 1-based UI step indices that are human gates (👤 待你操作). */
  gateSteps?: number[]
  /* Dependencies for UI listing card. */
  deps: string[]
  stability: 'stable' | 'wip' | 'flaky'
}

export const SOPS: SopDef[] = [
  /* 新增 SOP 时在这里登记，并在 `src/app/(app)/sop/<name>/page.tsx` 建向导页。
     向导页是硬性四件套：四 tab（运行 SOP / 历史任务(badge) / 配置 / 关于）+ 三段式面包屑
     + 共享横向 stepper（`@/components/sop/sop-stepper`）+ 支持 `?task=` 时登记 WIZARD_VIEW_SOPS。
     正文规范见 `.claude/rules/ui-design.md` §4。

  {
    name: 'example_sop',
    displayName: '示例 SOP',
    emoji: '🧭',
    description: '两步向导：跑示例导出 → 人工确认 → 出最终产物。',
    skill: 'example_export',
    steps: 2,
    stepLabels: ['准备输入', '确认并导出'],
    gateSteps: [2],
    deps: ['example_export'],
    stability: 'wip',
  },
  */
]

export function getSop(name: string): SopDef | undefined {
  return SOPS.find((s) => s.name === name)
}

/* Reverse lookup by the underlying Celery skill name. A task row only carries
   `task.skill`（内部 skill 名）而不是 SOP 名，所以每个
   renderer that shows a task's identity (task list / detail / dashboard /
   download naming) uses this to brand the run as its SopDef (🏭 产品开发)
   而不是把内部 skill 名直接漏给用户。
   SOPs are deliberately absent from skills-registry so they don't show up as
   launchable cards in /skills — this map is how that identity gets back. */
const SOP_BY_SKILL = new Map<string, SopDef>(SOPS.map((s) => [s.skill, s]))

export function getSopBySkill(skill: string): SopDef | undefined {
  return SOP_BY_SKILL.get(skill)
}

/* 2026-07-30 用户定稿：SOP 任务「内容优先」——从任务列表 / 面板 / 命令面板点开 SOP 任务
   直达 SOP 向导的任务视图（步骤 / 门 / 产物），要看运行日志再走向导里的
   「查看详细日志 / 排错」链接跳任务详情页。
   仅收录有「向导内任务视图」(`?task=<id>`) 的 SOP；不支持的默认跳任务详情页。 */
const WIZARD_VIEW_SOPS = new Set<string>([])

export function sopHasWizardTaskView(name: string): boolean {
  return WIZARD_VIEW_SOPS.has(name)
}

export function taskViewHref(task: { id: string; skill: string; inputParams?: unknown }): string {
  const sop = getSopBySkill(task.skill)
  if (sop && WIZARD_VIEW_SOPS.has(sop.name)) return `/sop/${sop.name}?task=${task.id}`
  /* pdp 无关键词路径的「出核心词」子任务：向导 resumeFromTask 原生支持重进挑词门 */
  const ip = task.inputParams as { sop_flow?: unknown } | null | undefined
  /* 前置子任务（由某个 SOP 派生出来的独立 task）要路由回它所属的 SOP 向导。
     判据一般是 inputParams 里带 SOP 标记，例：

       if (task.skill === 'my_subtask_skill' && ip?.sop_flow === 'my_sop') {
         return `/sop/my_sop?task=${task.id}`
       }
   */
  return `/tasks/${task.id}`
}
