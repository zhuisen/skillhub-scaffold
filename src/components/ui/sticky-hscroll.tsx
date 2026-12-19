'use client'

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

const BAR: CSSProperties = {
  position: 'sticky', bottom: 16, zIndex: 8, overflowX: 'scroll', overflowY: 'hidden', height: 18, boxSizing: 'border-box',
  background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 9, boxShadow: '0 4px 14px oklch(0.22 0.02 260 / .12)',
}

export function StickyHScroll({ target }: { target: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null)
  const [w, setW] = useState<{ sw: number; cw: number } | null>(null)
  const [show, setShow] = useState(false)
  useEffect(() => {
    const box = target.current
    const proxy = bar.current
    if (!box || !proxy) return
    const measure = (): void => {
      const next = { sw: box.scrollWidth, cw: box.clientWidth }
      setW((cur) => (cur && cur.sw === next.sw && cur.cw === next.cw ? cur : next))
      const r = box.getBoundingClientRect()
      setShow(next.sw > next.cw + 1 && r.bottom > window.innerHeight && r.top < window.innerHeight)
    }
    let from: 'box' | 'bar' | null = null
    const onBox = (): void => { if (from === 'bar') { from = null; return } from = 'box'; proxy.scrollLeft = box.scrollLeft }
    const onBar = (): void => { if (from === 'box') { from = null; return } from = 'bar'; box.scrollLeft = proxy.scrollLeft }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    const inner = box.firstElementChild
    if (inner) ro.observe(inner)
    box.addEventListener('scroll', onBox, { passive: true })
    proxy.addEventListener('scroll', onBar, { passive: true })
    window.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      box.removeEventListener('scroll', onBox)
      proxy.removeEventListener('scroll', onBar)
      window.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [target])
  useEffect(() => { if (show && bar.current && target.current) bar.current.scrollLeft = target.current.scrollLeft }, [show, target])
  return (
    <div ref={bar} className="hscroll-proxy" data-hscroll-proxy="" aria-hidden hidden={!show} style={{ ...BAR, width: w ? w.cw : undefined }}>
      <div style={{ width: w?.sw ?? 0, height: 1 }} />
    </div>
  )
}
