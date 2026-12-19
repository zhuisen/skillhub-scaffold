'use client'

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { NumUnit } from '@/components/ui/num-unit'
import { applyPick, applyTyped, band, bandCell, daysInclusive, daysInMonth, ds, initialView, isDay, keyMove, monthAdd, monthCells, parseDay, sgtToday, type Mode, type Range, type Ym } from '@/lib/date-range'
import { reducedMotion, springEasing } from '@/lib/spring'
import s from './date-range-picker.module.css'

interface Timing { ms: number; easing: string }
const SP_POP = springEasing({ stiffness: 400, damping: 29 })
const SP_SEL = springEasing({ stiffness: 200, damping: 25 })
const SP_HL = springEasing({ stiffness: 500, damping: 40 })
const GROW: Timing = { ms: 300, easing: 'cubic-bezier(.4,0,.2,1)' }
const SHRINK: Timing = { ms: 150, easing: 'cubic-bezier(.23,1,.32,1)' }
const PANEL_OUT: Timing = { ms: 150, easing: 'cubic-bezier(0,0,.58,1)' }
const PANEL_IN: Timing = { ms: 300, easing: 'cubic-bezier(.25,.1,.35,1)' }
const HEIGHT: Timing = { ms: 450, easing: 'cubic-bezier(.4,0,.1,1)' }
const FADE: Timing = { ms: 120, easing: 'ease-out' }
const CLOSE_AFTER_MS = 260
const WEEK = ['一', '二', '三', '四', '五', '六', '日']

const cx = (...xs: Array<string | false | null | undefined>): string => xs.filter((x): x is string => !!x).map((n) => s[n] ?? n).join(' ')
const play = (el: HTMLElement, frames: Keyframe[], t: Timing, extra: KeyframeAnimationOptions = {}): Animation =>
  el.animate(frames, { duration: t.ms, easing: t.easing, ...extra })

function readT(el: HTMLElement): { x: number; y: number; s: number } {
  const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
  return { x: m.m41, y: m.m42, s: m.a || 1 }
}
function stopMoves(el: HTMLElement): void {
  for (const a of el.getAnimations()) if (!(typeof CSSTransition !== 'undefined' && a instanceof CSSTransition)) a.cancel()
}
function glide(el: HTMLElement, x: number, y: number, t: Timing | null): void {
  const cur = readT(el)
  stopMoves(el)
  const to = `translate(${x}px,${y}px) scale(1)`
  el.style.transform = to
  if (!t || reducedMotion()) return
  play(el, [{ transform: `translate(${cur.x}px,${cur.y}px) scale(${cur.s})` }, { transform: to }], t)
}
function growIn(el: HTMLElement, x: number, y: number): void {
  stopMoves(el)
  const to = `translate(${x}px,${y}px) scale(1)`
  el.style.transform = to
  el.style.opacity = '1'
  if (reducedMotion()) return
  play(el, [{ transform: `translate(${x}px,${y}px) scale(.7)` }, { transform: to }], GROW)
}
function shrinkOut(el: HTMLElement): void {
  const cur = readT(el)
  stopMoves(el)
  el.style.opacity = '0'
  if (reducedMotion()) return
  play(el, [{ transform: `translate(${cur.x}px,${cur.y}px) scale(1)` }, { transform: `translate(${cur.x}px,${cur.y}px) scale(.7)` }], SHRINK, { fill: 'forwards' })
}
function cellXY(box: HTMLElement, day: string): { x: number; y: number } | null {
  let e: HTMLElement | null = box.querySelector<HTMLElement>(`[data-d="${day}"]`)
  if (!e) return null
  let x = 0, y = 0
  while (e && e !== box) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent as HTMLElement | null }
  return { x: x + 1, y: y + 1 }
}
const ymKey = (v: Ym): number => v.y * 12 + v.m

type Phase = 'closed' | 'open' | 'closing'

export function DateRangeInput({ from, to, onChange, maxDay, ariaLabel = '日期范围', height = 30 }: {
  from: string
  to: string
  onChange: (r: Range) => void
  maxDay?: string
  ariaLabel?: string
  height?: number
}): ReactNode {
  const today = sgtToday()
  const max = maxDay ?? today
  const r: Range = { from, to }
  const [phase, setPhase] = useState<Phase>('closed')
  const [mode, setMode] = useState<Mode>('start')
  const [view, setView] = useState<Ym>(() => initialView(r, today))
  const [hover, setHover] = useState<string | null>(null)
  const [focusDay, setFocusDay] = useState('')
  const [draft, setDraft] = useState<Range>(r)
  const [seen, setSeen] = useState<Range>(r)
  if (seen.from !== from || seen.to !== to) {
    setSeen(r)
    setDraft((d) => ({ from: seen.from !== from ? from : d.from, to: seen.to !== to ? to : d.to }))
  }

  const rootRef = useRef<HTMLDivElement>(null)
  const fromRef = useRef<HTMLInputElement>(null)
  const toRef = useRef<HTMLInputElement>(null)
  const indRef = useRef<HTMLSpanElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const monthsRef = useRef<HTMLDivElement>(null)
  const hlRef = useRef<HTMLSpanElement>(null)
  const capSRef = useRef<HTMLSpanElement>(null)
  const capERef = useRef<HTMLSpanElement>(null)
  const phaseRef = useRef<Phase>('closed')
  const prevPhase = useRef<Phase>('closed')
  const popAnim = useRef<Animation | null>(null)
  const indOn = useRef(false)
  const hlOn = useRef(false)
  const hlBox = useRef<HTMLElement | null>(null)
  const capBox = useRef<HTMLElement | null>(null)
  const capDay = useRef<{ S: string | null; E: string | null }>({ S: null, E: null })
  const slide = useRef<{ dir: number; h0: number } | null>(null)
  const wantFocus = useRef(false)
  const quiet = useRef(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hlTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const months = [monthAdd(view, -1), view]
  const clampMax = (d: string): string => (d > max ? max : d)

  const open = (m: Mode): void => {
    clearTimeout(closeTimer.current)
    setMode(m)
    if (phaseRef.current === 'open') return
    if (phaseRef.current === 'closing') { popAnim.current?.cancel(); setPhase('open'); return }
    setView(initialView(r, today))
    setFocusDay(clampMax(isDay(to) ? to : isDay(from) ? from : max))
    setHover(null)
    setPhase('open')
  }
  const close = (refocus: boolean): void => {
    clearTimeout(closeTimer.current)
    if (phaseRef.current !== 'open') return
    setPhase('closing')
    if (refocus) {
      quiet.current = true
      ;(mode === 'end' ? toRef : fromRef).current?.focus()
      quiet.current = false
    }
  }
  const clear = (): void => { onChange({ from: '', to: '' }); setMode('start') }
  const pick = (day: string): void => {
    const res = applyPick(r, mode, day)
    onChange(res.range)
    setMode(res.mode)
    if (res.done) closeTimer.current = setTimeout(() => close(false), CLOSE_AFTER_MS)
  }

  const go = (delta: number, fd?: string): void => {
    const box = monthsRef.current, wrap = wrapRef.current, ghost = ghostRef.current
    if (box && wrap && ghost && !reducedMotion()) {
      ghost.replaceChildren()
      const clone = box.cloneNode(true) as HTMLElement
      clone.inert = true
      ghost.appendChild(clone)
      const a = play(clone, [{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: `translateX(${-12 * delta}px)` }], PANEL_OUT, { fill: 'forwards' })
      a.onfinish = () => clone.remove()
      slide.current = { dir: delta, h0: wrap.offsetHeight }
    } else slide.current = { dir: 0, h0: 0 }
    const nv = monthAdd(view, delta)
    setView(nv)
    if (fd) { setFocusDay(fd); wantFocus.current = true; return }
    const p = parseDay(focusDay)
    const tgt = delta > 0 ? nv : monthAdd(nv, -1)
    if (p) setFocusDay(clampMax(ds(tgt.y, tgt.m, Math.min(p.d, daysInMonth(tgt.y, tgt.m)))))
  }
  const showDay = (day: string, focus: boolean): void => {
    const p = parseDay(day)
    if (!p) return
    const k = ymKey(p), k0 = ymKey(months[0]), k1 = ymKey(view)
    if (k < k0) return go(k - k0, focus ? day : undefined)
    if (k > k1) return go(k - k1, focus ? day : undefined)
    setFocusDay(day)
    if (focus) wantFocus.current = true
  }

  const onType = (key: keyof Range, text: string): void => {
    setDraft((d) => ({ ...d, [key]: text }))
    const nr = applyTyped(r, key, text, max)
    if (!nr || (nr.from === from && nr.to === to)) return
    onChange(nr)
    const d = isDay(nr.to) ? nr.to : nr.from
    if (phaseRef.current === 'open' && isDay(d)) showDay(d, false)
  }
  const onInputKey = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown' && phaseRef.current === 'open') {
      e.preventDefault()
      monthsRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus()
    }
    if (e.key === 'Escape') close(false)
  }
  const onGridKey = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const nd = keyMove(tabDay, e.key, max)
    if (!nd) return
    e.preventDefault()
    showDay(nd, true)
  }

  const visible = months.flatMap((v) => monthCells(v)).filter((d): d is string => !!d)
  const enabled = visible.filter((d) => d <= max)
  const tabDay = enabled.includes(focusDay) ? focusDay : enabled[enabled.length - 1] ?? visible[0] ?? ''

  const f = isDay(from) ? from : '', t = isDay(to) ? to : ''
  const picking = !!f && !t && mode === 'end'
  const bd = band(r, mode, hover)

  useLayoutEffect(() => {
    const prev = prevPhase.current
    prevPhase.current = phase
    phaseRef.current = phase
    const pop = popRef.current, root = rootRef.current
    if (phase === 'open' && prev === 'closed' && pop && root) {
      const rr = root.getBoundingClientRect(), w = pop.offsetWidth
      let left = 0
      if (rr.left + w > window.innerWidth - 12) left = Math.max(12 - rr.left, window.innerWidth - 12 - rr.left - w)
      pop.style.left = `${left}px`
      pop.style.transformOrigin = `${Math.min(w, Math.max(0, 14 - left))}px 0`
      popAnim.current = reducedMotion()
        ? play(pop, [{ opacity: 0 }, { opacity: 1 }], FADE)
        : play(pop, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'scale(1)' }], SP_POP)
    }
    if (phase === 'closing' && pop) {
      const a = reducedMotion()
        ? play(pop, [{ opacity: 1 }, { opacity: 0 }], FADE, { fill: 'forwards' })
        : play(pop, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.8)' }], SP_POP, { fill: 'forwards' })
      popAnim.current = a
      a.onfinish = () => setPhase('closed')
    }
    if (phase === 'closed') { hlBox.current = null; capBox.current = null; hlOn.current = false }
  }, [phase])

  useLayoutEffect(() => {
    const ind = indRef.current
    if (!ind) return
    if (phase !== 'open') { ind.style.opacity = '0'; indOn.current = false; return }
    const tgt = (mode === 'end' ? toRef : fromRef).current
    if (!tgt) return
    glide(ind, tgt.offsetLeft, tgt.offsetTop, indOn.current ? SP_SEL : null)
    ind.style.opacity = '1'
    indOn.current = true
  }, [phase, mode, height])

  useLayoutEffect(() => {
    const sl = slide.current, box = monthsRef.current, wrap = wrapRef.current
    slide.current = null
    if (!sl || !box || !wrap) return
    if (sl.dir === 0) { play(box, [{ opacity: 0 }, { opacity: 1 }], FADE); return }
    play(box, [{ opacity: 0, transform: `translateX(${12 * Math.sign(sl.dir)}px)` }, { opacity: 1, transform: 'translateX(0)' }], PANEL_IN, { delay: 90, fill: 'backwards' })
    const h1 = wrap.offsetHeight
    if (sl.h0 && sl.h0 !== h1) play(wrap, [{ height: `${sl.h0}px` }, { height: `${h1}px` }], HEIGHT)
  }, [view])

  useLayoutEffect(() => {
    const box = monthsRef.current
    if (!box) return
    const fresh = capBox.current !== box
    capBox.current = box
    const want = { S: f || null, E: t && t !== f ? t : null }
    for (const k of ['S', 'E'] as const) {
      const el = (k === 'S' ? capSRef : capERef).current
      if (!el) continue
      const day = want[k], pos = day ? cellXY(box, day) : null, was = fresh ? null : capDay.current[k]
      if (!pos) {
        if (was && el.style.opacity === '1') shrinkOut(el); else el.style.opacity = '0'
        capDay.current[k] = null
        continue
      }
      if (fresh) { stopMoves(el); el.style.transform = `translate(${pos.x}px,${pos.y}px) scale(1)`; el.style.opacity = '1' }
      else if (was && el.style.opacity === '1') { if (was !== day) glide(el, pos.x, pos.y, SP_SEL) }
      else growIn(el, pos.x, pos.y)
      capDay.current[k] = day
    }
  })

  useLayoutEffect(() => {
    const box = monthsRef.current, el = hlRef.current
    if (!box || !el) return
    if (hlBox.current !== box) { hlBox.current = box; hlOn.current = false }
    const cell = hover ? box.querySelector<HTMLButtonElement>(`[data-d="${hover}"]`) : null
    const onCap = !!cell && (hover === f || hover === t) && !picking
    clearTimeout(hlTimer.current)
    if (!cell || cell.disabled || onCap) {
      hlTimer.current = setTimeout(() => { el.style.opacity = '0'; hlOn.current = false }, cell ? 0 : 200)
      return
    }
    const p = cellXY(box, cell.dataset.d ?? '')
    if (!p) return
    glide(el, p.x, p.y, hlOn.current ? SP_HL : null)
    el.style.opacity = '1'
    hlOn.current = true
  }, [hover, f, t, picking, view, phase])

  useLayoutEffect(() => {
    if (!wantFocus.current) return
    wantFocus.current = false
    monthsRef.current?.querySelector<HTMLButtonElement>(`[data-d="${focusDay}"]`)?.focus()
  }, [focusDay, view])

  useEffect(() => {
    if (phase !== 'open') return
    const down = (e: MouseEvent): void => {
      if (!(e.target instanceof Node && rootRef.current?.contains(e.target))) close(false)
    }
    document.addEventListener('mousedown', down, true)
    return () => document.removeEventListener('mousedown', down, true)
  })
  useEffect(() => () => { clearTimeout(closeTimer.current); clearTimeout(hlTimer.current) }, [])

  const inner = height - 6
  return (
    <div ref={rootRef} className={s.root}>
      <div className={cx('box', phase === 'open' && 'open')} style={{ height }} role="group" aria-label={ariaLabel}>
        <span ref={indRef} className={s.ind} style={{ height: inner }} />
        <input ref={fromRef} className={s.inp} style={{ height: inner }} value={draft.from} placeholder="开始日期" aria-label="开始日期" spellCheck={false} autoComplete="off"
          onChange={(e) => onType('from', e.target.value)} onKeyDown={onInputKey}
          onFocus={() => { if (!quiet.current) open('start') }} onClick={() => { if (phaseRef.current !== 'open') open('start') }} />
        <span className={s.dash}>–</span>
        <input ref={toRef} className={s.inp} style={{ height: inner }} value={draft.to} placeholder="结束日期" aria-label="结束日期" spellCheck={false} autoComplete="off"
          onChange={(e) => onType('to', e.target.value)} onKeyDown={onInputKey}
          onFocus={() => { if (!quiet.current) open(f ? 'end' : 'start') }} onClick={() => { if (phaseRef.current !== 'open') open(f ? 'end' : 'start') }} />
        <button type="button" className={s.ib} style={{ visibility: from || to ? 'visible' : 'hidden' }} aria-label="清除日期" tabIndex={from || to ? 0 : -1} onClick={clear}>
          <Icon name="x" size={13} />
        </button>
        <button type="button" className={cx('ib', 'cal')} aria-label="打开日历" aria-expanded={phase === 'open'}
          onClick={() => { if (phaseRef.current === 'open') close(false); else open(f && !t ? 'end' : 'start') }}>
          <Icon name="calendar" size={14} />
        </button>
      </div>
      {phase !== 'closed' && (
        <div ref={popRef} className={cx('pop', phase === 'closing' && 'closing')} style={{ top: height + 6 }} role="dialog" aria-label={ariaLabel}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true) } }}>
          <div className={s.main}>
            <div className={s.nav}>
              <button type="button" className={s.pv} aria-label="上个月" onClick={() => go(-1)}><Icon name="chevron-left" size={16} /></button>
              <button type="button" className={s.nx} aria-label="下个月" onClick={() => go(1)}><Icon name="chevron-right" size={16} /></button>
            </div>
            <div ref={wrapRef} className={s.mwrap}>
              <div ref={ghostRef} className={s.ghost} aria-hidden />
              <div key={ymKey(view)} ref={monthsRef} className={s.months} onMouseLeave={() => setHover(null)} onKeyDown={onGridKey}>
                <span ref={hlRef} className={cx('mvr', 'hlx', picking && 'dashed')} />
                <span ref={capSRef} className={cx('mvr', 'capx')} />
                <span ref={capERef} className={cx('mvr', 'capx')} />
                {months.map((v) => {
                  const cells = monthCells(v)
                  return (
                    <div key={ymKey(v)} className={s.mo}>
                      <div className={s.mh}>{`${v.y} 年 ${v.m + 1} 月`}</div>
                      <div className={s.wk}>{WEEK.map((w) => <span key={w}>{w}</span>)}</div>
                      <div className={s.gw}>
                        <div className={s.gbg} aria-hidden>
                          {cells.map((d, i) => {
                            const b = d ? bandCell(d, bd) : null
                            return <div key={i} className={cx('bc', b?.on && 'on', b?.on && bd?.preview && 'pvw', b?.head && 'hs', b?.tail && 'he', b?.roundL && 'rl', b?.roundR && 'rr')} />
                          })}
                        </div>
                        <div className={s.gfg} role="grid" aria-label={`${v.y} 年 ${v.m + 1} 月`}>
                          {cells.map((d, i) => {
                            if (!d) return <span key={i} />
                            const cap = d === f || d === t
                            return (
                              <button key={d} type="button" data-d={d} disabled={d > max} tabIndex={d === tabDay ? 0 : -1}
                                className={cx('d2', d === today && 'tod', cap && 'cap', !bd?.preview && !!f && !!t && d > f && d < t && 'inr')}
                                aria-label={`${v.m + 1} 月 ${Number(d.slice(8))} 日`} aria-pressed={cap}
                                onClick={() => pick(d)} onMouseEnter={() => setHover(d)} onFocus={() => { setFocusDay(d); setHover(d) }}>
                                {Number(d.slice(8))}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
            <div className={s.foot}>
              <span className={s.sum}>
                {f && t
                  ? <><b className="mono">{f}</b> – <b className="mono">{t}</b> · <NumUnit text={`${daysInclusive(f, t)} 天`} /></>
                  : f ? <><b className="mono">{f}</b> – 选结束日期</> : '选开始日期'}
              </span>
              <button type="button" className={s.lnk} style={{ visibility: f || t ? 'visible' : 'hidden' }} onClick={clear}>清除</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
