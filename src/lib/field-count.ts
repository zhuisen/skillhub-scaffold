/* Shared list-input counter & validation helper for multi-value form fields. */

const CODE_ID_RE = /\b[A-Z]{2,4}-[A-Z0-9]{4,12}\b/gi

/** Extracts deduplicated structured item IDs (e.g. `ID-1001`) from freeform text. */
export function extractItemIds(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.match(CODE_ID_RE) ?? []) {
    const id = raw.toUpperCase()
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/** Counts deduplicated items separated by newlines, commas, or semicolons. */
export function countByUnit(text: string, unit: string): number {
  if (!text.trim()) return 0
  if (unit === 'ID') return extractItemIds(text).length
  return new Set(text.split(/[\n,;，；]+/).map((s) => s.trim()).filter(Boolean)).size
}

const CODE_ID_LINE_RE = /^[A-Z]{2,4}-[A-Z0-9]{4,12}$/i

/** Validates list input before submission to catch obvious type mismatches. Returns null when valid. */
export function validateListInput(text: string, unit: string | null): string | null {
  const t = text.trim()
  if (!t || !unit) return null
  if (unit === 'ID') {
    if (extractItemIds(t).length === 0) {
      return '未识别到有效 ID（格式如 ID-1001）——请检查输入内容'
    }
    return null
  }
  if (unit === '关键词' || unit === '标签') {
    const tokens = t.split(/[\n,;，；]+/).map((s) => s.trim()).filter(Boolean)
    const idLike = tokens.filter((s) => CODE_ID_LINE_RE.test(s)).length
    if (idLike > 0 && idLike * 2 >= tokens.length) {
      return `检测到 ${idLike} 个编号格式——这个输入框需要${unit}，请检查是否粘错了内容`
    }
    return null
  }
  return null
}

/** Infers display unit (`ID` / `关键词` / `条目`) from field name or label. */
export function inferCountUnit(field: { name?: string; label?: string }): string | null {
  const name = (field.name ?? '').toLowerCase()
  if (name === 'ids' || name === 'id_list') return 'ID'
  if (name === 'keywords' || name === 'keyword') return '关键词'
  if (name === 'tags' || name === 'tag') return '标签'
  if (name === 'items' || name === 'entries') return '条目'
  const label = (field.label ?? '').toLowerCase()
  if (label.includes('关键词') || label.includes('keyword')) return '关键词'
  if (label.includes('标签') || label.includes('tag')) return '标签'
  if (label.includes('条目') || label.includes('列表')) return '条目'
  return null
}
