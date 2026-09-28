/* 列表填写框「已识别 N 个 X」计数 —— skill 表单 / SOP / reanalyze 弹窗 / 任务概览
   共用单一来源。改计数规则只动这里。 */

const ASIN_RE = /\bB0[A-Z0-9]{8}(?![A-Z0-9])/gi  // 边界口径与 src/lib/asin.ts 一致（核查 #8：两处同款必须同步）

/** 从任意文本（换行 / 逗号 / amazon URL 混排）提取去重 ASIN。 */
export function extractAsins(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.match(ASIN_RE) ?? []) {
    const asin = raw.toUpperCase()
    if (seen.has(asin)) continue
    seen.add(asin)
    out.push(asin)
  }
  return out
}

/** 按单位计数：ASIN 用正则去重；其余按 行 / 逗号 / 分号 去重（保留词内空格）。 */
export function countByUnit(text: string, unit: string): number {
  if (!text.trim()) return 0
  if (unit === 'ASIN') return extractAsins(text).length
  return new Set(text.split(/[\n,;，；]+/).map((s) => s.trim()).filter(Boolean)).size
}

const ASIN_LINE_RE = /^B0[A-Z0-9]{8}$/i

/** ★提交前错配硬拦（用户定稿 2026-07-30，AGENTS.md §5）：返回错误文案，null=通过。
    - ASIN 框：文本非空但一个 ASIN 都提不出来 → 用户粘的是关键词，拦。
    - 关键词框：整行是裸 ASIN 的 token 占比 ≥50% → 用户粘的是 ASIN 列表，拦
      （少数混入不拦——关键词里偶含 ASIN 形态是合法长尾；空文本由各自的必填校验管）。
    动机：错配提交后任务要跑一段时间才报错，浪费时间和配额；必须前置到提交按钮。
    新增任何列表输入框都必须在 submit 前走这里（同一 SSOT，别各写一份）。 */
export function validateListInput(text: string, unit: string | null): string | null {
  const t = text.trim()
  if (!t || !unit) return null
  if (unit === 'ASIN') {
    if (extractAsins(t).length === 0) {
      return '未识别到任何 ASIN（B0 开头 10 位）——这个输入框需要 ASIN，你可能粘贴的是关键词'
    }
    return null
  }
  if (unit === '关键词' || unit === '品牌') {
    const tokens = t.split(/[\n,;，；]+/).map((s) => s.trim()).filter(Boolean)
    const asinLike = tokens.filter((s) => ASIN_LINE_RE.test(s)).length
    if (asinLike > 0 && asinLike * 2 >= tokens.length) {
      return `检测到 ${asinLike} 个 ASIN——这个输入框需要${unit}，请检查是否粘错了内容`
    }
    return null
  }
  return null
}

/** 按字段名 / 标签推断计数单位（ASIN / 关键词），无法判定返回 null。
    新 skill 字段名为 asins/keywords 或标签含 ASIN/关键词即自动生效。 */
export function inferCountUnit(field: { name?: string; label?: string }): string | null {
  const name = (field.name ?? '').toLowerCase()
  if (name === 'asins' || name === 'asin') return 'ASIN'
  if (name === 'keywords' || name === 'keyword') return '关键词'
  if (name === 'brands' || name === 'brand') return '品牌'
  const label = (field.label ?? '').toLowerCase()
  if (label.includes('asin') && !label.includes('关键词') && !label.includes('keyword')) return 'ASIN'
  if (label.includes('关键词') || label.includes('keyword')) return '关键词'
  return null
}
