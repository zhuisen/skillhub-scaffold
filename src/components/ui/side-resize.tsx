'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { reducedMotion } from '@/lib/spring'
import {
  contentAlpha, defaultPref, doubleClick, dragWidth, keyStep, maxFor, release, releaseZone, shownWidth,
  type ReleaseZone, type SidePref, type SideSpec,
} from '@/lib/layout/side-resize'

export const SIDE_RESIZE_CSS = `
.rs-edge{position:absolute;top:0;bottom:0;width:10px;cursor:col-resize;z-index:5;touch-action:none;outline:none}
.rs-edge::after{content:"";position:absolute;left:4px;top:0;bottom:0;width:2px;border-radius:1px;background:transparent;transition:background .15s}
.rs-edge:hover::after,.rs-edge[data-drag]::after,.rs-edge:focus-visible::after{background:var(--primary)}
.rs-line{position:absolute;top:0;bottom:0;width:0;z-index:4;pointer-events:none;border-left:1px dashed var(--primary);transition:opacity .15s,border-color .15s}
.rs-line::after{content:"";position:absolute;top:0;bottom:0;left:-2px;width:3px;border-radius:2px;background:var(--primary);box-shadow:0 0 0 3px color-mix(in oklch,var(--primary) 18%,transparent);opacity:0;transform:scaleX(.3);transition:opacity .15s cubic-bezier(.23,1,.32,1),transform .2s cubic-bezier(.23,1,.32,1)}
.rs-line[data-zone="snap"]{border-left-color:transparent}
.rs-line[data-zone="snap"]::after{opacity:1;transform:none}
.rs-line[data-zone="fold"]{opacity:.4}
.rs-line[data-after]{animation:rs-glow .45s .2s cubic-bezier(.23,1,.32,1) forwards}
@keyframes rs-glow{to{opacity:0}}
html[data-side-dragging],html[data-side-dragging] *{cursor:col-resize !important;user-select:none !important}
@media (prefers-reduced-motion: reduce){.rs-line::after{transition:none}}
`

export const SNAP_TRANSITION = '.4s cubic-bezier(.34,1.2,.64,1)'
export const FOLD_TRANSITION = '.28s cubic-bezier(.645,.045,.355,1)'

export interface SideResize {
  spec: SideSpec
  pref: SidePref
  width: number
  max: number
  dragging: boolean
  zone: ReleaseZone | null
  alpha: number
  narrow: boolean
  collapsed: boolean
  anim: 'snap' | 'fold' | null
  glow: number
  commit: (next: SidePref, how?: 'snap' | 'fold') => void
  edge: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerMove: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: () => void
    onPointerCancel: () => void
    onLostPointerCapture: () => void
    onDoubleClick: () => void
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
  }
}

export function useSideResize({ spec, containerW, load, save, loadKey }: {
  spec: SideSpec
  containerW: number | null
  load: () => SidePref
  save: (p: SidePref) => void
  loadKey: string | number | null
}): SideResize {
  const [pref, setPref] = useState<SidePref>(() => defaultPref(spec))
  const [dragW, setDragW] = useState<number | null>(null)
  const [anim, setAnim] = useState<'snap' | 'fold' | null>(null)
  const [glow, setGlow] = useState(0)
  const drag = useRef<{ x0: number; w0: number; w: number; moved: boolean } | null>(null)
  const loadRef = useRef(load)
  useLayoutEffect(() => { loadRef.current = load })
  useLayoutEffect(() => { setAnim(null); setPref(loadRef.current()) }, [loadKey])
  useEffect(() => {
    if (!glow) return
    const t = window.setTimeout(() => setGlow(0), 700)
    return () => window.clearTimeout(t)
  }, [glow])

  const max = maxFor(spec, containerW)
  const shown = shownWidth(pref, spec, containerW)
  const width = dragW ?? shown
  const dragging = dragW !== null

  const commit = (next: SidePref, how: 'snap' | 'fold' = 'fold') => {
    setAnim(reducedMotion() ? null : how)
    setPref(next)
    save(next)
  }
  const stopDrag = () => {
    drag.current = null
    setDragW(null)
    delete document.documentElement.dataset.sideDragging
  }
  const up = () => {
    const d = drag.current
    if (!d) return
    if (d.moved) {
      const next = release(d.w, pref, spec, max)
      commit(next, next.collapsed ? 'fold' : 'snap')
      if (releaseZone(d.w, spec) === 'snap' && !reducedMotion()) setGlow(Date.now())
    }
    stopDrag()
  }
  const edge: SideResize['edge'] = {
    onPointerDown: (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { x0: e.clientX, w0: shown, w: shown, moved: false }
      document.documentElement.dataset.sideDragging = ''
    },
    onPointerMove: (e) => {
      const d = drag.current
      if (!d) return
      const dx = e.clientX - d.x0
      if (!d.moved && Math.abs(dx) < 3) return
      d.moved = true
      d.w = dragWidth(d.w0, dx, max, spec)
      setDragW(d.w)
    },
    onPointerUp: up,
    onPointerCancel: stopDrag,
    onLostPointerCapture: () => { if (drag.current) up() },
    onDoubleClick: () => commit(doubleClick({ ...pref, w: pref.collapsed ? pref.w : shown }, spec)),
    onKeyDown: (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        commit(keyStep({ ...pref, w: shown === spec.rail ? pref.w : shown }, e.key === 'ArrowLeft' ? -1 : 1, spec, max))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        commit({ ...pref, collapsed: !pref.collapsed })
      }
    },
  }

  return {
    spec, pref, width, max, dragging,
    zone: dragging ? releaseZone(width, spec) : null,
    alpha: dragging ? contentAlpha(width, spec) : pref.collapsed ? 0 : 1,
    narrow: width < spec.min,
    collapsed: pref.collapsed && !dragging,
    anim: dragging ? null : anim,
    glow, commit, edge,
  }
}

export function sideTransition(s: SideResize, prop: string): string | undefined {
  if (!s.anim) return undefined
  return `${prop} ${s.anim === 'snap' ? SNAP_TRANSITION : FOLD_TRANSITION}`
}

export function SideEdge({ s, className, style, label = '拖动调整侧栏宽度，双击复位' }: { s: SideResize; className?: string; style?: CSSProperties; label?: string }) {
  return (
    <span role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      aria-valuemin={s.spec.min} aria-valuemax={s.max} aria-valuenow={Math.round(s.width)}
      className={className ? `rs-edge ${className}` : 'rs-edge'} data-drag={s.dragging ? '' : undefined} style={style} {...s.edge} />
  )
}

export function SideLine({ s, style }: { s: SideResize; style?: CSSProperties }) {
  if (!s.dragging && s.glow === 0) return null
  return (
    <i key={s.dragging ? 'drag' : `after${s.glow}`} aria-hidden="true" className="rs-line" data-zone={s.zone ?? 'snap'} data-after={s.dragging ? undefined : ''} style={style} />
  )
}
