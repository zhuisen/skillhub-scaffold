import type { CSSProperties, ReactNode } from 'react'

export function splitNumUnit(text: string): { num: string; unit: string } | null {
  const m = /^(-?\d[\d.,]*) (\D.*)$/.exec(text)
  return m ? { num: m[1], unit: m[2] } : null
}

export function NumUnit({ text, monoClass = 'mono', numStyle }: { text: string; monoClass?: string; numStyle?: CSSProperties }): ReactNode {
  const p = splitNumUnit(text)
  if (!p) return <span className={monoClass} style={numStyle}>{text}</span>
  return (
    <span style={{ fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap' }}>
      <span className={monoClass} style={numStyle}>{p.num}</span> {p.unit}
    </span>
  )
}
