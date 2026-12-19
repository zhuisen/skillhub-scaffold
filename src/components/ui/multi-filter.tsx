'use client'

import type { ReactNode } from 'react'
import { Icon } from '@/components/icons'
import type { DropdownItem } from './overlay'

export function FilterCheck({ on }: { on: boolean }): ReactNode {
  return (
    <span aria-hidden style={{
      width: 14, height: 14, flex: 'none', borderRadius: 3, display: 'inline-grid', placeItems: 'center',
      border: `1px solid ${on ? 'var(--primary)' : 'var(--border-strong)'}`, background: on ? 'var(--primary)' : 'var(--surface)', color: 'var(--surface)',
    }}>
      {on && <Icon name="check" size={11} />}
    </span>
  )
}

const row = (on: boolean, label: ReactNode): ReactNode => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
    <FilterCheck on={on} />{label}
  </span>
)

export interface MultiOption<T> {
  value: T
  label: ReactNode
  filterText: string
  hint?: ReactNode
  shortcut?: ReactNode
  group?: string
}

export function multiFilterItems<T>({ value, options, onChange, allLabel, allHint }: {
  value: readonly T[]; options: readonly MultiOption<T>[]; onChange: (next: T[]) => void; allLabel: string; allHint?: ReactNode
}): DropdownItem[] {
  const on = new Set(value)
  const ordered = (s: Set<T>): T[] => {
    const known = options.map((o) => o.value).filter((v) => s.has(v))
    return [...known, ...value.filter((v) => s.has(v) && !known.includes(v))]
  }
  const flip = (v: T): void => {
    const s = new Set(on)
    if (s.has(v)) s.delete(v)
    else s.add(v)
    onChange(ordered(s))
  }
  return [
    { label: row(value.length === 0, allLabel), filterText: allLabel, hint: allHint, onClick: () => onChange([]), keepOpen: true },
    { divider: true },
    ...options.flatMap((o, i): DropdownItem[] => [
      ...(o.group && o.group !== options[i - 1]?.group ? [{ label: o.group, disabled: true }] : []),
      {
        label: row(on.has(o.value), o.label),
        filterText: o.filterText,
        hint: o.hint,
        shortcut: o.shortcut,
        onClick: () => flip(o.value),
        onOnly: () => onChange([o.value]),
        keepOpen: true,
      },
    ]),
  ]
}

export function MultiFilterButton({ on, label, ariaLabel, block }: { on: boolean; label: ReactNode; ariaLabel: string; block?: boolean }): ReactNode {
  return (
    <button type="button" aria-label={ariaLabel} style={{
      width: block ? '100%' : undefined, height: 34, padding: '0 10px', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', cursor: 'pointer', fontSize: 13,
      border: `1px solid ${on ? 'var(--primary)' : 'var(--border-strong)'}`, borderRadius: 'var(--radius-sm)', background: on ? 'var(--primary-soft)' : 'var(--surface)', color: on ? 'var(--primary)' : 'var(--text-muted)',
    }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>{label}</span>
      <span style={{ marginLeft: 'auto', display: 'inline-flex', color: 'var(--text-subtle)' }}><Icon name="chevron-down" size={13} /></span>
    </button>
  )
}
