'use client'

import type { CSSProperties, ReactElement } from 'react'
import { Button } from './button'

const BAR: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
  fontSize: 12.5, lineHeight: 1.5, color: 'var(--danger)', background: 'var(--danger-soft)',
  padding: '6px 12px', borderRadius: 'var(--radius-sm)', margin: '0 0 10px',
}

export function failText(error: unknown): string {
  if (error === undefined || error === null) return ''
  const m =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error)
  return m.slice(0, 160)
}

export function StaleFailBar({ show, error, onRetry, what = '数据', style }: {
  show: { failedBar: boolean; stale: boolean }
  error: unknown
  onRetry: () => void
  what?: string
  style?: CSSProperties
}): ReactElement | null {
  if (!show.failedBar) return null
  const msg = failText(error)
  return (
    <div role="alert" style={{ ...BAR, ...style }}>
      <span style={{ minWidth: 0 }}>
        没读到最新的{what}{msg ? `：${msg}` : ''}。{show.stale ? '下面的行不是这次筛选的结果。' : '下面是上次读到的。'}
      </span>
      <Button size="sm" variant="ghost" icon="refresh" onClick={onRetry} style={{ flex: 'none', whiteSpace: 'nowrap' }}>重试</Button>
    </div>
  )
}
