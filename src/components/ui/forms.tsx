'use client'

import { FocusEvent, useEffect, useRef, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  icon?: IconName
  prefix?: ReactNode
  suffix?: ReactNode
  full?: boolean
}

export function Input({ label, hint, error, icon, prefix, suffix, type = 'text', full = true, ...rest }: InputProps) {
  return (
    <label style={{ display: 'block', width: full ? '100%' : undefined }}>
      {label && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>{label}</div>}
      <div
        style={{
          display: 'flex', alignItems: 'center',
          background: 'var(--surface)',
          border: `1px solid ${error ? 'var(--danger)' : 'var(--border-strong)'}`,
          borderRadius: 'var(--radius-sm)',
          padding: '0 10px',
          height: 34,
          transition: 'all 120ms',
        }}
        onFocusCapture={(e) => { e.currentTarget.style.borderColor = 'var(--primary)' }}
        onBlurCapture={(e) => { e.currentTarget.style.borderColor = error ? 'var(--danger)' : 'var(--border-strong)' }}
      >
        {icon && <Icon name={icon} size={14} style={{ color: 'var(--text-subtle)', marginRight: 6 }} />}
        {prefix && <span style={{ color: 'var(--text-subtle)', marginRight: 6, fontSize: 13 }}>{prefix}</span>}
        <input
          type={type}
          style={{
            flex: 1, background: 'transparent', border: 0, outline: 0,
            fontSize: 13, color: 'var(--text)',
          }}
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
  /* v2.5.8 — per-option disabled support. 浏览器原生 <option disabled> 已经
     不显示在下拉选区里 (除非显式开启)。常见用途：站点列表里灰掉"开发中"地区。 */
  disabled?: boolean
}

interface SelectProps {
  label?: ReactNode
  value?: string | number
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void
  options: SelectOption[]
  placeholder?: string
  hint?: ReactNode
  full?: boolean
  disabled?: boolean
}

export function Select({ label, value, onChange, options, placeholder, hint, full = true, disabled }: SelectProps) {
  return (
    <label style={{ display: 'block', width: full ? '100%' : undefined }}>
      {label && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>{label}</div>}
      <div style={{ position: 'relative' }}>
        <select
          value={value}
          onChange={onChange}
          disabled={disabled}
          style={{
            width: '100%',
            height: 34, padding: '0 32px 0 10px',
            background: 'var(--surface)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-sm)',
            fontSize: 13, color: 'var(--text)',
            outline: 0,
            appearance: 'none',
          }}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
        </select>
        <Icon name="chevron-down" size={14} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-subtle)', pointerEvents: 'none' }} />
      </div>
      {hint && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>{hint}</div>}
    </label>
  )
}

interface TextareaProps {
  label?: ReactNode
  value?: string
  onChange?: (e: ChangeEvent<HTMLTextAreaElement>) => void
  onBlur?: (e: FocusEvent<HTMLTextAreaElement>) => void
  placeholder?: string
  rows?: number
  hint?: ReactNode
}

export function Textarea({ label, value, onChange, onBlur, placeholder, rows = 4, hint }: TextareaProps) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
      {label && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>{label}</div>}
      <textarea
        rows={rows}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        style={{
          width: '100%',
          padding: '8px 10px',
          background: 'var(--surface)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-sm)',
          fontSize: 13, color: 'var(--text)',
          outline: 0,
          fontFamily: 'inherit',
          resize: 'vertical',
        }}
        onFocus={(e) => { e.target.style.borderColor = 'var(--primary)' }}
        onBlur={(e) => { e.target.style.borderColor = 'var(--border-strong)'; onBlur?.(e) }}
      />
      {hint && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>{hint}</div>}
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
}

export function Checkbox({ checked, indeterminate, onChange, label, disabled = false }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate }, [indeterminate])
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 13, opacity: disabled ? 0.55 : 1 }}>
      <span style={{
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
        style={{ display: 'none' }}
      />
      {label}
    </label>
  )
}
