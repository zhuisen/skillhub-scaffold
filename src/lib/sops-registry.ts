export interface SopDef {
  name: string
  displayName: string
  emoji: string
  description: string
  skill: string
  steps: number
  stepLabels: string[]
  gateSteps?: number[]
  deps: string[]
  stability: 'stable' | 'wip' | 'flaky'
  navHidden?: boolean
}

export const SOPS: SopDef[] = [
  {
    name: 'sample_pipeline',
    displayName: '三步示例 SOP',
    emoji: '🧭',
    description: '演示多步骤向导与人工确认门：收集输入 → 人工筛选确认 → 输出汇总报告。',
    skill: 'sample_pipeline',
    steps: 3,
    stepLabels: ['准备与拉取', '人工确认筛选', '生成汇总产物'],
    gateSteps: [2],
    deps: ['example_export', 'report_digest'],
    stability: 'stable',
  },
]

export function getSop(name: string): SopDef | undefined {
  return SOPS.find((s) => s.name === name)
}

const SOP_BY_SKILL = new Map<string, SopDef>(SOPS.map((s) => [s.skill, s]))

export function getSopBySkill(skill: string): SopDef | undefined {
  return SOP_BY_SKILL.get(skill)
}

const WIZARD_VIEW_SOPS = new Set<string>([])

export function sopHasWizardTaskView(name: string): boolean {
  return WIZARD_VIEW_SOPS.has(name)
}

export function taskViewHref(task: { id: string; skill: string; inputParams?: unknown }): string {
  const sop = getSopBySkill(task.skill)
  if (sop && WIZARD_VIEW_SOPS.has(sop.name)) return `/sop/${sop.name}?task=${task.id}`
  return `/tasks/${task.id}`
}
