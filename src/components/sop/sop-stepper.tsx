'use client'

import { Card } from '@/components/ui/card'
import { Icon } from '@/components/icons'

/* 共享 SOP 顶部横向 stepper（用户 2026-07-04 定稿：所有 SOP 向导统一此版式，镜像任务详情页
   src/components/task/sop-step-rail.tsx）。各向导算出自己的 steps[] 传进来——单一视觉真源，
   避免三个 SOP 各写一份互相漂移。含 P1b 修：正在查看步定位框、窄屏 overflowX、门 badge、lock。 */

export type SopStepStatus = 'done' | 'current' | 'await' | 'pending' | 'failed'

export interface SopStepItem {
  title: string
  status: SopStepStatus
  gateLabel?: string   // 人工门标签（如「门#1」「挑词」）；有则显 👤 badge + 计入人工门数
  metric?: string      // done 态副标题；缺省用「完成」
  reached: boolean     // false 且非当前 → 显 lock、降透明度
}

export function SopStepperHorizontal({ steps, viewingIndex, onJump }: {
  steps: SopStepItem[]
  viewingIndex: number
  onJump: (idx: number) => void
}) {
  const doneCount = steps.filter((s) => s.status === 'done').length
  const gateCount = steps.filter((s) => s.gateLabel).length
  return (
    <Card padded>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
        <span style={{
          fontSize: 10.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-subtle)',
        }}>运行进度</span>
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          {doneCount} / {steps.length} 完成{gateCount > 0 ? ` · ${gateCount} 个人工门` : ''}
        </span>
      </div>
      {/* overflowX:auto —— 窄视口(<~450px)横向 stepper 溢出滚动而非裁切末步 */}
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, overflowX: 'auto' }}>
        {steps.map((s, idx) => {
          const status = s.status
          const color = status === 'await' ? '#b45309' :
                        status === 'done' ? 'var(--success)' :
                        status === 'failed' ? 'var(--danger)' :
                        status === 'current' ? '#f97316' : 'var(--text-subtle)'
          const ring = status === 'await' ? '#d97706' :
                       status === 'done' ? 'var(--success)' :
                       status === 'failed' ? 'var(--danger)' :
                       status === 'current' ? '#f97316' : 'var(--border)'
          const nodeBg = status === 'done' ? 'var(--success)' :
                         status === 'await' ? '#d97706' :
                         status === 'failed' ? 'var(--danger)' :
                         status === 'current' ? '#f97316' : 'var(--border)'
          const isActive = status === 'current' || status === 'await' || status === 'failed'
          const isViewing = idx === viewingIndex
          const isLast = idx === steps.length - 1
          const stepNo = idx + 1
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', flex: isLast ? '0 0 auto' : 1, minWidth: 0 }}>
              <button
                type="button"
                onClick={() => onJump(idx)}
                title={s.reached ? undefined : '上游步骤未完成'}
                style={{
                  display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1, textAlign: 'left',
                  padding: (isActive || isViewing) ? '8px 12px' : '8px 8px', borderRadius: 'var(--radius-sm)',
                  border: (isActive || isViewing) ? `1px solid ${ring}` : '1px solid transparent',
                  background: isActive ? `color-mix(in oklch, ${ring} 8%, transparent)`
                    : isViewing ? 'var(--surface-3)' : 'transparent',
                  cursor: 'pointer', opacity: s.reached || isActive || isViewing ? 1 : 0.62,
                }}
              >
                <span style={{
                  width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: nodeBg, color: '#fff', fontSize: 12, fontWeight: 700,
                  boxShadow: status === 'current' ? `0 0 0 4px color-mix(in oklch, ${ring} 22%, transparent)` : 'none',
                }}>
                  {status === 'done' ? <Icon name="check" size={13} strokeWidth={3} />
                    : status === 'await' ? '!'
                    : status === 'failed' ? <Icon name="x" size={13} strokeWidth={3} />
                    : (!s.reached && !isViewing) ? <Icon name="lock" size={12} />
                    : stepNo}
                </span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em', color: 'var(--text-subtle)', textTransform: 'uppercase' }}>
                    Step {stepNo}
                    {s.gateLabel && (
                      <span style={{
                        fontSize: 8.5, fontWeight: 700, padding: '0 4px', borderRadius: 'var(--radius-xs)',
                        background: 'color-mix(in oklch, #d97706 14%, transparent)', color: '#d97706',
                      }}>👤{s.gateLabel}</span>
                    )}
                  </span>
                  <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.title}
                  </span>
                  <span style={{ display: 'block', fontSize: 10.5, marginTop: 1, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {status === 'await'
                      ? <span style={{ color: '#b45309', fontWeight: 700 }}>⏸ 待你操作</span>
                      : status === 'failed' ? <span style={{ color: 'var(--danger)', fontWeight: 700 }}>✕ 失败</span>
                      : status === 'done' ? (s.metric ?? '完成') : status === 'current' ? (s.metric ?? '进行中') : '待办'}
                  </span>
                </span>
              </button>
              {!isLast && (
                <Icon name="chevron-right" size={15} style={{ color: status === 'done' ? 'var(--success)' : 'var(--text-subtle)', flexShrink: 0, margin: '0 2px' }} />
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}
