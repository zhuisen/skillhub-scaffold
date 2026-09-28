'use client'

import { Card } from '@/components/ui/card'
import { Icon } from '@/components/icons'
import type { Task } from '@/types'
import { sopRailModel, type SopStepState } from '@/lib/sop-task-state'

/* Horizontal SOP step rail for the task detail page (/tasks/[id]).
   Rendered only for SOP tasks (sopRailModel returns null otherwise) → zero
   regression for plain-skill tasks. Mirrors the SOP wizard's step semantics
   (done ✓ green / current orange / 人工 gate amber / pending grey). */

function colorFor(state: SopStepState): { node: string; text: string; ring: string } {
  switch (state) {
    case 'done': return { node: 'var(--success)', text: 'var(--success)', ring: 'var(--success)' }
    case 'current': return { node: '#f97316', text: '#f97316', ring: '#f97316' }
    case 'await': return { node: '#d97706', text: '#b45309', ring: '#d97706' }
    case 'failed': return { node: 'var(--danger)', text: 'var(--danger)', ring: 'var(--danger)' }
    default: return { node: 'var(--border)', text: 'var(--text-subtle)', ring: 'var(--border)' }
  }
}

export function SopStepRail({ task }: { task: Task }) {
  const model = sopRailModel(task)
  if (!model) return null

  return (
    <Card padded>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
        <h3 style={{ fontSize: 13, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, margin: 0 }}>
          <Icon name="git-branch" size={13} style={{ color: 'var(--text-muted)' }} />
          运行进度
        </h3>
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          {model.doneCount} / {model.total} 完成{model.gateCount > 0 ? ` · ${model.gateCount} 个人工门` : ''}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, overflowX: 'auto' }}>
        {model.steps.map((s, i) => {
          const c = colorFor(s.state)
          const isActive = s.state === 'current' || s.state === 'await'
          const isLast = i === model.steps.length - 1
          return (
            <div key={s.n} style={{ display: 'flex', alignItems: 'center', flex: isLast ? '0 0 auto' : 1, minWidth: 0 }}>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 9, minWidth: 0,
                padding: isActive ? '8px 12px' : '8px 4px',
                borderRadius: 'var(--radius-sm)',
                border: isActive ? `1px solid ${c.ring}` : '1px solid transparent',
                background: isActive ? `color-mix(in oklch, ${c.ring} 8%, transparent)` : 'transparent',
              }}>
                <span style={{
                  width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: c.node, color: '#fff', fontSize: 12, fontWeight: 700,
                  boxShadow: s.state === 'current' ? `0 0 0 4px color-mix(in oklch, ${c.ring} 22%, transparent)` : 'none',
                }}>
                  {s.state === 'done' ? <Icon name="check" size={13} strokeWidth={3} />
                    : s.state === 'await' ? '!'
                    : s.state === 'failed' ? <Icon name="x" size={13} strokeWidth={3} />
                    : s.n}
                </span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em', color: 'var(--text-subtle)', textTransform: 'uppercase' }}>
                    Step {s.n}{s.gate ? ' · 人工' : ''}
                  </span>
                  <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: c.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.label}
                  </span>
                </span>
              </div>
              {!isLast && (
                <Icon name="chevron-right" size={15} style={{ color: s.state === 'done' ? 'var(--success)' : 'var(--text-subtle)', flexShrink: 0, margin: '0 2px' }} />
              )}
            </div>
          )
        })}
      </div>

      {task.status === 'awaiting_input' && (
        <div style={{ marginTop: 10, fontSize: 12, color: '#b45309', fontWeight: 600 }}>
          ⏸ 当前步等待人工操作 — 回到 SOP 向导继续。
        </div>
      )}
    </Card>
  )
}
