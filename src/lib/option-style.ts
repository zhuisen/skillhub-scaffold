import type { CSSProperties } from 'react'

/* 可选「选项框」统一配色（skill / SOP 的段控二选一、月份切片、模式切换、勾选项等共用）。
 *
 * 用户定稿 2026-07-03（**彩色描边法**——试过淡/深填充底色用户都不满意，改成描边）：
 *   - 未选中：**干净底色**(`--option-unselected`=surface) + **琥珀粗描边**(`--option-border`) → 一眼「可点」不脏。
 *   - 选中：  淡蓝底(`--primary-soft`) + 蓝框(`--primary`) + 蓝字加粗 → 明确「已选中」。
 *   - 禁用：  变淡 + not-allowed。
 *
 * ★整站选项配色只动这一处 + globals.css 的 `--option-border` / `--option-unselected`。各渲染点 spread 返回值。
 */
export function optionColors(selected: boolean, disabled = false): CSSProperties {
  return {
    border: `1.5px solid ${selected ? 'var(--primary)' : 'var(--option-border)'}`,
    background: selected ? 'var(--primary-soft)' : 'var(--option-unselected)',
    color: selected ? 'var(--primary)' : 'var(--text)',
    fontWeight: selected ? 700 : 500,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
  }
}
