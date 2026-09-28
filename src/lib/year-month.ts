/**
 * 年月（YYYY-MM）运算 SSOT。
 *
 * ★禁用 `Date.setMonth(getMonth() - n)` 做月份递减：base 是月末（29/30/31 号）时，
 * 目标月没有这一天会溢出滚到下个月——例：07-30 减 5 个月 = 02-30 → 实际得 03-02，
 * 于是列表里 3 月重复、2 月消失（产品开发 SOP 月份下拉 React duplicate-key 实锤）、
 * 近 18 月边界错一个月（keyword-metrics boundary18 同款）。一律走纯年月整数运算。
 */

/** 当前月往前数第 n 个月（n=0 即 base 当月），返回 'YYYY-MM'。 */
export function monthsAgoYm(n: number, base: Date = new Date()): string {
  let y = base.getFullYear()
  let m = base.getMonth() + 1 - n
  while (m <= 0) { m += 12; y -= 1 }
  return `${y}-${String(m).padStart(2, '0')}`
}

/** 从 base 当月起往前 n 个月的 'YYYY-MM' 列表（含当月，降序，无重复）。 */
export function recentYearMonths(n: number, base: Date = new Date()): string[] {
  const out: string[] = []
  let y = base.getFullYear()
  let m = base.getMonth() + 1
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m -= 1
    if (m === 0) { m = 12; y -= 1 }
  }
  return out
}
