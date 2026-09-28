/* Unit tests for stageProgressFraction (v2.11.5 — 阶段加权步进外推).

   仓库无 jest/vitest；沿用自包含断言脚本 + tiny inline harness 约定。
     npx tsx src/lib/task-eta.test.ts

   守住的不变量：
   1. 未登记权重的 skill / null / 步数不匹配 → 逐位回落 step/total（其它 skill 零回归）。
   2. 有权重表 → 当前步取「已完成步权重 + 当前步半程」÷ 总权重（中点语义）。
   3. 重活步（fixture 的 step3）加权 frac < 均匀 → remaining 更大，
      不再进重步就显示「快完成」（本次修复的核心症状）。
*/
import assert from 'node:assert/strict'
import { stageProgressFraction, STAGE_WEIGHTS } from './task-eta'

/* 测试用 fixture：注册一个「重活集中在第 3 / 第 5 步」的 6 步权重表。
   这样加权数学的覆盖不依赖任何具体业务 skill 是否还在注册表里。 */
const FIXTURE = 'fixture_weighted_skill'
STAGE_WEIGHTS[FIXTURE] = [11, 17, 34, 11, 21, 6]

let passed = 0
function test(name: string, fn: () => void): void {
  try {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (err) {
    console.error(`  ✗ ${name}`)
    throw err
  }
}
const approx = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps

// 1) 回落 step/total —— 未登记 / null / 步数不匹配 / 越界
test('unregistered skill → step/total', () => {
  assert.ok(approx(stageProgressFraction('unknown_skill', 3, 6), 0.5))
  assert.ok(approx(stageProgressFraction('unknown_skill', 1, 4), 0.25))
})
test('null/undefined skill → step/total', () => {
  assert.ok(approx(stageProgressFraction(null, 2, 4), 0.5))
  assert.ok(approx(stageProgressFraction(undefined, 1, 5), 0.2))
})
test('weight length != total → 回落（防 worker 改步数后错配）', () => {
  // fixture 权重长度 6；若某任务 total=5，绝不能用 6 权重错配
  assert.ok(approx(stageProgressFraction(FIXTURE, 3, 5), 3 / 5))
})
test('step 越界 → 回落 step/total', () => {
  assert.ok(approx(stageProgressFraction(FIXTURE, 0, 6), 0)) // step<1
  assert.ok(approx(stageProgressFraction(FIXTURE, 7, 6), 7 / 6)) // step>total
})

// 2) fixture 中点加权精确值 [11,17,34,11,21,6] / 100
test('加权 skill 各步中点分数正确', () => {
  assert.ok(approx(stageProgressFraction(FIXTURE, 1, 6), 0.055)) // (0+5.5)/100
  assert.ok(approx(stageProgressFraction(FIXTURE, 2, 6), 0.195)) // (11+8.5)/100
  assert.ok(approx(stageProgressFraction(FIXTURE, 3, 6), 0.45))  // (28+17)/100
  assert.ok(approx(stageProgressFraction(FIXTURE, 4, 6), 0.675)) // (62+5.5)/100
  assert.ok(approx(stageProgressFraction(FIXTURE, 5, 6), 0.835)) // (73+10.5)/100
})

// 3) 核心症状修复：LLM 重步 frac < 均匀 → remaining 更大
test('智能优化(step3) 加权 frac < 均匀 3/6 → 不再过早显示快完成', () => {
  const weighted = stageProgressFraction(FIXTURE, 3, 6)
  assert.ok(weighted < 3 / 6, `expected ${weighted} < 0.5`)
  // remaining = elapsed*(1-frac)/frac：weighted 的剩余系数更大
  const remCoef = (f: number) => (1 - f) / f
  assert.ok(remCoef(weighted) > remCoef(3 / 6))
})
test('单调递增 + 落在 (0,1)', () => {
  let prev = 0
  for (let s = 1; s <= 6; s++) {
    const f = stageProgressFraction(FIXTURE, s, 6)
    assert.ok(f > 0 && f < 1, `step ${s} frac ${f} out of (0,1)`)
    assert.ok(f > prev, `step ${s} not increasing`)
    prev = f
  }
})

// 权重表健全性
test('STAGE_WEIGHTS 每条权重和 > 0 且无负值', () => {
  for (const [skill, w] of Object.entries(STAGE_WEIGHTS)) {
    assert.ok(w.length > 0, `${skill} empty`)
    assert.ok(w.every((x) => x >= 0), `${skill} has negative weight`)
    assert.ok(w.reduce((a, b) => a + b, 0) > 0, `${skill} sum <= 0`)
  }
})

console.log(`\n${passed} tests passed ✅`)
