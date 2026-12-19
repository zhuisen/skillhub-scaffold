'use client'

import { Fragment } from 'react'
import { useRouter } from 'next/navigation'
import { Card, SectionHeading } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Icon } from '@/components/icons'
import type { ChainEntry, TaskStatus } from '@/types'

const STATUS_DOT: Record<TaskStatus, string> = {
  completed: 'var(--success)',
  processing: 'var(--info)',
  queued: 'var(--warning)',
  failed: 'var(--danger)',
  cancelled: 'var(--text-subtle)',
  awaiting_input: 'var(--warning)',
}

interface ChainTimelineProps {
  taskId: string
  chain: ChainEntry[]
  currentVersion: number
}

export function ChainTimeline({ taskId, chain, currentVersion }: ChainTimelineProps) {
  const router = useRouter()
  if (!chain || chain.length === 0) return null

  return (
    <Card padded>
      <SectionHeading
        title="分析链路"
        subtitle={`第 ${currentVersion} 次分析${chain.length > 1 ? `（共 ${chain.length} 次）` : ''}`}
      />
      <div style={{
        display: 'flex', alignItems: 'flex-start', gap: 0,
        overflowX: 'auto', paddingBottom: 4,
      }}>
        {chain.map((entry, i) => {
          const isLast = i === chain.length - 1
          const isCurrent = entry.id === taskId
          const dotColor = STATUS_DOT[entry.status] ?? STATUS_DOT.queued
          const residual = entry.residualPct
          return (
            <Fragment key={entry.id}>
              <button
                type="button"
                onClick={() => !isCurrent && router.push(`/tasks/${entry.id}`)}
                style={{
                  minWidth: 144,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: isCurrent ? 'var(--primary-soft)' : 'transparent',
                  border: `1px solid ${isCurrent ? 'var(--primary)' : 'transparent'}`,
                  cursor: isCurrent ? 'default' : 'pointer',
                  transition: 'background 120ms',
                }}
                onMouseEnter={(e) => { if (!isCurrent) e.currentTarget.style.background = 'var(--surface-3)' }}
                onMouseLeave={(e) => { if (!isCurrent) e.currentTarget.style.background = 'transparent' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: dotColor }} />
                  <span style={{
                    fontSize: 12, fontWeight: 600,
                    color: isCurrent ? 'var(--primary)' : 'var(--text)',
                  }}>
                    {entry.version === 1 ? '原始分析' : `v${entry.version}`}
                  </span>
                  {isCurrent && <Badge color="primary" size="sm">当前</Badge>}
                </div>
                {entry.reason && (
                  <span
                    title={entry.reason}
                    style={{
                      maxWidth: 124,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      fontSize: 11, color: 'var(--text-muted)',
                    }}
                  >
                    “{entry.reason}”
                  </span>
                )}
                {residual && (
                  <span style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>
                    {residual.bad != null && `差${residual.bad.toFixed(1)}%`}
                    {residual.mid != null && ` 中${residual.mid.toFixed(1)}%`}
                    {residual.good != null && ` 好${residual.good.toFixed(1)}%`}
                  </span>
                )}
                <span className="mono" style={{ fontSize: 10, color: 'var(--text-subtle)' }}>
                  {new Date(entry.createdAt).toLocaleDateString('zh-CN')}
                </span>
              </button>
              {!isLast && (
                <div style={{
                  display: 'flex', alignItems: 'center',
                  paddingTop: 18, color: 'var(--text-subtle)',
                }}>
                  <Icon name="chevron-right" size={14} />
                </div>
              )}
            </Fragment>
          )
        })}
      </div>
    </Card>
  )
}
