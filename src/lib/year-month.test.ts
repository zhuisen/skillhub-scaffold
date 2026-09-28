/** 年月运算回归（2026-07-30 月末溢出翻车：setMonth 递减致 3 月重复 / 2 月丢失）。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthsAgoYm, recentYearMonths } from './year-month'

test('recentYearMonths 月末 base 无重复且不丢 2 月（原始翻车样本）', () => {
  const ms = recentYearMonths(25, new Date(2026, 6, 30)) // 2026-07-30
  assert.equal(ms.length, 25)
  assert.equal(new Set(ms).size, 25, `存在重复: ${ms}`)
  assert.ok(ms.includes('2026-02'))
  assert.deepEqual(ms.slice(0, 6), ['2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02'])
})

test('recentYearMonths 1月31日 base 跨年递减正确', () => {
  const ms = recentYearMonths(4, new Date(2026, 0, 31)) // 2026-01-31
  assert.deepEqual(ms, ['2026-01', '2025-12', '2025-11', '2025-10'])
})

test('monthsAgoYm 月末 base 减 17 个月不滚月（boundary18 同款翻车）', () => {
  // 2026-07-30 减 17 月 = 2025-02（setMonth 版会得到 2025-03）
  assert.equal(monthsAgoYm(17, new Date(2026, 6, 30)), '2025-02')
  assert.equal(monthsAgoYm(0, new Date(2026, 6, 30)), '2026-07')
  assert.equal(monthsAgoYm(12, new Date(2026, 6, 15)), '2025-07')
  assert.equal(monthsAgoYm(31, new Date(2026, 6, 1)), '2023-12')
})
