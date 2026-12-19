export interface SideSpec {
  def: number
  min: number
  max: number
  rail: number
  gap: number
  mainMin: number
}

export const OVERSHOOT = 8
export const SNAP = 24
export const COLLAPSE_PAST = 60
export const KEY_STEP = 16

export interface SidePref {
  w: number
  collapsed: boolean
}

export function defaultPref(spec: SideSpec): SidePref {
  return { w: spec.def, collapsed: false }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

export function parsePref(raw: string | null | undefined, spec: SideSpec): SidePref {
  if (!raw) return defaultPref(spec)
  try {
    const v: unknown = JSON.parse(raw)
    if (!v || typeof v !== 'object') return defaultPref(spec)
    const o = v as { w?: unknown; c?: unknown }
    const w = typeof o.w === 'number' && Number.isFinite(o.w) ? Math.round(clamp(o.w, spec.min, spec.max)) : spec.def
    return { w, collapsed: o.c === true }
  } catch {
    return defaultPref(spec)
  }
}

export function serializePref(p: SidePref): string {
  return JSON.stringify({ w: Math.round(p.w), c: p.collapsed })
}

export function maxFor(spec: SideSpec, containerW: number | null): number {
  if (containerW === null || !Number.isFinite(containerW)) return spec.max
  return Math.max(spec.def, Math.min(spec.max, Math.floor(containerW - spec.gap - spec.mainMin)))
}

export function shownWidth(p: SidePref, spec: SideSpec, containerW: number | null): number {
  return p.collapsed ? spec.rail : clamp(p.w, spec.min, maxFor(spec, containerW))
}

export function dragWidth(startW: number, dx: number, max: number, spec: SideSpec): number {
  return clamp(startW + dx, spec.rail, max + OVERSHOOT)
}

export type ReleaseZone = 'free' | 'snap' | 'fold'

export function releaseZone(w: number, spec: SideSpec): ReleaseZone {
  if (w < spec.min - COLLAPSE_PAST) return 'fold'
  if (w <= spec.min + SNAP) return 'snap'
  return 'free'
}

export function release(dragW: number, prev: SidePref, spec: SideSpec, max: number): SidePref {
  const z = releaseZone(dragW, spec)
  if (z === 'fold') return { w: prev.w, collapsed: true }
  if (z === 'snap') return { w: spec.min, collapsed: false }
  return { w: Math.round(clamp(dragW, spec.min, max)), collapsed: false }
}

export function doubleClick(p: SidePref, spec: SideSpec): SidePref {
  if (p.collapsed) return { w: spec.def, collapsed: false }
  if (Math.round(p.w) !== spec.def) return { w: spec.def, collapsed: false }
  return { w: spec.def, collapsed: true }
}

export function keyStep(p: SidePref, dir: -1 | 1, spec: SideSpec, max: number): SidePref {
  if (p.collapsed) return dir > 0 ? { w: p.w, collapsed: false } : p
  return { w: clamp(p.w + dir * KEY_STEP, spec.min, max), collapsed: false }
}

export function contentAlpha(w: number, spec: SideSpec): number {
  if (w >= spec.min) return 1
  const foldAt = spec.min - COLLAPSE_PAST
  if (w >= foldAt) return 0.5 + 0.5 * ((w - foldAt) / COLLAPSE_PAST)
  const span = foldAt - spec.rail
  return span <= 0 ? 0 : clamp(0.5 * ((w - spec.rail) / span), 0, 0.5)
}

export const APP_SIDEBAR: SideSpec = { def: 232, min: 184, max: 360, rail: 64, gap: 0, mainMin: 900 }
