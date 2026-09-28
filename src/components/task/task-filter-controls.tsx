'use client'

/* 任务列表筛选控件（v2.13.0）—— 三个自定义 styled dropdown，替换原生 Select：
 *  · SkillFilterDropdown  分类（SOP / 开发 / 运营）+ 悬浮分类飞出子菜单
 *  · OwnerFilterDropdown  提交者 = 头像 + 称谓
 *  · DateFilterDropdown   下拉月日历，选日期区间筛选
 * 触发器与面板 token 对齐 ReplayPicker / 设计系统（AGENTS.md §1/§3）。 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Avatar } from '@/components/ui/avatar'
import { getSkillBucket, BUCKET_META } from '@/lib/ui-constants'
import { SOPS } from '@/lib/sops-registry'
import { displayUserName } from '@/lib/format'

/* ── shared shell ─────────────────────────────────────────── */

const TRIGGER_STYLE: CSSProperties = {
  width: '100%', height: 34, boxSizing: 'border-box',
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
  padding: '0 10px',
  background: 'var(--surface)',
  border: '1px solid var(--border-strong)',
  borderRadius: 'var(--radius-sm)',
  fontSize: 13, color: 'var(--text)',
  textAlign: 'left', cursor: 'pointer',
}

const PANEL_STYLE: CSSProperties = {
  position: 'absolute',
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  boxShadow: 'var(--shadow-lg)',
  padding: 4, zIndex: 100,
}

function useDropdown() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const fn = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', fn)
    return () => document.removeEventListener('mousedown', fn)
  }, [open])
  return { open, setOpen, ref }
}

/* 通用选项行（选中 primary-soft，hover surface-3；与 ReplayOption 同款） */
function OptionRow({ active, label, onClick, children }: {
  active: boolean; label?: string; onClick: () => void; children?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 8,
        padding: '7px 10px', borderRadius: 'var(--radius-xs)',
        textAlign: 'left', cursor: 'pointer', border: 'none',
        background: active ? 'var(--primary-soft)' : 'transparent',
        color: active ? 'var(--primary)' : 'var(--text)', fontSize: 13,
      }}
      onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = 'var(--surface-3)' }}
      onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = 'transparent' }}
    >
      {children ?? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>}
    </button>
  )
}

const DIVIDER = <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />

/* ── 1. Skill 筛选（分类 + 悬浮子菜单）────────────────────────── */

export interface SkillLite { name: string; displayName: string }

const GROUP_META = [
  { key: 'sop', label: 'SOP', emoji: '🏭' },
  { key: 'dev', label: BUCKET_META.dev.label, emoji: '🧪' }, // 开发
  { key: 'ops', label: BUCKET_META.ops.label, emoji: '📦' }, // 运营
] as const

export function SkillFilterDropdown({ value, onChange, skills }: {
  value: string; onChange: (v: string) => void; skills: SkillLite[]
}) {
  const { open, setOpen, ref } = useDropdown()
  const [hovered, setHovered] = useState<string | null>(null)

  const groups = useMemo(() => {
    const sopSkillNames = new Set(SOPS.map((s) => s.skill))
    const sop: SkillLite[] = SOPS.map((s) => ({ name: s.skill, displayName: s.displayName }))
    const inBucket = (b: 'dev' | 'ops') =>
      skills.filter((s) => !sopSkillNames.has(s.name) && getSkillBucket(s.name) === b)
    const byKey: Record<string, SkillLite[]> = { sop, dev: inBucket('dev'), ops: inBucket('ops') }
    return GROUP_META.map((g) => ({ ...g, items: byKey[g.key] ?? [] })).filter((g) => g.items.length > 0)
  }, [skills])

  const allItems = useMemo(() => groups.flatMap((g) => g.items), [groups])
  const selectedLabel = value === 'all' ? '所有 Skill' : (allItems.find((i) => i.name === value)?.displayName ?? value)

  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <button type="button" onClick={() => setOpen((o) => !o)} style={TRIGGER_STYLE}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: value === 'all' ? 'var(--text-muted)' : 'var(--text)' }}>
          {selectedLabel}
        </span>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="slide-up" style={{ ...PANEL_STYLE, left: 0, top: 'calc(100% + 4px)', minWidth: 180 }}>
          <OptionRow active={value === 'all'} label="所有 Skill" onClick={() => { onChange('all'); setOpen(false) }} />
          {DIVIDER}
          {groups.map((g) => (
            <div
              key={g.key}
              style={{ position: 'relative' }}
              onMouseEnter={() => setHovered(g.key)}
              onMouseLeave={() => setHovered((h) => (h === g.key ? null : h))}
            >
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                padding: '7px 10px', borderRadius: 'var(--radius-xs)',
                background: hovered === g.key ? 'var(--surface-3)' : 'transparent',
                fontSize: 13, color: 'var(--text)', cursor: 'default',
              }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span>{g.emoji}</span>{g.label}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--text-subtle)', fontSize: 11 }}>
                  {g.items.length}<Icon name="chevron-right" size={13} />
                </span>
              </div>
              {hovered === g.key && (
                <div className="slide-up" style={{ ...PANEL_STYLE, left: 'calc(100% + 4px)', top: 0, minWidth: 190, maxHeight: 320, overflowY: 'auto' }}>
                  {g.items.map((it) => (
                    <OptionRow
                      key={it.name}
                      active={value === it.name}
                      label={it.displayName}
                      onClick={() => { onChange(it.name); setOpen(false); setHovered(null) }}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ── 2. 提交者筛选（头像 + 称谓）──────────────────────────────── */

export interface OwnerLite { id: number; username: string; name?: string | null; avatarUrl?: string | null }

export function OwnerFilterDropdown({ value, onChange, owners }: {
  value: string; onChange: (v: string) => void; owners: OwnerLite[]
}) {
  const { open, setOpen, ref } = useDropdown()
  const selected = owners.find((o) => String(o.id) === value) ?? null

  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <button type="button" onClick={() => setOpen((o) => !o)} style={TRIGGER_STYLE}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          {selected && <Avatar user={{ username: selected.username, name: selected.name, avatarUrl: selected.avatarUrl }} size={18} />}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: value === 'all' ? 'var(--text-muted)' : 'var(--text)' }}>
            {selected ? displayUserName(selected) : '所有提交者'}
          </span>
        </span>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="slide-up" style={{ ...PANEL_STYLE, left: 0, right: 0, top: 'calc(100% + 4px)', minWidth: 180, maxHeight: 340, overflowY: 'auto' }}>
          <OptionRow active={value === 'all'} label="所有提交者" onClick={() => { onChange('all'); setOpen(false) }} />
          {DIVIDER}
          {owners.length === 0 && (
            <div style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-subtle)' }}>暂无提交者</div>
          )}
          {owners.map((o) => (
            <OptionRow key={o.id} active={String(o.id) === value} onClick={() => { onChange(String(o.id)); setOpen(false) }}>
              <Avatar user={{ username: o.username, name: o.name, avatarUrl: o.avatarUrl }} size={20} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayUserName(o)}</span>
            </OptionRow>
          ))}
        </div>
      )}
    </div>
  )
}

/* ── 3. 日期区间筛选（下拉月日历）────────────────────────────── */

export interface DateRangeValue { from: string | null; to: string | null } // SGT 'YYYY-MM-DD'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const pad = (n: number) => String(n).padStart(2, '0')
const dstr = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}` // m 0-indexed
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
const firstWeekday = (y: number, m: number) => new Date(Date.UTC(y, m, 1)).getUTCDay()

/** SGT「今天」的 civil 日期（UTC+8，固定无 DST），不依赖浏览器时区。 */
function sgtToday(): { y: number; m: number; d: number } {
  const n = new Date(Date.now() + 8 * 3600 * 1000)
  return { y: n.getUTCFullYear(), m: n.getUTCMonth(), d: n.getUTCDate() }
}
/** SGT 某日 + delta 天 → 'YYYY-MM-DD'。 */
function sgtDayOffset(delta: number): string {
  const t = sgtToday()
  const dt = new Date(Date.UTC(t.y, t.m, t.d + delta))
  return dstr(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())
}

function fmtMD(day: string): string { const [, m, d] = day.split('-'); return `${m}-${d}` }

export function DateFilterDropdown({ value, onChange }: {
  value: DateRangeValue; onChange: (v: DateRangeValue) => void
}) {
  const { open, setOpen, ref } = useDropdown()
  const t0 = sgtToday()
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    if (value.from) { const [y, m] = value.from.split('-').map(Number); return { y, m: m - 1 } }
    return { y: t0.y, m: t0.m }
  })

  const todayStr = dstr(t0.y, t0.m, t0.d)
  const label = !value.from
    ? '全部时间'
    : value.to && value.to !== value.from
      ? `${fmtMD(value.from)} ~ ${fmtMD(value.to)}`
      : fmtMD(value.from)

  const pickDay = (day: string) => {
    // 无起点 / 已成区间 → 重开；有起点无终点 → 补终点（自动排序）。
    if (!value.from || (value.from && value.to)) {
      onChange({ from: day, to: null })
    } else {
      const [a, b] = day < value.from ? [day, value.from] : [value.from, day]
      onChange({ from: a, to: b })
      setOpen(false)
    }
  }
  const preset = (from: string | null, to: string | null) => { onChange({ from, to }); setOpen(false) }

  // grid cells
  const dim = daysInMonth(view.y, view.m)
  const lead = firstWeekday(view.y, view.m)
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: dim }, (_, i) => i + 1)]
  while (cells.length % 7 !== 0) cells.push(null)

  const inRange = (day: string) =>
    value.from && value.to && day > value.from && day < value.to
  const isEnd = (day: string) => day === value.from || day === value.to

  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <button type="button" onClick={() => setOpen((o) => !o)} style={TRIGGER_STYLE}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Icon name="calendar" size={13} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: value.from ? 'var(--text)' : 'var(--text-muted)' }}>{label}</span>
        </span>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="slide-up" style={{ ...PANEL_STYLE, left: 0, top: 'calc(100% + 4px)', width: 264, padding: 10 }}>
          {/* presets */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {([
              ['全部时间', () => preset(null, null)],
              ['今天', () => preset(todayStr, todayStr)],
              ['近 7 天', () => preset(sgtDayOffset(-6), todayStr)],
              ['近 30 天', () => preset(sgtDayOffset(-29), todayStr)],
              ['本月', () => preset(dstr(t0.y, t0.m, 1), todayStr)],
            ] as [string, () => void][]).map(([lbl, fn]) => (
              <button key={lbl} type="button" onClick={fn} style={{
                fontSize: 11.5, padding: '3px 8px', borderRadius: 999, cursor: 'pointer',
                border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)',
              }}>{lbl}</button>
            ))}
          </div>
          {/* month nav */}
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
          {/* weekday header */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 2 }}>
            {WEEKDAYS.map((w) => (
              <div key={w} style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-subtle)', padding: '2px 0' }}>{w}</div>
            ))}
          </div>
          {/* day grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
            {cells.map((d, i) => {
              if (d === null) return <div key={i} />
              const day = dstr(view.y, view.m, d)
              const end = isEnd(day)
              const between = inRange(day)
              const today = day === todayStr
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => pickDay(day)}
                  style={{
                    height: 30, borderRadius: 'var(--radius-xs)', cursor: 'pointer', border: 'none',
                    fontSize: 12.5, position: 'relative',
                    background: end ? 'var(--primary)' : between ? 'var(--primary-soft)' : 'transparent',
                    color: end ? '#fff' : between ? 'var(--primary)' : 'var(--text)',
                    fontWeight: end ? 600 : 400,
                    boxShadow: today && !end ? 'inset 0 0 0 1px var(--border-strong)' : undefined,
                  }}
                  onMouseEnter={(e) => { if (!end && !between) e.currentTarget.style.background = 'var(--surface-3)' }}
                  onMouseLeave={(e) => { if (!end && !between) e.currentTarget.style.background = 'transparent' }}
                >{d}</button>
              )
            })}
          </div>
          {value.from && (
            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted)' }}>
              <span>{value.to && value.to !== value.from ? `${value.from} ~ ${value.to}` : `${value.from}${value.to ? '' : ' · 选择结束日'}`}</span>
              <button type="button" onClick={() => preset(null, null)} style={{ fontSize: 11.5, color: 'var(--primary)', cursor: 'pointer', border: 'none', background: 'transparent' }}>清除</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** SGT 日 'YYYY-MM-DD' 00:00 → naive-UTC 边界字符串（createdAt 存 naive-UTC；SGT=UTC+8）。 */
export function sgtDayToUtcBound(day: string, plusDays = 0): string {
  const [y, m, d] = day.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d + plusDays, -8, 0, 0)) // SGT 午夜 = UTC 前一天 16:00
  return utc.toISOString().slice(0, 19).replace('T', ' ')
}
