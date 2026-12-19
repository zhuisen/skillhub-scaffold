/**
 * Year-month (`YYYY-MM`) arithmetic helpers using pure integer math
 * to avoid end-of-month rollover bugs from `Date.setMonth()`.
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
