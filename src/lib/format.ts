/* Relative + full date formatting (parity with prototype data.js fmt/fullFmt) */

export function fmt(input: string | number | Date | null | undefined): string {
  if (!input) return '—'
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return '—'
  const mins = Math.floor((Date.now() - d.getTime()) / 60_000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return `${mins} 分钟前`
  if (mins < 60 * 24) return `${Math.floor(mins / 60)} 小时前`
  if (mins < 60 * 24 * 30) return `${Math.floor(mins / (60 * 24))} 天前`
  return d.toISOString().slice(0, 10)
}

export function fullFmt(input: string | number | Date | null | undefined): string {
  if (!input) return '—'
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('zh-CN', { hour12: false })
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let n = bytes
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${Math.round(seconds)}s`
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return `${m}m ${s}s`
}

/* v2.12.3 — 提交人显示统一：称谓(name) > 登录名(username) > 用户#id。
   与 task-table(v1.8.0)/任务详情页同口径；SOP/skill 页任务列表曾直接渲染
   username 导致改过称谓的用户显示旧名。 */
export function displayUserName(t: {
  name?: string | null
  username?: string | null
  userId?: number | null
}): string {
  return t.name?.trim() || t.username || `用户#${t.userId ?? '?'}`
}
