function tokenScore(tok: string, field: string): number | null {
  if (field.startsWith(tok)) return 0
  if (field.includes(tok)) return 1
  const t = Array.from(tok)
  let i = 0
  for (const ch of field) {
    if (ch === t[i]) i++
    if (i === t.length) return 2
  }
  return null
}

export function fuzzyScore(query: string, fields: readonly (string | null | undefined)[]): number | null {
  const toks = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (toks.length === 0) return 0
  const fs = fields.filter((f): f is string => typeof f === 'string' && f !== '').map((f) => f.toLowerCase())
  let worst = 0
  for (const t of toks) {
    let best: number | null = null
    for (const f of fs) {
      const s = tokenScore(t, f)
      if (s !== null && (best === null || s < best)) best = s
    }
    if (best === null) return null
    worst = Math.max(worst, best)
  }
  return worst
}

export function fuzzyMatch(query: string, ...fields: (string | null | undefined)[]): boolean {
  return fuzzyScore(query, fields) !== null
}
