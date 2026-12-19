'use client'
/* Memoized shared month multi-select grid using design tokens. */
import { memo, useMemo, type ReactNode } from 'react'
import { Icon } from '@/components/icons'

export function buildMonthGroups() {
  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1
  const lastCompleted = currentYear * 12 + currentMonth - 1
  const firstSupported = lastCompleted - 35
  const groups: { year: number; months: { value: string; label: string; disabled?: boolean }[] }[] = []
  for (let year = currentYear; year >= currentYear - 3; year -= 1) {
    const months = []
    for (let month = 12; month >= 1; month -= 1) {
      const monthIndex = year * 12 + month
      const disabled = monthIndex > lastCompleted || monthIndex < firstSupported
      const value = `${year}${String(month).padStart(2, '0')}`
      months.push({ value, label: `${month}月`, disabled })
    }
    groups.push({ year, months })
  }
  return groups
}

export const MonthMultiSelectField = memo(function MonthMultiSelectField({
  label, value, onChange, hint,
}: {
  label: ReactNode
  value: string[]
  onChange: (value: string[]) => void
  hint?: ReactNode
}) {
  const groups = useMemo(() => buildMonthGroups(), [])
  const selected = new Set(value)
  const toggle = (month: string) => {
    const next = selected.has(month) ? value.filter((v) => v !== month) : [...value, month]
    onChange(next)
  }
  const selectYear = (months: { value: string; disabled?: boolean }[]) => {
    const enabled = months.filter((m) => !m.disabled).map((m) => m.value)
    const allSelected = enabled.every((m) => selected.has(m))
    const next = allSelected
      ? value.filter((m) => !enabled.includes(m))
      : [...value, ...enabled.filter((m) => !selected.has(m))]
    onChange(next)
  }

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 8 }}>{label}</div>
      <div style={{
        border: '1px solid var(--border)', borderRadius: 'var(--radius)',
        padding: 10, background: 'var(--surface-2)',
        display: 'flex', flexDirection: 'column', gap: 10,
      }}>
        <button
          type="button"
          aria-pressed={selected.has('nearly')}
          onClick={() => toggle('nearly')}
          style={{
            width: '100%', minHeight: 40, borderRadius: 'var(--radius-sm)',
            border: `1.5px solid ${selected.has('nearly') ? '#f97316' : 'var(--option-border)'}`,
            background: selected.has('nearly') ? 'color-mix(in oklch, #f97316 18%, transparent)' : 'var(--option-unselected)',
            color: selected.has('nearly') ? '#f97316' : 'var(--text)',
            fontSize: 13, fontWeight: 700, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
        >
          <Icon name={selected.has('nearly') ? 'check-circle' : 'clock'} size={14} />
          近 30 天
        </button>
        {groups.map((group) => {
          const enabled = group.months.filter((m) => !m.disabled)
          const allSelected = enabled.length > 0 && enabled.every((m) => selected.has(m.value))
          return (
            <div key={group.year} style={{ display: 'grid', gridTemplateColumns: '46px minmax(0, 1fr)', gap: 8, alignItems: 'start' }}>
              <button
                type="button"
                aria-pressed={allSelected}
                onClick={() => selectYear(group.months)}
                style={{
                  height: 30, borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${allSelected ? '#0ea5e9' : 'var(--border-strong)'}`,
                  background: allSelected ? 'color-mix(in oklch, #0ea5e9 16%, transparent)' : 'var(--surface)',
                  color: allSelected ? '#0ea5e9' : 'var(--text-muted)',
                  fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >{String(group.year).slice(2)}年</button>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(42px, 1fr))', gap: 6 }}>
                {group.months.map((month) => {
                  const isSelected = selected.has(month.value)
                  return (
                    <button
                      key={month.value}
                      type="button"
                      disabled={month.disabled}
                      aria-pressed={isSelected}
                      onClick={() => toggle(month.value)}
                      style={{
                        height: 30, borderRadius: 'var(--radius-sm)',
                        border: `1px solid ${isSelected ? '#22c55e' : 'var(--option-border)'}`,
                        background: month.disabled ? 'var(--surface-3)' :
                          isSelected ? 'color-mix(in oklch, #22c55e 18%, transparent)' : 'var(--option-unselected)',
                        color: month.disabled ? 'var(--text-subtle)' : isSelected ? '#16a34a' : 'var(--text)',
                        fontSize: 12, fontWeight: isSelected ? 700 : 500,
                        cursor: month.disabled ? 'not-allowed' : 'pointer',
                        opacity: month.disabled ? 0.45 : 1,
                      }}
                    >{month.label}</button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      {hint && <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-subtle)', lineHeight: 1.45 }}>{hint}</div>}
    </div>
  )
})
