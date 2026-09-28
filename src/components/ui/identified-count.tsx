import type { ReactNode } from 'react'

/* 「已识别 N 个 X」统一蓝色计数提示 —— skill 表单 / SOP / reanalyze 弹窗 / 导入面板共用单一来源。
 *
 * 规则（用户定稿）：凡列表填写框（关键词 / ASIN 等），
 * hint 里必须实时显示「已识别 N 个 <单位>」，且 **N + 单位用主色蓝(`--primary`) 加粗**（count=0 时灰）。
 * ASIN 模式 → 单位 ASIN、关键词模式 → 单位 关键词（单位随输入方式切换，别写死）。
 * 计数口径统一走 `src/lib/field-count.ts::countByUnit`。
 */
export function IdentifiedCount({
  count, unit, suffix,
}: {
  count: number
  unit: string
  suffix?: ReactNode
}) {
  return (
    <span>
      <span style={{ fontWeight: 600, color: count > 0 ? 'var(--primary)' : 'var(--text-subtle)' }}>
        已识别 {count} 个 {unit}
      </span>
      {suffix ? <span style={{ color: 'var(--text-subtle)' }}> · {suffix}</span> : null}
    </span>
  )
}
