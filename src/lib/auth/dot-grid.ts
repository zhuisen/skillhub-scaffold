export interface DotParams {
  size: number; gap: number; proximity: number; strength: number; bounce: number; tension: number
  ret: number; shockR: number; shockS: number; swell: number; stretch: number
}

export const DOT_PARAMS: DotParams = {
  size: 5, gap: 18, proximity: 140, strength: 1, bounce: 0.6, tension: 0.4, ret: 0.8, shockR: 320, shockS: 5, swell: 0.8, stretch: 0.5,
}

export interface Rect { x: number; y: number; w: number; h: number }
export interface DrawDot { x: number; y: number; r: number; glow: number; dx: number; dy: number }

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const smoother = (t: number) => { const u = clamp01(t); return u * u * u * (u * (u * 6 - 15) + 10) }
const backOut = (t: number) => { const s = 1.9, x = t - 1; return 1 + x * x * ((s + 1) * x + s) }

export function inClear(x: number, y: number, r: number, rects: readonly Rect[], pad: number): boolean {
  for (const c of rects) {
    if (x + r > c.x - pad && x - r < c.x + c.w + pad && y + r > c.y - pad && y - r < c.y + c.h + pad) return true
  }
  return false
}

const INTRO_SEC = 1.6
const MAX_SHOCKS = 6
const TRAVEL = 650

export class DotField {
  readonly p: DotParams
  reduced = false
  w = 0; h = 0; cols = 0; rows = 0; n = 0; cell = 1
  private cx = 0; private cy = 0; private reach = 1
  private rx = new Float32Array(0); private ry = new Float32Array(0)
  private ox = new Float32Array(0); private oy = new Float32Array(0)
  private vx = new Float32Array(0); private vy = new Float32Array(0)
  private fx = new Float32Array(0); private fy = new Float32Array(0)
  private nvx = new Float32Array(0); private nvy = new Float32Array(0)
  private wx = new Float32Array(0); private wy = new Float32Array(0)
  private wvx = new Float32Array(0); private wvy = new Float32Array(0)
  private en = new Float32Array(0)
  private ptr = { x: 0, y: 0, vx: 0, vy: 0, t: 0, inside: false, pres: 0 }
  private shocks: { x: number; y: number; t: number }[] = []
  private intro: number | null = null
  private simT = 0

  constructor(p: DotParams = DOT_PARAMS) { this.p = p }

  resize(width: number, height: number): void {
    const { size, gap } = this.p
    this.w = Math.max(1, Math.round(width)); this.h = Math.max(1, Math.round(height))
    this.cell = size + gap
    this.cols = Math.max(1, Math.floor((this.w + gap) / this.cell))
    this.rows = Math.max(1, Math.floor((this.h + gap) / this.cell))
    this.n = this.cols * this.rows
    const sx = (this.w - (this.cols * this.cell - gap)) / 2 + size / 2
    const sy = (this.h - (this.rows * this.cell - gap)) / 2 + size / 2
    const f = () => new Float32Array(this.n)
    this.rx = f(); this.ry = f(); this.ox = f(); this.oy = f(); this.vx = f(); this.vy = f(); this.fx = f(); this.fy = f()
    this.nvx = f(); this.nvy = f(); this.wx = f(); this.wy = f(); this.wvx = f(); this.wvy = f(); this.en = f()
    for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) {
      const k = j * this.cols + i
      this.rx[k] = sx + i * this.cell; this.ry[k] = sy + j * this.cell
    }
    this.cx = this.w / 2; this.cy = this.h / 2; this.reach = Math.hypot(this.w, this.h) / 2
  }

  startIntro(): void { this.intro = this.reduced ? null : this.simT }

  pointer(x: number, y: number, t: number): void {
    if (this.reduced) return
    const inside = x >= 0 && y >= 0 && x <= this.w && y <= this.h
    const ptr = this.ptr
    if (inside && ptr.inside && ptr.t) {
      const el = Math.max(4, t - ptr.t) / 1000
      ptr.vx += ((x - ptr.x) / el - ptr.vx) * 0.6; ptr.vy += ((y - ptr.y) / el - ptr.vy) * 0.6
    } else { ptr.vx = 0; ptr.vy = 0 }
    ptr.x = x; ptr.y = y; ptr.t = t; ptr.inside = inside
  }

  leave(): void { this.ptr.inside = false; this.ptr.t = 0 }

  shock(x: number, y: number): boolean {
    if (this.reduced || x < 0 || y < 0 || x > this.w || y > this.h) return false
    this.shocks.push({ x, y, t: this.simT })
    if (this.shocks.length > MAX_SHOCKS) this.shocks.shift()
    return true
  }

  step(dt: number): void {
    if (dt <= 0) return
    this.simT += dt
    const p = this.p, ptr = this.ptr, n = this.n
    const zeta = 1 - 0.85 * p.bounce, omega = 4 / (zeta * p.ret), K = omega * omega, C = 2 * zeta * omega
    const sp = Math.hypot(ptr.vx, ptr.vy)
    const drive = ptr.inside && !this.reduced ? 6500 * Math.tanh(sp / 900) * p.strength : 0
    const dx = sp > 0.001 ? ptr.vx / sp : 0, dy = sp > 0.001 ? ptr.vy / sp : 0
    const width = this.cell * 1.4
    const act = this.shocks.map(s => {
      const front = (this.simT - s.t) * TRAVEL
      return { x: s.x, y: s.y, front, amp: smoother(1 - front / p.shockR) * p.shockS * this.cell * 0.24 }
    })
    const coup = (p.tension * 900) ** 2 / (this.cell * this.cell), visc = Math.sqrt(coup) * 0.06
    const lim = Math.sqrt(K + 8 * coup) + C + 8 * visc
    const steps = Math.min(24, Math.max(1, Math.ceil(dt / Math.min(1 / 120, 1.2 / lim)))), h = dt / steps
    const R = p.proximity
    const { rx, ry, ox, oy, vx, vy, fx, fy, wx, wy, wvx, wvy } = this
    for (let k = 0; k < n; k++) {
      let ax = 0, ay = 0
      if (drive > 0) {
        const ex = rx[k] + ox[k] - ptr.x, ey = ry[k] + oy[k] - ptr.y, d = Math.hypot(ex, ey)
        if (d < R) {
          const w = smoother(1 - d / R) * drive, nx = d > 0.001 ? ex / d : 0, ny = d > 0.001 ? ey / d : 0
          ax += w * (dx + nx * 0.6); ay += w * (dy + ny * 0.6)
        }
      }
      let a = 0, b = 0, c = 0, e = 0
      for (const s of act) {
        if (s.amp <= 0) continue
        const ex = rx[k] - s.x, ey = ry[k] - s.y, d = Math.hypot(ex, ey), u = (d - s.front) / width
        if (Math.abs(u) < 3 && d > 0.001) {
          const nx = ex / d, ny = ey / d, pf = Math.exp(-u * u), push = s.amp * pf, rate = s.amp * 2 * u * pf / width * TRAVEL
          a += nx * push; b += ny * push; c += nx * rate; e += ny * rate
          ax += nx * push * K * 0.35; ay += ny * push * K * 0.35
        }
      }
      fx[k] = ax; fy[k] = ay; wx[k] = a; wy[k] = b; wvx[k] = c; wvy[k] = e
    }
    const { cols, rows, nvx, nvy } = this
    for (let s = 0; s < steps; s++) {
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const k = j * cols + i
        let ax = fx[k] - K * ox[k] - C * vx[k], ay = fy[k] - K * oy[k] - C * vy[k]
        let lx = -4 * ox[k], ly = -4 * oy[k], mx = -4 * vx[k], my = -4 * vy[k]
        if (i > 0) { lx += ox[k - 1]; ly += oy[k - 1]; mx += vx[k - 1]; my += vy[k - 1] }
        if (i < cols - 1) { lx += ox[k + 1]; ly += oy[k + 1]; mx += vx[k + 1]; my += vy[k + 1] }
        if (j > 0) { lx += ox[k - cols]; ly += oy[k - cols]; mx += vx[k - cols]; my += vy[k - cols] }
        if (j < rows - 1) { lx += ox[k + cols]; ly += oy[k + cols]; mx += vx[k + cols]; my += vy[k + cols] }
        ax += coup * lx + visc * mx; ay += coup * ly + visc * my
        nvx[k] = vx[k] + ax * h; nvy[k] = vy[k] + ay * h
      }
      for (let k = 0; k < n; k++) { vx[k] = nvx[k]; vy[k] = nvy[k]; ox[k] += vx[k] * h; oy[k] += vy[k] * h }
    }
    for (let k = 0; k < n; k++) {
      this.en[k] = Math.min(1, Math.hypot(vx[k] + wvx[k], vy[k] + wvy[k]) / 380 * 0.85 + Math.hypot(ox[k] + wx[k], oy[k] + wy[k]) / (this.cell * 2.2) * 0.35)
    }
    for (let i = this.shocks.length - 1; i >= 0; i--) if (act[i].front > p.shockR + width * 3) this.shocks.splice(i, 1)
    const decay = 1 - Math.exp(-dt / 0.08)
    ptr.vx -= ptr.vx * decay; ptr.vy -= ptr.vy * decay
    ptr.pres += ((ptr.inside && !this.reduced ? 1 : 0) - ptr.pres) * (1 - Math.exp(-dt / 0.2))
  }

  settled(): boolean {
    if (this.shocks.length) return false
    if (this.intro !== null) { if (this.simT - this.intro < INTRO_SEC) return false; this.intro = null }
    const ptr = this.ptr
    if (Math.abs(ptr.vx) + Math.abs(ptr.vy) > 1) return false
    if (Math.abs((ptr.inside && !this.reduced ? 1 : 0) - ptr.pres) > 0.002) return false
    for (let k = 0; k < this.n; k++) {
      if (Math.abs(this.ox[k]) > 0.02 || Math.abs(this.oy[k]) > 0.02 || Math.abs(this.vx[k]) > 0.5 || Math.abs(this.vy[k]) > 0.5) return false
    }
    return true
  }

  forEachDot(cb: (d: DrawDot) => void): void {
    const p = this.p, ptr = this.ptr, R = p.proximity, red = this.reduced
    const age = this.intro === null ? Infinity : this.simT - this.intro
    const front = age * this.reach * 1.25, band = this.cell * 4
    const d: DrawDot = { x: 0, y: 0, r: 0, glow: 0, dx: 0, dy: 0 }
    for (let k = 0; k < this.n; k++) {
      const x = this.rx[k] + this.ox[k] + this.wx[k], y = this.ry[k] + this.oy[k] + this.wy[k]
      let glow = this.en[k]
      if (ptr.pres > 0.001) {
        const dist = Math.hypot(x - ptr.x, y - ptr.y)
        if (dist < R) glow = Math.max(glow, smoother(1 - dist / R) * 0.4 * ptr.pres)
      }
      let scale = 1
      if (this.intro !== null) {
        const ap = clamp01((front - Math.hypot(this.rx[k] - this.cx, this.ry[k] - this.cy)) / band)
        scale = ap >= 1 ? 1 : Math.max(0, backOut(ap))
        glow = Math.max(glow, Math.sin(ap * Math.PI) * 0.6)
      }
      if (scale <= 0) continue
      const mvx = this.vx[k] + this.wvx[k], mvy = this.vy[k] + this.wvy[k], s = Math.hypot(mvx, mvy)
      const hl = red ? 0 : Math.min(p.size * 2, s * p.stretch * 0.02)
      d.x = x; d.y = y; d.glow = glow
      d.r = 0.5 * p.size * scale * (1 + (red ? 0 : p.swell) * glow)
      d.dx = hl > 0.4 ? mvx / s * hl : 0; d.dy = hl > 0.4 ? mvy / s * hl : 0
      cb(d)
    }
  }
}
