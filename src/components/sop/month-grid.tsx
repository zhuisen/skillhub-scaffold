'use client'

/* 月份快照多选格 —— SOP 共享组件（2026-08-05 从 seasonal_replenishment 的
 * SeasonalMonthField 视觉范式提炼；无「最近 7/30 天」chips 的纯月份版）。
 *
 * 视觉与既有月份格逐字一致：年按钮（全选/反选，蓝 #0ea5e9）+ 6 列月格
 * （选中 = var(--primary) 实底白字）。值 = YYYYMM 字符串数组。
 *
 * maxAgeMonths 默认 25：很多外部数据源对「多久以前的月份」有硬上限，超出后会被
 * 服务端**静默换成别的口径**（不报错，但拿到的不是你请求的月份）——更早的月份
 * 直接禁用，不给用户踩坑的机会。
 */

import { useMemo } from 'react'

interface MonthCell { value: string; label: string; disabled: boolean }

function buildGroups(maxAgeMonths: number): { year: number; months: MonthCell[] }[] {
  const now = new Date()
  const currentYear = now.getFullYear()
  const lastCompleted = currentYear * 12 + (now.getMonth() + 1) - 1   // 上一个完整月
  const firstSupported = lastCompleted - (maxAgeMonths - 1)
  const earliestYear = Math.floor((firstSupported - 1) / 12)
  const groups: { year: number; months: MonthCell[] }[] = []
  for (let year = currentYear; year >= earliestYear; year -= 1) {
    const months: MonthCell[] = []
    for (let month = 12; month >= 1; month -= 1) {
      const idx = year * 12 + month
      months.push({
        value: `${year}${String(month).padStart(2, '0')}`,
        label: `${month}月`,
        disabled: idx > lastCompleted || idx < firstSupported,
      })
    }
    // 整年都不可选就不渲染该年（省视觉噪音）
    if (months.some((m) => !m.disabled)) groups.push({ year, months })
  }
  return groups
}

export function MonthGrid({
  label, value, onChange, hint, maxAgeMonths = 25,
}: {
  label: React.ReactNode
  value: string[]
  onChange: (v: string[]) => void
  hint?: React.ReactNode
  maxAgeMonths?: number
}) {
  // dateKey：跨月挂机的页面窗口自动失效重算（评审 L10）
  const dateKey = new Date().toISOString().slice(0, 7)
  const groups = useMemo(() => buildGroups(maxAgeMonths), [maxAgeMonths, dateKey])
  const selected = new Set(value)
  const toggle = (v: string) =>
    onChange(selected.has(v) ? value.filter((x) => x !== v) : [...value, v])
  const selectYear = (months: MonthCell[]) => {
    const enabled = months.filter((m) => !m.disabled).map((m) => m.value)
    const allSel = enabled.every((m) => selected.has(m))
    onChange(allSel
      ? value.filter((m) => !enabled.includes(m))
      : [...value, ...enabled.filter((m) => !selected.has(m))])
  }
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 8 }}>{label}</div>
      <div style={{
        border: '1px solid var(--border)', borderRadius: 'var(--radius)',
        padding: 10, background: 'var(--surface-2)', display: 'flex', flexDirection: 'column', gap: 10,
      }}>
        {groups.map((group) => {
          const enabled = group.months.filter((m) => !m.disabled)
          const allSel = enabled.length > 0 && enabled.every((m) => selected.has(m.value))
          return (
            <div key={group.year} style={{ display: 'grid', gridTemplateColumns: '46px minmax(0, 1fr)', gap: 8, alignItems: 'start' }}>
              <button
                type="button"
                onClick={() => selectYear(group.months)}
                style={{
                  height: 30, borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${allSel ? '#0ea5e9' : 'var(--border-strong)'}`,
                  background: allSel ? 'color-mix(in oklch, #0ea5e9 16%, transparent)' : 'var(--surface)',
                  color: allSel ? '#0ea5e9' : 'var(--text-muted)', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >{String(group.year).slice(2)}年</button>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(42px, 1fr))', gap: 6 }}>
                {group.months.map((mo) => {
                  const on = selected.has(mo.value)
                  return (
                    <button
                      key={mo.value}
                      type="button"
                      /* 已选中的过期格必须仍可点击**取消**（评审 M3：草稿跨月后失效月卡死，
                         选中却禁点 = 永远无法反选）；disabled 只禁「新增选中」 */
                      disabled={mo.disabled && !on}
                      onClick={() => toggle(mo.value)}
                      style={{
                        height: 30, borderRadius: 'var(--radius-sm)', fontSize: 12,
                        cursor: mo.disabled && !on ? 'not-allowed' : 'pointer',
                        border: `1px solid ${on ? 'var(--primary)' : 'var(--border-strong)'}`,
                        background: on ? 'var(--primary)' : 'var(--surface)',
                        color: mo.disabled ? 'var(--text-disabled)' : on ? '#fff' : 'var(--text)',
                        opacity: mo.disabled ? 0.4 : 1,
                      }}
                    >{mo.label}</button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      {hint && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 6 }}>{hint}</div>}
    </div>
  )
}
