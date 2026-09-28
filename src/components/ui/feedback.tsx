import type { ReactNode } from 'react'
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
    <div style={{
      width, height, borderRadius: rounded,
      background: 'linear-gradient(90deg, var(--surface-3), var(--surface-hover), var(--surface-3))',
      backgroundSize: '400px 100%',
      animation: 'shimmer 1.4s linear infinite',
    }} />
  )
}

interface TooltipProps {
  children: ReactNode
  content: string
}

export function Tooltip({ children, content }: TooltipProps) {
  return <span title={content}>{children}</span>
}
