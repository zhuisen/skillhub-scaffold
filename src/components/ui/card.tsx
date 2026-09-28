'use client'

import { useState, Fragment, type CSSProperties, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Badge } from './badge'

interface CardProps {
  children: ReactNode
  padded?: boolean
  style?: CSSProperties
  hover?: boolean
  onClick?: () => void
  className?: string
}

export function Card({ children, padded = true, style, hover, onClick, className }: CardProps) {
  const [h, setH] = useState(false)
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
      className={className}
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: padded ? 16 : 0,
        transition: 'all 150ms',
        boxShadow: hover && h ? 'var(--shadow-md)' : 'var(--shadow-xs)',
        cursor: onClick ? 'pointer' : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

interface SectionHeadingProps {
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
}

export function SectionHeading({ title, subtitle, action }: SectionHeadingProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 14 }}>
      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</h2>
        {subtitle && <p style={{ marginTop: 2, fontSize: 12, color: 'var(--text-muted)' }}>{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

interface BreadcrumbItem {
  label: string
  href?: string
  /* 动作面包屑（2026-07-10 用户定稿）：与 href 链接**同一份 pill 样式**渲染成 <button>——
     header 级动作（如 SOP 向导「新开 SOP」）统一走这里，不要再往面包屑行塞异构 Button。 */
  onClick?: () => void
}

interface PageTab {
  label: string
  icon?: IconName
  active?: boolean
  badge?: ReactNode
  onClick?: () => void
}

interface PageHeaderProps {
  title: ReactNode
  subtitle?: ReactNode
  breadcrumb?: BreadcrumbItem[]
  actions?: ReactNode
  tabs?: PageTab[]
}

/* 面包屑 pill 的唯一样式来源：链接（href）与动作（onClick）共用，保证全站 header 视觉一致。 */
const crumbPillStyle = {
  color: 'var(--primary)',
  background: 'var(--primary-soft)',
  fontWeight: 600,
  padding: '3px 10px',
  borderRadius: 'var(--radius-sm)',
  textDecoration: 'none',
  transition: 'all 120ms',
  display: 'inline-flex',
  alignItems: 'center',
} as const

function crumbHoverProps() {
  return {
    onMouseEnter: (e: { currentTarget: HTMLElement }) => {
      e.currentTarget.style.background = 'var(--primary)'
      e.currentTarget.style.color = '#fff'
    },
    onMouseLeave: (e: { currentTarget: HTMLElement }) => {
      e.currentTarget.style.background = 'var(--primary-soft)'
      e.currentTarget.style.color = 'var(--primary)'
    },
  }
}

export function PageHeader({ title, subtitle, breadcrumb, actions, tabs }: PageHeaderProps) {
  return (
    <div style={{ marginBottom: 20 }}>
      {breadcrumb && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, marginBottom: 14, flexWrap: 'wrap' }}>
          {breadcrumb.map((b, i) => (
            <Fragment key={i}>
              {i > 0 && <Icon name="chevron-right" size={16} style={{ color: 'var(--text-subtle)' }} />}
              {b.href ? (
                <a href={b.href} style={crumbPillStyle} {...crumbHoverProps()}>{b.label}</a>
              ) : b.onClick ? (
                <button
                  type="button"
                  onClick={b.onClick}
                  /* 不用 font shorthand（UA button 样式下继承不稳，字号/字重会跑偏）——逐项显式继承，
                     与 <a> pill 完全同字（fontSize 15 来自面包屑行容器）。 */
                  style={{
                    ...crumbPillStyle, border: 'none', cursor: 'pointer',
                    fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', letterSpacing: 'inherit',
                  }}
                  {...crumbHoverProps()}
                >{b.label}</button>
              ) : <span style={{ color: 'var(--text)', fontWeight: 600 }}>{b.label}</span>}
            </Fragment>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>{title}</h1>
          {subtitle && <p style={{ marginTop: 4, fontSize: 13, color: 'var(--text-muted)', maxWidth: 720 }}>{subtitle}</p>}
        </div>
        {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{actions}</div>}
      </div>
      {tabs && (
        <div style={{ marginTop: 16, borderBottom: '1px solid var(--border)', display: 'flex', gap: 4 }}>
          {tabs.map((t, i) => (
            <button
              key={i}
              onClick={t.onClick}
              type="button"
              style={{
                padding: '8px 12px',
                fontSize: 13,
                fontWeight: 500,
                color: t.active ? 'var(--primary)' : 'var(--text-muted)',
                borderBottom: t.active ? '2px solid var(--primary)' : '2px solid transparent',
                marginBottom: -1,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {t.icon && <Icon name={t.icon} size={14} />}
              {t.label}
              {t.badge != null && <Badge color={t.active ? 'primary' : 'neutral'} size="sm">{t.badge}</Badge>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
