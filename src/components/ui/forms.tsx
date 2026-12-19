'use client'

import { FocusEvent, useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Dropdown, type DropdownItem } from './overlay'
import { useAutoGrow, GROW_LINE, GROW_PAD_Y, type AutoGrow } from './use-auto-grow'

const SELECT_MENU_MAX_H = 320

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  icon?: IconName
  prefix?: ReactNode
  suffix?: ReactNode
  full?: boolean
  invalid?: boolean
  inputStyle?: CSSProperties
}

export function Input({ label, hint, error, icon, prefix, suffix, type = 'text', full = true, invalid = false, inputStyle, ...rest }: InputProps) {
  const bad = Boolean(error) || invalid
  return (
    <label style={{ display: 'block', width: full ? '100%' : undefined }}>
      {label && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>{label}</div>}
      <div
        style={{
          display: 'flex', alignItems: 'center',
          background: 'var(--surface)',
          border: `1px solid ${bad ? 'var(--danger)' : 'var(--border-strong)'}`,
          borderRadius: 'var(--radius-sm)',
          padding: '0 10px',
          height: 34,
          transition: 'all 120ms',
        }}
        onFocusCapture={(e) => { e.currentTarget.style.borderColor = 'var(--primary)' }}
        onBlurCapture={(e) => { e.currentTarget.style.borderColor = bad ? 'var(--danger)' : 'var(--border-strong)' }}
      >
        {icon && <Icon name={icon} size={14} style={{ color: 'var(--text-subtle)', marginRight: 6 }} />}
        {prefix && <span style={{ color: 'var(--text-subtle)', marginRight: 6, fontSize: 13 }}>{prefix}</span>}
        <input
          type={type}
          style={{ flex: 1, background: 'transparent', border: 0, outline: 0, fontSize: 13, color: 'var(--text)', minWidth: 0, ...inputStyle }}
          {...rest}
        />
        {suffix && <span style={{ color: 'var(--text-subtle)', marginLeft: 6, fontSize: 13 }}>{suffix}</span>}
      </div>
      {hint && !error && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>{hint}</div>}
      {error && <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 4 }}>{error}</div>}
    </label>
  )
}

interface SelectOption {
  value: string | number
  label: string
  disabled?: boolean
}

export interface SelectChange { target: { value: string } }

interface SelectProps {
  label?: ReactNode
  value?: string | number
  onChange?: (e: SelectChange) => void
  options: SelectOption[]
  sections?: Array<{ label: string; options: SelectOption[] }>
  placeholder?: string
  hint?: ReactNode
  full?: boolean
  disabled?: boolean
  ariaLabel?: string
  triggerClassName?: string
  triggerStyle?: CSSProperties
}

export function Select({ label, value, onChange, options, sections, placeholder, hint, full = true, disabled, ariaLabel, triggerClassName, triggerStyle }: SelectProps) {
  const btn = useRef<HTMLButtonElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = btn.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setW(el.offsetWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const groups = sections ?? [{ label: '', options }]
  const all = groups.flatMap((s) => s.options)
  const cur = all.find((o) => String(o.value) === String(value ?? ''))
  const shown = cur ?? (placeholder ? undefined : all.find((o) => !o.disabled))
  const pick = (v: string) => onChange?.({ target: { value: v } })
  const check = <Icon name="check" size={14} />
  const noCheck = <span style={{ display: 'inline-block', width: 14 }} />
  const minWidth = w > 0 ? Math.max(0, w - 50) : undefined
  const text = (s: string, muted?: boolean) => <span style={{ display: 'block', minWidth, color: muted ? 'var(--text-subtle)' : undefined }}>{s}</span>
  const item = (o: SelectOption): DropdownItem => ({
    label: text(o.label, o.disabled),
    filterText: o.label,
    shortcut: shown && String(o.value) === String(shown.value) ? check : noCheck,
    onClick: o.disabled ? undefined : () => pick(String(o.value)),
  })
  const items: DropdownItem[] = [
    ...(placeholder ? [{ label: text(placeholder), filterText: placeholder, shortcut: shown ? noCheck : check, onClick: () => pick('') }] : []),
    ...groups.flatMap((s) => [...(s.label ? [{ label: s.label, disabled: true }] : []), ...s.options.map(item)]),
  ]
  const trigger = (
    <button ref={btn} type="button" disabled={disabled} aria-label={ariaLabel} aria-haspopup="listbox" className={triggerClassName}
      style={{
        display: 'flex', alignItems: 'center', gap: 6, width: '100%', textAlign: 'left', color: 'var(--text)',
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1,
        ...(triggerClassName ? null : {
          height: 34, padding: '0 10px', background: 'var(--surface)', border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-sm)', fontSize: 13,
        }),
        ...triggerStyle,
      }}>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: shown ? undefined : 'var(--text-subtle)' }}>
        {shown ? shown.label : placeholder}
      </span>
      <Icon name="chevron-down" size={triggerClassName || triggerStyle ? 12 : 14} style={{ color: 'var(--text-subtle)', flexShrink: 0 }} />
    </button>
  )
  return (
    <div style={{ display: 'block', width: full ? '100%' : undefined }}>
      {label && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>{label}</div>}
      {disabled ? trigger : <Dropdown align="left" block maxHeight={SELECT_MENU_MAX_H} search="输入筛选" trigger={trigger} items={items} />}
      {hint && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>{hint}</div>}
    </div>
  )
}

interface TextareaProps {
  label?: ReactNode
  value?: string
  onChange?: (e: ChangeEvent<HTMLTextAreaElement>) => void
  onBlur?: (e: FocusEvent<HTMLTextAreaElement>) => void
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  placeholder?: string
  rows?: number
  maxLength?: number
  hint?: ReactNode
  error?: ReactNode
  invalid?: boolean
  autoGrow?: AutoGrow
}

export function Textarea({ label, value, onChange, onBlur, onKeyDown, placeholder, rows = 4, maxLength, hint, error, invalid, autoGrow }: TextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const maxRows = autoGrow?.maxRows
  useAutoGrow(ref, value, autoGrow)
  const red = !!error || !!invalid
  return (
    <label style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
      {label && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>{label}</div>}
      <textarea
        ref={ref}
        rows={maxRows ? 1 : rows}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        maxLength={maxLength}
        placeholder={placeholder}
        style={{
          width: '100%',
          padding: maxRows ? `${GROW_PAD_Y}px 10px` : '8px 10px',
          lineHeight: maxRows ? `${GROW_LINE}px` : undefined,
          background: 'var(--surface)',
          border: `1px solid ${red ? 'var(--danger)' : 'var(--border-strong)'}`,
          borderRadius: 'var(--radius-sm)',
          fontSize: 13, color: 'var(--text)',
          outline: 0,
          fontFamily: 'inherit',
          resize: maxRows ? 'none' : 'vertical',
        }}
        onFocus={(e) => { e.target.style.borderColor = 'var(--primary)' }}
        onBlur={(e) => { e.target.style.borderColor = red ? 'var(--danger)' : 'var(--border-strong)'; onBlur?.(e) }}
      />
      {hint && !error && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>{hint}</div>}
      {error && <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 4 }}>{error}</div>}
    </label>
  )
}

interface SwitchProps {
  checked?: boolean
  onChange?: (next: boolean) => void
  label?: ReactNode
  disabled?: boolean
}

export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 13, opacity: disabled ? 0.5 : 1 }}>
      <span
        onClick={() => !disabled && onChange?.(!checked)}
        style={{
          width: 32, height: 18,
          background: checked ? 'var(--primary)' : 'var(--surface-3)',
          borderRadius: 999,
          position: 'relative',
          transition: 'background 150ms',
          flexShrink: 0,
        }}
      >
        <span style={{
          position: 'absolute', top: 2, left: checked ? 16 : 2,
          width: 14, height: 14,
          background: '#fff',
          borderRadius: '50%',
          boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
          transition: 'left 150ms',
        }} />
      </span>
      {label}
    </label>
  )
}

interface CheckboxProps {
  checked?: boolean
  indeterminate?: boolean
  onChange?: (next: boolean) => void
  label?: ReactNode
  disabled?: boolean
  ariaLabel?: string
}

const CBX_INPUT: CSSProperties = { position: 'absolute', opacity: 0, width: 1, height: 1, margin: 0, pointerEvents: 'none' }

export function Checkbox({ checked, indeterminate, onChange, label, disabled = false, ariaLabel }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate }, [indeterminate])
  return (
    <label className="ui-cbx" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 8, cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 13, opacity: disabled ? 0.55 : 1 }}>
      <span className="ui-cbx-box" style={{
        width: 16, height: 16,
        border: `1.5px solid ${checked || indeterminate ? 'var(--primary)' : 'var(--border-strong)'}`,
        background: (checked || indeterminate) ? 'var(--primary)' : 'transparent',
        borderRadius: 'var(--radius-xs)',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        color: '#fff',
        flexShrink: 0,
        transition: 'all 120ms',
      }}>
        {indeterminate ? <span style={{ width: 8, height: 2, background: '#fff' }} /> : checked && <Icon name="check" size={10} strokeWidth={3} />}
      </span>
      <input
        ref={ref}
        type="checkbox"
        checked={!!checked}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.checked)}
        aria-label={ariaLabel}
        style={CBX_INPUT}
      />
      {label}
    </label>
  )
}
