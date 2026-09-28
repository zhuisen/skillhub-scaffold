'use client'
/* 单日选择输入（2026-08-08，销量库导入「下载日期」首用）。
 * 手填(mono 文本框) + 日历弹出双模式；日历网格逐 token 照抄任务列表
 * DateFilterDropdown 范式（月导航/星期头/30px 日格/primary 选中/今天 inset
 * 边框），遵守「日期控件禁原生 date input」定稿。新增单日选择场景一律复用
 * 本组件，别再手写第二份日历。 */
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/icons'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const pad = (n: number) => String(n).padStart(2, '0')
const dstr = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}` // m 0-indexed
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
const firstWeekday = (y: number, m: number) => new Date(Date.UTC(y, m, 1)).getUTCDay()

/** SGT「今天」（UTC+8 固定无 DST），与 DateFilterDropdown 同口径。 */
function sgtToday(): { y: number; m: number; d: number } {
  const n = new Date(Date.now() + 8 * 3600 * 1000)
  return { y: n.getUTCFullYear(), m: n.getUTCMonth(), d: n.getUTCDate() }
}

export function DayPickerInput({ value, onChange, maxDay, width = 148 }: {
  value: string
  onChange: (v: string) => void
  /** 晚于此日的格子禁用（如「不能晚于今天」传 SGT 今天） */
  maxDay?: string
  width?: number
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement | null>(null)
  const t0 = sgtToday()
  const todayStr = dstr(t0.y, t0.m, t0.d)
  const [view, setView] = useState<{ y: number; m: number }>(() => ({ y: t0.y, m: t0.m }))

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const openPanel = () => {
    // 弹出时定位到已填日期的月份(手填不合法则今天)
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
    setView(m ? { y: Number(m[1]), m: Number(m[2]) - 1 } : { y: t0.y, m: t0.m })
    setOpen((o) => !o)
  }

  const dim = daysInMonth(view.y, view.m)
  const lead = firstWeekday(view.y, view.m)
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: dim }, (_, i) => i + 1)]
  while (cells.length % 7 !== 0) cells.push(null)

  return (
    <div ref={ref} style={{ position: 'relative', width }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="YYYY-MM-DD"
          className="mono"
          spellCheck={false}
          style={{
            height: 30, width: '100%', borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-strong)', background: 'var(--surface)',
            fontSize: 12, padding: '0 28px 0 8px',
          }}
        />
        <button
          type="button"
          onClick={openPanel}
          aria-label="打开日历选择"
          style={{
            position: 'absolute', right: 4, width: 24, height: 24,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            border: 'none', background: 'transparent', cursor: 'pointer',
            color: open ? 'var(--primary)' : 'var(--text-muted)', borderRadius: 'var(--radius-xs)',
          }}
        >
          <Icon name="calendar" size={14} />
        </button>
      </div>
      {open && (
        <div
          className="slide-up"
          style={{
            position: 'absolute', left: 0, top: 'calc(100% + 4px)', width: 264, padding: 10,
            background: 'var(--surface)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius)', boxShadow: 'var(--shadow-lg)', zIndex: 60,
          }}
        >
          {/* month nav（照 DateFilterDropdown） */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <button type="button" onClick={() => setView((v) => v.m === 0 ? { y: v.y - 1, m: 11 } : { y: v.y, m: v.m - 1 })}
              style={{ padding: 4, cursor: 'pointer', border: 'none', background: 'transparent', color: 'var(--text-muted)', display: 'inline-flex' }}>
              <Icon name="chevron-left" size={16} />
            </button>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{view.y} 年 {view.m + 1} 月</span>
            <button type="button" onClick={() => setView((v) => v.m === 11 ? { y: v.y + 1, m: 0 } : { y: v.y, m: v.m + 1 })}
              style={{ padding: 4, cursor: 'pointer', border: 'none', background: 'transparent', color: 'var(--text-muted)', display: 'inline-flex' }}>
              <Icon name="chevron-right" size={16} />
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 2 }}>
            {WEEKDAYS.map((w) => (
              <div key={w} style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-subtle)', padding: '2px 0' }}>{w}</div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
            {cells.map((d, i) => {
              if (d === null) return <div key={i} />
              const day = dstr(view.y, view.m, d)
              const selected = day === value.trim()
              const today = day === todayStr
              const disabled = !!maxDay && day > maxDay
              return (
                <button
                  key={i}
                  type="button"
                  disabled={disabled}
                  onClick={() => { onChange(day); setOpen(false) }}
                  style={{
                    height: 30, borderRadius: 'var(--radius-xs)', cursor: disabled ? 'not-allowed' : 'pointer', border: 'none',
                    fontSize: 12.5,
                    background: selected ? 'var(--primary)' : 'transparent',
                    color: disabled ? 'var(--text-subtle)' : selected ? '#fff' : 'var(--text)',
                    fontWeight: selected ? 600 : 400,
                    opacity: disabled ? 0.45 : 1,
                    boxShadow: today && !selected ? 'inset 0 0 0 1px var(--border-strong)' : undefined,
                  }}
                  onMouseEnter={(e) => { if (!selected && !disabled) e.currentTarget.style.background = 'var(--surface-3)' }}
                  onMouseLeave={(e) => { if (!selected && !disabled) e.currentTarget.style.background = 'transparent' }}
                >{d}</button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
