'use client'
/* 长任务等待位的质感型指示（2026-08-07 demo 选型定稿：thinking-orbs@0.2.0）。
 *
 * thinking-orbs：MIT · 零依赖 · 纯 Canvas 2D 点阵球 · 自动暗/亮色 ·
 * a11y 完整（role=img + 语义 aria-label + prefers-reduced-motion 降级静态帧）。
 * nextDynamic(ssr:false)：Canvas 客户端 only 且 ~10KB gz 不进首包，
 * 加载占位复用既有 .spin（视觉位不空）。
 *
 * 态语义映射（demo 定稿，新等待位按这张表选 state，别自造）：
 *   searching  = 撒网/下载/反查（对外抓取类）
 *   solving    = 清洗/合并/计算
 *   composing  = 生成报表/交付件
 *   listening  = 等待用户输入（人工门）
 *   connecting = 建立会话/凭证
 *   weaving    = 多源合并
 *   shaping    = 打标/变形
 *   breathing  = 空闲/排队
 *   working    = 通用兜底
 */
import nextDynamic from 'next/dynamic'

export type ThinkingState =
  | 'working' | 'searching' | 'solving' | 'listening' | 'connecting'
  | 'weaving' | 'composing' | 'breathing' | 'shaping'

const ThinkingOrb = nextDynamic(
  () => import('thinking-orbs').then((m) => m.ThinkingOrb),
  {
    ssr: false,
    loading: () => (
      <span
        className="spin"
        style={{
          display: 'inline-block', width: 22, height: 22,
          border: '2.5px solid var(--border)', borderTopColor: 'var(--primary)',
          borderRadius: '50%',
        }}
      />
    ),
  },
)

export function ThinkingIndicator({ state, size = 64 }: { state: ThinkingState; size?: 64 | 20 }) {
  return <ThinkingOrb state={state} size={size} />
}
