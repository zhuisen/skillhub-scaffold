'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from '@/components/icons'
import { LoadingLines } from '@/components/ui/loading'
import { pushEsc } from '@/lib/esc-stack'
import { fuzzyMatch } from '@/lib/fuzzy-match'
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
  headerActions?: ReactNode
}

export function Modal({ open, onClose, title, subtitle, children, footer, width = 480, align = 'top', headerActions }: ModalProps) {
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
          {headerActions || onClose ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 'none' }}>
              {headerActions}
              {onClose && <IconButton icon="x" onClick={onClose} />}
            </div>
          ) : null}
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
  badge?: ReactNode
  hint?: ReactNode
  shortcut?: ReactNode
  onClick?: () => void
  danger?: boolean
  divider?: boolean
  disabled?: boolean
  filterText?: string
  keepOpen?: boolean
  onOnly?: () => void
}

export const MULTI_LEAVE_MS = 400

interface DropdownProps {
  trigger: ReactNode
  items: DropdownItem[]
  align?: 'left' | 'right'
  block?: boolean
  maxHeight?: number
  search?: string
  loading?: boolean
  extra?: (q: string) => DropdownItem[]
}

export function filterDropdownItems(items: readonly DropdownItem[], q: string): DropdownItem[] {
  if (!q.trim()) return [...items]
  const hit = (it: DropdownItem) => it.filterText === undefined || fuzzyMatch(q, it.filterText)
  const out: DropdownItem[] = []
  let head: DropdownItem | null = null
  for (const it of items) {
    if (it.divider) continue
    if (it.disabled) { head = it; continue }
    if (!hit(it)) continue
    if (head) { out.push(head); head = null }
    out.push(it)
  }
  return out
}

export function Dropdown({ trigger, items, align = 'right', block, maxHeight, search, loading = false, extra }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hov, setHov] = useState(-1)
  useEffect(() => { if (!open) { setQ(''); setHov(-1) } }, [open])
  const multi = items.some((it) => it.keepOpen)
  const leaveT = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stay = () => { if (leaveT.current) { clearTimeout(leaveT.current); leaveT.current = null } }
  const leave = (e: React.PointerEvent) => {
    if (!multi || !open || e.pointerType === 'touch') return
    stay()
    leaveT.current = setTimeout(() => { leaveT.current = null; setOpen(false) }, MULTI_LEAVE_MS)
  }
  useEffect(() => { if (!open) stay() }, [open])
  useEffect(() => stay, [])
  const shown = [...(search ? filterDropdownItems(items, q) : items), ...(extra ? extra(q) : [])]
  const ref = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const placed = pos !== null
  useEffect(() => { if (open && placed && search) input.current?.focus({ preventScroll: true }) }, [open, placed, search])
  const closeByKey = () => {
    if (menu.current?.contains(document.activeElement)) ref.current?.querySelector<HTMLElement>('button, [tabindex]')?.focus({ preventScroll: true })
    setOpen(false)
  }
  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    const place = () => {
      const t = ref.current?.getBoundingClientRect()
      if (!t) return
      if (t.bottom < 0 || t.top > window.innerHeight) { setOpen(false); return }
      const h = Math.min(menu.current?.scrollHeight ?? 0, maxHeight ?? Infinity)
      const below = t.bottom + 4
      const roomBelow = window.innerHeight - 8 - below
      const roomAbove = t.top - 4 - 8
      const up = h > roomBelow && (h <= roomAbove || roomAbove > roomBelow)
      const cap = h > (up ? roomAbove : roomBelow) ? Math.max(120, up ? roomAbove : roomBelow) : undefined
      const top = up ? Math.max(8, t.top - 4 - Math.min(h, cap ?? h)) : below
      const side = align === 'right' ? { right: Math.max(8, window.innerWidth - t.right) } : { left: Math.max(8, t.left) }
      setPos({ top, ...side, ...(cap ? { maxHeight: cap, overflowY: 'auto' as const } : null) })
    }
    place()
    const inside = (t: EventTarget | null) => t instanceof Node && Boolean(ref.current?.contains(t) || menu.current?.contains(t))
    const down = (e: MouseEvent) => { if (!inside(e.target)) setOpen(false) }
    const offEsc = pushEsc(closeByKey)
    document.addEventListener('mousedown', down)
    document.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('mousedown', down)
      offEsc()
      document.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, align, q, maxHeight])
  return (
    <div ref={ref} onPointerEnter={stay} onPointerLeave={leave} style={{ position: 'relative', display: block ? 'block' : 'inline-block' }}>
      <span onClick={() => setOpen((o) => !o)} style={block ? { display: 'block' } : undefined}>{trigger}</span>
      {open && createPortal(
        <div ref={menu} className="slide-up" onPointerEnter={stay} onPointerLeave={leave} style={{
          position: 'fixed',
          ...(pos ?? { top: 0, left: 0, visibility: 'hidden' }),
          minWidth: 180,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          boxShadow: 'var(--shadow-lg)',
          padding: 4,
          zIndex: 1100,
          ...(maxHeight ? { maxHeight, overflowY: 'auto' as const } : null),
          ...(pos?.maxHeight !== undefined ? { maxHeight: pos.maxHeight } : null),
        }}>
          {search && (
            <div style={{ position: 'sticky', top: -4, margin: '-4px -4px 4px', padding: 6, background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={search} aria-label={search}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (!q.trim()) return
                  const first = shown.find((it) => !it.divider && !it.disabled && it.filterText !== undefined && it.onClick)
                  if (first) { first.onClick?.(); closeByKey() }
                }}
                style={{ width: '100%', height: 28, padding: '0 8px', fontSize: 12.5, border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-sm)', background: 'var(--surface)', color: 'var(--text)' }} />
            </div>
          )}
          {loading && <LoadingLines rows={3} pad="6px 10px" />}
          {!loading && search && q.trim() && !shown.some((it) => !it.disabled) && <div style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-subtle)' }}>没有匹配的</div>}
          {!loading && shown.map((item, i) => item.divider ? (
            <div key={i} style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
          ) : item.disabled ? (
            <div key={i} style={{ padding: '6px 10px', fontSize: 10.5, fontWeight: 600, letterSpacing: '0.04em', color: 'var(--text-subtle)', textTransform: 'uppercase' }}>{item.label}</div>
          ) : (
            <button
              key={i}
              type="button"
              onClick={() => { item.onClick?.(); if (!item.keepOpen) setOpen(false) }}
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
              onMouseEnter={(e) => { e.currentTarget.style.background = item.danger ? 'var(--danger-soft)' : 'var(--surface-3)'; setHov(i) }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; setHov((h) => (h === i ? -1 : h)) }}
            >
              {item.icon && <Icon name={item.icon} size={14} />}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
                {item.badge ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{item.label}{item.badge}</span> : <span>{item.label}</span>}
                {item.hint && <span style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{item.hint}</span>}
              </div>
              {item.onOnly && (
                <span role="button" tabIndex={-1} aria-label="只看这一项"
                  onClick={(e) => { e.stopPropagation(); item.onOnly?.(); setOpen(false) }}
                  style={{ visibility: hov === i ? 'visible' : 'hidden', flex: 'none', whiteSpace: 'nowrap', padding: '1px 8px', borderRadius: 10, fontSize: 11.5, fontWeight: 600, color: 'var(--primary)', background: 'var(--primary-soft)', cursor: 'pointer' }}>只看</span>
              )}
              {item.shortcut && <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{item.shortcut}</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}
