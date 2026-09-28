import type { CSSProperties, ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import type { TaskStatus, UserRole } from '@/types'
import { ROLE_LABELS } from '@/lib/ui-constants'

export type BadgeColor = 'primary' | 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'teal'

interface BadgeProps {
  children?: ReactNode
  color?: BadgeColor
  dot?: boolean
  soft?: boolean
  size?: 'sm' | 'md'
  icon?: IconName
  style?: CSSProperties
}

const PALETTE: Record<BadgeColor, { fg: string; bg: string }> = {
  primary: { fg: 'var(--primary)', bg: 'var(--primary-soft)' },
  info: { fg: 'var(--info)', bg: 'var(--info-soft)' },
  success: { fg: 'var(--success)', bg: 'var(--success-soft)' },
  warning: { fg: 'var(--warning)', bg: 'var(--warning-soft)' },
  danger: { fg: 'var(--danger)', bg: 'var(--danger-soft)' },
  neutral: { fg: 'var(--text-muted)', bg: 'var(--surface-3)' },
  teal: { fg: 'var(--accent-teal)', bg: 'var(--accent-teal-soft)' },
}

export function Badge({ children, color = 'neutral', dot, soft = true, size = 'md', icon, style }: BadgeProps) {
  const palette = PALETTE[color]
  const s = size === 'sm' ? { h: 18, fs: 11, px: 6 } : { h: 22, fs: 11.5, px: 8 }
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      height: s.h, padding: `0 ${s.px}px`,
      fontSize: s.fs, fontWeight: 500,
      borderRadius: 'var(--radius-xs)',
      color: palette.fg,
      background: soft ? palette.bg : 'transparent',
      border: soft ? '1px solid transparent' : `1px solid ${palette.fg}`,
      lineHeight: 1,
      whiteSpace: 'nowrap',
      ...style,
    }}>
      {dot && <span style={{ width: 6, height: 6, borderRadius: '50%', background: palette.fg }} />}
      {icon && <Icon name={icon} size={s.fs} />}
      {children}
    </span>
  )
}

interface StatusPillProps {
  status: TaskStatus
  size?: 'sm' | 'md'
}

const STATUS_CFG: Record<TaskStatus, { color: BadgeColor; label: string; icon: IconName | null; animated: boolean }> = {
  queued: { color: 'neutral', label: '排队中', icon: null, animated: false },
  processing: { color: 'info', label: '处理中', icon: null, animated: true },
  completed: { color: 'success', label: '已完成', icon: 'check', animated: false },
  failed: { color: 'danger', label: '失败', icon: 'x', animated: false },
  cancelled: { color: 'neutral', label: '已取消', icon: null, animated: false },
  awaiting_input: { color: 'warning', label: '等待筛 ASIN', icon: 'pause', animated: false },
}

export function StatusPill({ status, size = 'md' }: StatusPillProps) {
  const cfg = STATUS_CFG[status] ?? STATUS_CFG.queued
  return (
    <Badge color={cfg.color} size={size} icon={cfg.icon ?? undefined}>
      {cfg.animated && (
        <span style={{ position: 'relative', width: 6, height: 6 }}>
          <span style={{
            position: 'absolute', inset: 0, borderRadius: '50%',
            background: 'currentColor',
            animation: 'pulse-ring 1.6s infinite',
          }} />
          <span style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: 'currentColor' }} />
        </span>
      )}
      {cfg.label}
    </Badge>
  )
}

interface RoleBadgeProps {
  role: UserRole | string
}

export function RoleBadge({ role }: RoleBadgeProps) {
  const r = ROLE_LABELS[role as UserRole]
  if (!r) return <Badge>未知</Badge>
  return <Badge color={r.color} size="sm" icon={r.icon}>{r.label}</Badge>
}
