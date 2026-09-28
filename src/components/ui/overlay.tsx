'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { IconButton } from './button'

interface ModalProps {
  open: boolean
  onClose?: () => void
  title?: ReactNode
  subtitle?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  width?: number
  align?: 'top' | 'center'
}

export function Modal({ open, onClose, title, subtitle, children, footer, width = 480, align = 'top' }: ModalProps) {
  useEffect(() => {
    if (!open) return
    const fn = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [open, onClose])
  if (!open) return null
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(15,23,42,0.45)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: align === 'center' ? 'center' : 'flex-start',
        justifyContent: 'center',
        paddingTop: align === 'center' ? 0 : '8vh',
        animation: 'fadeIn 150ms ease-out',
      }}
    >
      <div
        className="slide-up modal-mobile-tight"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '90%', maxWidth: width,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-pop)',
          maxHeight: '84vh', display: 'flex', flexDirection: 'column',
        }}
      >
        <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid var(--border)' }}>
          <div>
            <h3 style={{ fontSize: 15, fontWeight: 600 }}>{title}</h3>
            {subtitle && <p style={{ marginTop: 2, fontSize: 12, color: 'var(--text-muted)' }}>{subtitle}</p>}
          </div>
          {onClose && <IconButton icon="x" onClick={onClose} />}
        </div>
        <div style={{ padding: 20, overflowY: 'auto', flex: 1 }}>{children}</div>
        {footer && (
          <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8, background: 'var(--surface-2)' }}>{footer}</div>
        )}
      </div>
    </div>
  )
}

interface DrawerProps {
  open: boolean
  onClose?: () => void
  title?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  width?: number
}

export function Drawer({ open, onClose, title, children, footer, width = 480 }: DrawerProps) {
  useEffect(() => {
    if (!open) return
    const fn = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [open, onClose])
  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed', inset: 0, zIndex: 999,
          background: 'rgba(15,23,42,0.35)',
          opacity: open ? 1 : 0,
          pointerEvents: open ? 'auto' : 'none',
          transition: 'opacity 200ms',
        }}
      />
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 1000,
        width, maxWidth: '95vw',
        background: 'var(--surface)',
        borderLeft: '1px solid var(--border)',
        boxShadow: 'var(--shadow-pop)',
        transform: open ? 'translateX(0)' : 'translateX(105%)',
        transition: 'transform 280ms cubic-bezier(0.4, 0, 0.2, 1)',
        display: 'flex', flexDirection: 'column',
      }}>
        <div style={{ padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border)' }}>
          <h3 style={{ fontSize: 15, fontWeight: 600 }}>{title}</h3>
          {onClose && <IconButton icon="x" onClick={onClose} />}
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>{children}</div>
        {footer && (
          <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8, background: 'var(--surface-2)' }}>{footer}</div>
        )}
      </div>
    </>
  )
}

export interface DropdownItem {
  label?: ReactNode
  icon?: IconName
  hint?: ReactNode
  shortcut?: ReactNode
  onClick?: () => void
  danger?: boolean
  divider?: boolean
  disabled?: boolean
}

interface DropdownProps {
  trigger: ReactNode
  items: DropdownItem[]
  align?: 'left' | 'right'
}

export function Dropdown({ trigger, items, align = 'right' }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const fn = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', fn)
    return () => document.removeEventListener('mousedown', fn)
  }, [open])
  const positionStyle: CSSProperties = align === 'right'
    ? { right: 0, top: 'calc(100% + 4px)' }
    : { left: 0, top: 'calc(100% + 4px)' }
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <span onClick={() => setOpen(o => !o)}>{trigger}</span>
      {open && (
        <div className="slide-up" style={{
          position: 'absolute',
          ...positionStyle,
          minWidth: 180,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          boxShadow: 'var(--shadow-lg)',
          padding: 4,
          zIndex: 100,
        }}>
          {items.map((item, i) => item.divider ? (
            <div key={i} style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
          ) : item.disabled ? (
            <div key={i} style={{ padding: '6px 10px', fontSize: 10.5, fontWeight: 600, letterSpacing: '0.04em', color: 'var(--text-subtle)', textTransform: 'uppercase' }}>{item.label}</div>
          ) : (
            <button
              key={i}
              type="button"
              onClick={() => { item.onClick?.(); setOpen(false) }}
              style={{
                width: '100%',
                display: 'flex', alignItems: 'center', gap: 8,
                padding: item.hint ? '7px 10px' : '6px 10px',
                fontSize: 13,
                color: item.danger ? 'var(--danger)' : 'var(--text)',
                borderRadius: 'var(--radius-xs)',
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = item.danger ? 'var(--danger-soft)' : 'var(--surface-3)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
            >
              {item.icon && <Icon name={item.icon} size={14} />}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
                <span>{item.label}</span>
                {item.hint && <span style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{item.hint}</span>}
              </div>
              {item.shortcut && <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{item.shortcut}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
