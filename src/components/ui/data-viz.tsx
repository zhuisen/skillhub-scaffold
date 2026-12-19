import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Card } from './card'

type Accent = 'primary' | 'info' | 'success' | 'warning' | 'danger' | 'teal'

const ACCENT: Record<Accent, string> = {
  primary: 'var(--primary)',
  info: 'var(--info)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  teal: 'var(--accent-teal)',
}

interface KpiTileProps {
  label: ReactNode
  value: ReactNode
  unit?: ReactNode
  change?: number
  icon?: IconName
  accent?: Accent
  sparkline?: number[]
}

export function KpiTile({ label, value, unit, change, icon, accent = 'primary', sparkline }: KpiTileProps) {
  const palette = ACCENT[accent]
  return (
    <Card padded style={{ position: 'relative', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginTop: 8 }}>
            <span className="mono" style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>{value}</span>
            {unit && <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{unit}</span>}
          </div>
        </div>
        {icon && (
          <div style={{
            width: 32, height: 32, borderRadius: 'var(--radius-sm)',
            background: `color-mix(in oklch, ${palette} 12%, transparent)`,
            color: palette,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Icon name={icon} size={16} />
          </div>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
        {change != null ? (
          <span style={{ fontSize: 11.5, color: change >= 0 ? 'var(--success)' : 'var(--danger)', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            <Icon name={change >= 0 ? 'arrow-up' : 'arrow-down'} size={11} strokeWidth={2.5} />
            {Math.abs(change).toFixed(1)}%
            <span style={{ color: 'var(--text-subtle)', marginLeft: 2 }}>vs 7天前</span>
          </span>
        ) : <span />}
        {sparkline && <Sparkline data={sparkline} color={palette} width={70} height={20} />}
      </div>
    </Card>
  )
}

interface SparklineProps {
  data: number[]
  width?: number
  height?: number
  color?: string
  area?: boolean
  strokeWidth?: number
}

export function Sparkline({ data, width = 60, height = 18, color = 'var(--primary)', area = true, strokeWidth = 1.5 }: SparklineProps) {
  if (!data || data.length < 2) return null
  const min = Math.min(...data), max = Math.max(...data)
  const r = max - min || 1
  const pts = data.map((v, i) => [i / (data.length - 1) * width, height - ((v - min) / r) * (height - 2) - 1])
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const areaPath = `${path} L${width},${height} L0,${height} Z`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {area && <path d={areaPath} fill={color} opacity={0.12} />}
      <path d={path} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

interface MiniBarsProps {
  data: number[]
  width?: number
  height?: number
  color?: string
  gap?: number
}

export function MiniBars({ data, width = 80, height = 22, color = 'var(--primary)', gap = 2 }: MiniBarsProps) {
  if (!data || !data.length) return null
  const max = Math.max(...data) || 1
  const bw = (width - gap * (data.length - 1)) / data.length
  return (
    <svg width={width} height={height}>
      {data.map((v, i) => {
        const h = Math.max(2, (v / max) * height)
        return <rect key={i} x={i * (bw + gap)} y={height - h} width={bw} height={h} rx={1} fill={color} opacity={0.85} />
      })}
    </svg>
  )
}

interface ProgressProps {
  value: number
  max?: number
  color?: string
  height?: number
  showLabel?: boolean
  animated?: boolean
}

export function Progress({ value, max = 1, color = 'var(--primary)', height = 4, showLabel = false, animated }: ProgressProps) {
  const pct = Math.max(0, Math.min(1, value / max))
  return (
    <div style={{ width: '100%' }}>
      <div style={{
        width: '100%', height,
        background: 'var(--surface-3)',
        borderRadius: 999, overflow: 'hidden',
      }}>
        <div style={{
          width: `${pct * 100}%`, height: '100%',
          background: animated
            ? `linear-gradient(90deg, ${color}, ${color}, color-mix(in oklch, ${color} 60%, white))`
            : color,
          backgroundSize: animated ? '200% 100%' : undefined,
          animation: animated ? 'shimmer 1.6s linear infinite' : undefined,
          borderRadius: 999,
          transition: 'width 250ms ease',
        }} />
      </div>
      {showLabel && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{(pct * 100).toFixed(1)}%</div>}
    </div>
  )
}
