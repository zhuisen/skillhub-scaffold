import type { ReactNode } from 'react'

/* Live list-item count indicator ("已识别 N 个 <单位>") shared by form inputs.
 * Counting logic lives in `src/lib/field-count.ts::countByUnit`. */
export function IdentifiedCount({
  count, unit, suffix,
}: {
  count: number
  unit: string
  suffix?: ReactNode
}) {
  return (
    <span>
      <span style={{ fontWeight: 600, color: count > 0 ? 'var(--primary)' : 'var(--text-subtle)' }}>
        已识别 {count} 个 {unit}
      </span>
      {suffix ? <span style={{ color: 'var(--text-subtle)' }}> · {suffix}</span> : null}
    </span>
  )
}
