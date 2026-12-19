'use client'

import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'

type Variant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger' | 'danger-soft'
type Size = 'sm' | 'md' | 'lg'

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: Variant
  size?: Size
  icon?: IconName
  iconRight?: IconName
  loading?: boolean
  full?: boolean
  type?: 'button' | 'submit' | 'reset'
  children?: ReactNode
}

const SIZE: Record<Size, { h: number; px: number; fs: number }> = {
  sm: { h: 28, px: 10, fs: 12 },
  md: { h: 32, px: 12, fs: 13 },
  lg: { h: 40, px: 16, fs: 14 },
}

const STYLES: Record<Variant, { bg: string; color: string; border: string; hover: string }> = {
  primary: { bg: 'var(--primary)', color: 'var(--primary-fg)', border: 'transparent', hover: 'var(--primary-hover)' },
  secondary: { bg: 'var(--surface)', color: 'var(--text)', border: 'var(--border-strong)', hover: 'var(--surface-hover)' },
  soft: { bg: 'var(--surface-3)', color: 'var(--text)', border: 'transparent', hover: 'var(--surface-hover)' },
  ghost: { bg: 'transparent', color: 'var(--text-muted)', border: 'transparent', hover: 'var(--surface-3)' },
  danger: { bg: 'var(--danger)', color: '#fff', border: 'transparent', hover: 'var(--danger)' },
  'danger-soft': { bg: 'var(--danger-soft)', color: 'var(--danger)', border: 'transparent', hover: 'var(--danger-soft)' },
}

export function Button({
  children, variant = 'secondary', size = 'md', icon, iconRight, loading, disabled, full,
  onClick, type = 'button', style, className = '', ...rest
}: ButtonProps) {
  const sz = SIZE[size]
  const styles = STYLES[variant]
  const [hover, setHover] = useState(false)
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className={className}
      style={{
        height: sz.h,
        padding: `0 ${sz.px}px`,
        fontSize: sz.fs,
        background: hover && !disabled ? styles.hover : styles.bg,
        color: styles.color,
        border: `1px solid ${styles.border}`,
        borderRadius: 'var(--radius-sm)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        fontWeight: 500,
        whiteSpace: 'nowrap',
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        width: full ? '100%' : undefined,
        transition: 'all 120ms ease',
        ...style,
      }}
      {...rest}
    >
      {loading ? <Icon name="refresh" size={sz.fs + 2} className="spin" /> : icon ? <Icon name={icon} size={sz.fs + 2} /> : null}
      {children}
      {iconRight ? <Icon name={iconRight} size={sz.fs + 2} /> : null}
    </button>
  )
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  icon: IconName
  size?: number
  tooltip?: string
  active?: boolean
}

export function IconButton({ icon, size = 32, tooltip, onClick, active, ...rest }: IconButtonProps) {
  return (
    <button
      onClick={onClick}
      title={tooltip}
      type="button"
      style={{
        width: size, height: size,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: 'var(--radius-sm)',
        background: active ? 'var(--surface-3)' : 'transparent',
        color: active ? 'var(--text)' : 'var(--text-muted)',
        transition: 'all 120ms',
        flexShrink: 0,
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-3)' }}
      onMouseLeave={(e) => { e.currentTarget.style.background = active ? 'var(--surface-3)' : 'transparent' }}
      {...rest}
    >
      <Icon name={icon} size={size <= 28 ? 14 : 16} />
    </button>
  )
}
