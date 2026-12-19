'use client'

import { useEffect, useRef } from 'react'
import { DotField, inClear, type DrawDot, type Rect } from '@/lib/auth/dot-grid'

const BUCKETS = 10
const CLEAR_PAD = 20
const CLEAR_SEL = '[data-dots-clear]'
const NO_SHOCK_SEL = '[data-dots-clear], a, button, input, label, textarea'

type Rgb = [number, number, number]

function toRgb(probe: CanvasRenderingContext2D, css: string, fallback: Rgb): Rgb {
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = `rgb(${fallback.join(',')})`
  probe.fillStyle = css.trim() || probe.fillStyle
  probe.fillRect(0, 0, 1, 1)
  const d = probe.getImageData(0, 0, 1, 1).data
  return [d[0], d[1], d[2]]
}

export function DotGrid(): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const host = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    const probeCanvas = document.createElement('canvas')
    probeCanvas.width = probeCanvas.height = 1
    const probe = probeCanvas.getContext('2d', { willReadFrequently: true })
    if (!canvas || !host || !ctx || !probe) return

    const field = new DotField()
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    field.reduced = motion.matches
    let clear: Rect[] = []
    let fills: string[] = []
    let raf = 0
    let last = 0

    const readColors = () => {
      const cs = getComputedStyle(host)
      const a = toRgb(probe, cs.getPropertyValue('--border-strong'), [214, 218, 226])
      const b = toRgb(probe, cs.getPropertyValue('--primary'), [37, 84, 214])
      fills = Array.from({ length: BUCKETS + 1 }, (_, i) => `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * i / BUCKETS)).join(',')})`)
    }

    const measureClear = () => {
      const hr = host.getBoundingClientRect()
      clear = Array.from(host.querySelectorAll(CLEAR_SEL), (el) => {
        const r = el.getBoundingClientRect()
        return { x: r.left - hr.left, y: r.top - hr.top, w: r.width, h: r.height }
      })
    }

    const render = () => {
      ctx.clearRect(0, 0, field.w, field.h)
      const paths = Array.from({ length: BUCKETS + 1 }, () => new Path2D())
      const trails: number[] = []
      field.forEachDot((d: DrawDot) => {
        if (inClear(d.x, d.y, d.r + Math.max(Math.abs(d.dx), Math.abs(d.dy)), clear, CLEAR_PAD)) return
        const bi = Math.min(BUCKETS, Math.round(Math.min(1, d.glow * 1.2) * BUCKETS))
        if (d.dx || d.dy) trails.push(bi, d.x, d.y, d.dx, d.dy, d.r)
        else { paths[bi].moveTo(d.x + d.r, d.y); paths[bi].arc(d.x, d.y, d.r, 0, Math.PI * 2) }
      })
      for (let b = 0; b <= BUCKETS; b++) { ctx.fillStyle = fills[b]; ctx.fill(paths[b]) }
      ctx.lineCap = 'round'
      for (let i = 0; i < trails.length; i += 6) {
        ctx.strokeStyle = fills[trails[i]]
        ctx.lineWidth = trails[i + 5] * 2
        ctx.beginPath()
        ctx.moveTo(trails[i + 1] - trails[i + 3], trails[i + 2] - trails[i + 4])
        ctx.lineTo(trails[i + 1] + trails[i + 3], trails[i + 2] + trails[i + 4])
        ctx.stroke()
      }
    }

    const frame = (now: number) => {
      raf = 0
      if (document.hidden) return
      const dt = Math.min(0.05, (now - last) / 1000 || 0)
      last = now
      field.step(dt)
      render()
      if (!field.settled()) raf = requestAnimationFrame(frame)
    }
    const wake = () => {
      if (raf || document.hidden || field.reduced) return
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }

    const build = () => {
      const r = host.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      field.resize(r.width, r.height)
      canvas.width = Math.round(field.w * dpr)
      canvas.height = Math.round(field.h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      measureClear()
      render()
      wake()
    }

    const local = (e: PointerEvent): [number, number] => {
      const r = host.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    const onMove = (e: PointerEvent) => { if (field.reduced) return; const [x, y] = local(e); field.pointer(x, y, e.timeStamp); wake() }
    const onDown = (e: PointerEvent) => { if (field.reduced || (e.target instanceof Element && e.target.closest(NO_SHOCK_SEL))) return; const [x, y] = local(e); if (field.shock(x, y)) wake() }
    const onLeave = () => { field.leave(); wake() }
    const onOut = (e: PointerEvent) => { if (!e.relatedTarget) onLeave() }
    const onVisible = () => { if (!document.hidden) wake() }
    const onMotion = () => { field.reduced = motion.matches; build() }

    readColors()
    build()
    field.startIntro()
    wake()

    const ro = new ResizeObserver(() => build())
    ro.observe(host)
    host.querySelectorAll(CLEAR_SEL).forEach((el) => ro.observe(el))
    const mo = new MutationObserver(() => { readColors(); render() })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointerout', onOut)
    window.addEventListener('blur', onLeave)
    document.addEventListener('visibilitychange', onVisible)
    motion.addEventListener('change', onMotion)
    return () => {
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      mo.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerout', onOut)
      window.removeEventListener('blur', onLeave)
      document.removeEventListener('visibilitychange', onVisible)
      motion.removeEventListener('change', onMotion)
    }
  }, [])

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: -1, pointerEvents: 'none' }}
    />
  )
}
