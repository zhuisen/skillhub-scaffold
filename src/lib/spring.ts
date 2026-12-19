export interface Spring {
  stiffness: number
  damping: number
  mass?: number
}

const SAMPLE_S = 1 / 120
const SUBSTEPS = 10
const MAX_S = 2

export function springEasing(s: Spring): { ms: number; easing: string } {
  const m = s.mass ?? 1
  const dt = SAMPLE_S / SUBSTEPS
  let x = 0
  let v = 0
  const pts: number[] = [0]
  let t = 0
  while (t < MAX_S) {
    for (let i = 0; i < SUBSTEPS; i += 1) {
      const a = (-s.stiffness * (x - 1) - s.damping * v) / m
      v += a * dt
      x += v * dt
    }
    t += SAMPLE_S
    pts.push(x)
    if (Math.abs(1 - x) < 0.001 && Math.abs(v) < 0.01) break
  }
  pts[pts.length - 1] = 1
  const stride = Math.max(1, Math.ceil(pts.length / 64))
  const kept: number[] = []
  for (let i = 0; i < pts.length; i += stride) kept.push(pts[i])
  if (kept[kept.length - 1] !== 1) kept.push(1)
  const easing = `linear(${kept.map((p) => String(Math.round(p * 10000) / 10000)).join(', ')})`
  return { ms: Math.round(t * 1000), easing }
}

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
