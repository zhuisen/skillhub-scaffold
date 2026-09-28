/* SOP 注册表不变量 + 任务 rail 状态机测试（sops-registry.ts + sop-task-state.ts）。

   仓库没有接 jest/vitest，所以这是一个自带极简 harness 的断言脚本，用 tsx 跑：
     npx tsx src/lib/sop-task-state.test.ts
   （原生 `node --experimental-strip-types` 解析不了下面这些无扩展名的相对 import。）

   覆盖：
   1. 注册表不变量：`stepLabels.length === steps`，且每个 gateStep ∈ [1, steps]。
      —— 注册表为空时自然通过；一旦加了 SOP 就自动开始校验。
   2. `sopRailModel`：未注册的 skill 返回 null；已注册的 SOP 枚举
      (workerStep × status) 组合，断言 currentIndex / 当前步状态 / 步数一致性。
      断言是**数据驱动**的（读注册表），加新 SOP 不用改这个文件。
*/

import assert from 'node:assert/strict'

import { SOPS } from './sops-registry'
import { sopRailModel } from './sop-task-state'
import type { Task, TaskStatus } from '../types'

let passed = 0
let failed = 0
function test(name: string, fn: () => void): void {
  try {
    fn()
    passed += 1
  } catch (err: unknown) {
    failed += 1
    const msg = err instanceof Error ? err.message : String(err)
    process.stderr.write(`  ✕ ${name}\n    ${msg.replace(/\n/g, '\n    ')}\n`)
  }
}

function makeTask(skill: string, status: TaskStatus, workerStep: number): Task {
  return {
    id: 'TEST',
    skill,
    status,
    userId: 1,
    inputParams: {},
    inputFiles: {},
    outputFile: null,
    error: status === 'failed' ? 'boom' : null,
    progress: { step: workerStep, total: 3, detail: '' },
    createdAt: '2026-01-01T00:00:00Z',
    startedAt: null,
    finishedAt: null,
    priority: 'normal',
  }
}

/* ────────────── 1. 注册表不变量 ────────────── */

for (const sop of SOPS) {
  test(`[invariant] ${sop.name}: stepLabels.length === steps`, () => {
    assert.equal(sop.stepLabels.length, sop.steps,
      `${sop.name}: stepLabels ${sop.stepLabels.length} 条 ≠ steps ${sop.steps}`)
  })
  test(`[invariant] ${sop.name}: gateSteps 落在 [1, steps] 内`, () => {
    for (const g of sop.gateSteps ?? []) {
      assert.ok(g >= 1 && g <= sop.steps, `${sop.name}: gateStep ${g} 越界（steps=${sop.steps}）`)
    }
  })
}

/* ────────────── 2. rail 状态机 ────────────── */

test('[rail] 未注册的 skill → null（不是抛异常，也不是空 rail）', () => {
  assert.equal(sopRailModel(makeTask('__not_a_registered_sop__', 'processing', 1)), null)
})

for (const sop of SOPS) {
  const statuses: TaskStatus[] = ['queued', 'processing', 'awaiting_input', 'completed', 'failed']

  test(`[rail] ${sop.name}: 各状态下 rail 结构自洽`, () => {
    for (const status of statuses) {
      for (let ws = 0; ws <= sop.steps + 1; ws += 1) {
        const model = sopRailModel(makeTask(sop.skill, status, ws))
        assert.ok(model, `${sop.name}/${status}/ws=${ws}: rail 不应为 null`)
        assert.equal(model.steps.length, sop.steps, '步数必须等于注册表的 steps')
        assert.equal(model.total, sop.steps)
        assert.ok(model.currentIndex >= 0 && model.currentIndex < sop.steps,
          `currentIndex ${model.currentIndex} 越界`)
        assert.equal(model.gateCount, (sop.gateSteps ?? []).length, 'gateCount 必须等于注册的人工门数')
      }
    }
  })

  test(`[rail] ${sop.name}: completed → 全部 done`, () => {
    const model = sopRailModel(makeTask(sop.skill, 'completed', sop.steps))
    assert.ok(model)
    assert.ok(model.steps.every((s) => s.state === 'done'), '已完成任务的每一步都应是 done')
    assert.equal(model.doneCount, sop.steps)
  })

  test(`[rail] ${sop.name}: awaiting_input → 当前步是 await`, () => {
    const model = sopRailModel(makeTask(sop.skill, 'awaiting_input', 1))
    assert.ok(model)
    assert.equal(model.steps[model.currentIndex].state, 'await')
  })

  test(`[rail] ${sop.name}: failed → 当前步是 failed，其前面的步保持 done`, () => {
    const model = sopRailModel(makeTask(sop.skill, 'failed', sop.steps))
    assert.ok(model)
    assert.equal(model.steps[model.currentIndex].state, 'failed')
    for (let i = 0; i < model.currentIndex; i += 1) {
      assert.equal(model.steps[i].state, 'done', `失败任务的第 ${i + 1} 步应保持 done`)
    }
  })
}

process.stdout.write(`# sop-task-state.test: ${passed} passed, ${failed} failed\n`)
if (failed > 0) process.exit(1)
