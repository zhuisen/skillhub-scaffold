import type { Task } from '@/types'
import { getSopBySkill } from '@/lib/sops-registry'

/* 从任务状态 + worker 进度推导 SOP 任务 rail 的状态（任务详情页的 SopStepRail）。

   ⚠️ worker 的内部进度步与向导的 UI 步**通常不是 1:1**：worker 可能有 6 个内部步，
   向导只展示 5 步（其中 2 步是人工门）。所以映射是「按 worker 步数阈值」的启发式，
   每个 SOP 自己一段。worker 的 `STEP_LABELS` / `TOTAL_STEPS` 改了，这里的阈值要跟着改。

   默认走线性回退（worker 步数按比例映射到 UI 步）。需要精确映射的 SOP 在
   `deriveCurrent` 里加一个分支。 */

export type SopStepState = 'done' | 'current' | 'await' | 'pending' | 'failed'

export interface SopRailStep {
  n: number          // 1-based UI step number
  label: string
  gate: boolean      // human gate (👤 待你操作)
  state: SopStepState
}

export interface SopRailModel {
  steps: SopRailStep[]
  currentIndex: number
  total: number
  doneCount: number
  gateCount: number
}

function workerStep(task: Task): number {
  return task.progress?.step ?? 0
}

/* Returns { current (0-based UI step), awaiting (current step is a human gate
   waiting on the user) }. Only consulted for non-completed tasks. */
function deriveCurrent(sopName: string, task: Task, stepCount: number): { current: number; awaiting: boolean } {
  const ws = workerStep(task)
  const st = task.status

  /* 精确映射的 SOP 在这里加分支。示例（worker 3 步 → UI 3 步，第 2 步是人工门）：

       if (sopName === 'my_sop') {
         if (st === 'awaiting_input') return { current: 1, awaiting: true }
         if (ws >= 3) return { current: 2, awaiting: false }
         if (ws >= 2) return { current: 1, awaiting: false }
         return { current: 0, awaiting: false }
       }
   */

  // 默认：worker 步数按比例线性映射到 UI 步
  const total = task.progress?.total ?? stepCount
  const cur = Math.min(stepCount - 1, Math.max(0, Math.round((ws / Math.max(total, 1)) * stepCount) - 1))
  return { current: cur, awaiting: st === 'awaiting_input' }
}

export function sopRailModel(task: Task): SopRailModel | null {
  const sop = getSopBySkill(task.skill)
  if (!sop || !sop.stepLabels?.length) return null
  const labels = sop.stepLabels
  const gates = new Set(sop.gateSteps ?? [])
  const completed = task.status === 'completed'
  const failed = task.status === 'failed' || task.status === 'cancelled'
  const { current, awaiting } = deriveCurrent(sop.name, task, labels.length)

  const steps: SopRailStep[] = labels.map((label, i) => {
    let state: SopStepState
    if (completed) state = 'done'
    else if (i < current) state = 'done'
    else if (i === current) state = awaiting ? 'await' : failed ? 'failed' : 'current'
    else state = 'pending'
    return { n: i + 1, label, gate: gates.has(i + 1), state }
  })

  return {
    steps,
    currentIndex: completed ? labels.length - 1 : Math.min(current, labels.length - 1),
    total: labels.length,
    doneCount: steps.filter((s) => s.state === 'done').length,
    gateCount: steps.filter((s) => s.gate).length,
  }
}
