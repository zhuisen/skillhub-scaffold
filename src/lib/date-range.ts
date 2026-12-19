export type Mode = 'start' | 'end'
export interface Ym { y: number; m: number }
export interface Range { from: string; to: string }

const pad = (n: number): string => String(n).padStart(2, '0')
export const ds = (y: number, m: number, d: number): string => {
  const t = new Date(Date.UTC(y, m, d))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
export function parseDay(s: string): { y: number; m: number; d: number } | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec((s ?? '').trim())
  if (!r) return null
  const y = Number(r[1]), m = Number(r[2]) - 1, d = Number(r[3])
  return ds(y, m, d) === `${r[1]}-${r[2]}-${r[3]}` ? { y, m, d } : null
}
export const isDay = (s: string): boolean => parseDay(s) !== null
export const addDays = (s: string, n: number): string => { const p = parseDay(s); return p ? ds(p.y, p.m, p.d + n) : s }
export const monthAdd = (v: Ym, n: number): Ym => { const t = new Date(Date.UTC(v.y, v.m + n, 1)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() } }
export const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
export const weekdayMon = (s: string): number => { const p = parseDay(s); return p ? (new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay() + 6) % 7 : 0 }
export function daysInclusive(a: string, b: string): number {
  const A = parseDay(a), B = parseDay(b)
  if (!A || !B) return 0
  return Math.abs(Math.round((Date.UTC(B.y, B.m, B.d) - Date.UTC(A.y, A.m, A.d)) / 864e5)) + 1
}
export function sgtToday(now: Date = new Date()): string {
  const t = new Date(now.getTime() + 8 * 3600e3)
  return ds(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())
}
export function monthCells(v: Ym): (string | null)[] {
  const n = daysInMonth(v.y, v.m), lead = weekdayMon(ds(v.y, v.m, 1))
  const out: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = 1; d <= n; d++) out.push(ds(v.y, v.m, d))
  while (out.length % 7) out.push(null)
  return out
}
export function initialView(r: Range, today: string): Ym {
  const anchor = isDay(r.to) ? r.to : isDay(r.from) ? r.from : today
  const p = parseDay(anchor) ?? parseDay(today) ?? { y: 2000, m: 0, d: 1 }
  const t = parseDay(today) ?? p
  let v: Ym = { y: p.y, m: p.m }
  if (!isDay(r.to) && isDay(r.from) && r.from.slice(0, 7) !== today.slice(0, 7)) v = monthAdd(v, 1)
  if (v.y * 12 + v.m > t.y * 12 + t.m) v = { y: t.y, m: t.m }
  return v
}
export function ordered(r: Range): Range {
  return isDay(r.from) && isDay(r.to) && r.from > r.to ? { from: r.to, to: r.from } : r
}
export function applyPick(r: Range, mode: Mode, day: string): { range: Range; mode: Mode; done: boolean } {
  if (mode === 'start' || !isDay(r.from)) {
    if (isDay(r.to) && day <= r.to) return { range: { from: day, to: r.to }, mode: 'start', done: true }
    return { range: { from: day, to: '' }, mode: 'end', done: false }
  }
  return { range: day < r.from ? { from: day, to: r.from } : { from: r.from, to: day }, mode: 'end', done: true }
}
export function applyTyped(r: Range, key: keyof Range, text: string, maxDay: string): Range | null {
  const v = text.trim()
  if (!v) return { ...r, [key]: '' }
  if (!isDay(v) || v > maxDay) return null
  return ordered({ ...r, [key]: v })
}
export function keyMove(cur: string, key: string, maxDay: string): string | null {
  let nd: string
  switch (key) {
    case 'ArrowLeft': nd = addDays(cur, -1); break
    case 'ArrowRight': nd = addDays(cur, 1); break
    case 'ArrowUp': nd = addDays(cur, -7); break
    case 'ArrowDown': nd = addDays(cur, 7); break
    case 'Home': nd = addDays(cur, -weekdayMon(cur)); break
    case 'End': nd = addDays(cur, 6 - weekdayMon(cur)); break
    case 'PageUp': case 'PageDown': {
      const p = parseDay(cur)
      if (!p) return null
      const v = monthAdd(p, key === 'PageUp' ? -1 : 1)
      nd = ds(v.y, v.m, Math.min(p.d, daysInMonth(v.y, v.m)))
      break
    }
    default: return null
  }
  return nd > maxDay ? maxDay : nd
}
export function band(r: Range, mode: Mode, hover: string | null): { a: string; b: string; preview: boolean } | null {
  const f = isDay(r.from) ? r.from : '', t = isDay(r.to) ? r.to : ''
  let a = f, b = t, preview = false
  if (f && !t && mode === 'end' && hover && hover !== f) { a = f < hover ? f : hover; b = f < hover ? hover : f; preview = true }
  if (!a || !b || a === b) return null
  if (b < a) [a, b] = [b, a]
  return { a, b, preview }
}
export interface BandShape { on: boolean; head: boolean; tail: boolean; roundL: boolean; roundR: boolean }
export function bandCell(day: string, bd: { a: string; b: string } | null): BandShape {
  const off: BandShape = { on: false, head: false, tail: false, roundL: false, roundR: false }
  const p = parseDay(day)
  if (!bd || !p || day < bd.a || day > bd.b) return off
  const w = weekdayMon(day)
  return {
    on: true, head: day === bd.a, tail: day === bd.b,
    roundL: day !== bd.a && (w === 0 || p.d === 1),
    roundR: day !== bd.b && (w === 6 || p.d === daysInMonth(p.y, p.m)),
  }
}
export function rangeQuery(r: Range): { from: string | null; to: string | null } {
  return { from: isDay(r.from) ? r.from : null, to: isDay(r.to) ? r.to : null }
}
