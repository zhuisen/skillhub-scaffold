'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'

interface EmptyStateProps {
  icon?: IconName
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
}

export function EmptyState({ icon = 'inbox', title, subtitle, action }: EmptyStateProps) {
  return (
    <div style={{
      padding: 48, textAlign: 'center',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8,
      color: 'var(--text-muted)',
    }}>
      <div style={{
        width: 48, height: 48, borderRadius: '50%',
        background: 'var(--surface-3)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: 'var(--text-subtle)',
      }}>
        <Icon name={icon} size={22} />
      </div>
      <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--text)' }}>{title}</div>
      {subtitle && <div style={{ fontSize: 12, maxWidth: 360 }}>{subtitle}</div>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  )
}

interface SkeletonProps {
  width?: number | string
  height?: number
  rounded?: string
}

export function Skeleton({ width, height = 12, rounded = 'var(--radius-xs)' }: SkeletonProps) {
  return (
    <div
      className="ui-skeleton"
      style={{
        width, height, borderRadius: rounded,
        background: 'linear-gradient(90deg, var(--surface-3), var(--surface-hover), var(--surface-3))',
        backgroundSize: '400px 100%',
      }}
    />
  )
}

interface TooltipProps {
  children: ReactNode
  content: string
}

export function Tooltip({ children, content }: TooltipProps) {
  return <span aria-label={content}>{children}</span>
}

/* Lightweight client toast notification bus */
interface ToastItem { id: number; text: string; kind: 'info' | 'error' }
type Listener = (items: ToastItem[]) => void

let seq = 0
let items: ToastItem[] = []
const listeners = new Set<Listener>()

function emit() {
  for (const fn of listeners) fn([...items])
}

export function toast(text: string, kind: 'info' | 'error' = 'info'): void {
  const id = ++seq
  items = [...items.slice(-3), { id, text, kind }]
  emit()
  setTimeout(() => {
    items = items.filter((t) => t.id !== id)
    emit()
  }, 3200)
}

export function ToastHost() {
  const [list, setList] = useState<ToastItem[]>([])
  useEffect(() => {
    listeners.add(setList)
    return () => { listeners.delete(setList) }
  }, [])
  if (list.length === 0) return null
  return (
    <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 1600, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none' }}>
      {list.map((t) => (
        <div
          key={t.id}
          role="status"
          className="slide-up"
          style={{
            padding: '9px 14px',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            border: `1px solid ${t.kind === 'error' ? 'var(--danger)' : 'var(--border-strong)'}`,
            color: t.kind === 'error' ? 'var(--danger-ink)' : 'var(--text)',
            boxShadow: 'var(--shadow-lg)',
            fontSize: 12.5,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Icon name={t.kind === 'error' ? 'alert-triangle' : 'check-circle'} size={14} style={{ color: t.kind === 'error' ? 'var(--danger)' : 'var(--success)' }} />
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  )
}
