'use client'

import type { ReactNode } from 'react'
import { Modal } from '@/components/ui/overlay'
import { Button } from '@/components/ui/button'
import type { SkillField, FileField } from '@/types'

/* 「查看文档」= 简单易懂的 emoji 操作步骤。
   - 重点 skill / SOP 手写覆盖（OVERRIDES）；
   - 其它 skill 从字段 schema 自动生成（autoHowTo），保证「每个 skill 都有」。
   steps 不含序号，序号由 HowToModal 渲染成圆圈徽标。 */

export interface HowTo {
  intro?: string
  steps: string[]
  tips?: string[]
}

/* 手写覆盖：重点 skill / SOP 在这里写一份人话版操作步骤；
   没写的 skill 由 `autoHowTo` 从字段 schema 自动生成，保证「每个 skill 都有文档」。

   例：
     my_skill: {
       intro: '🧪 一句话说清这个 skill 干什么。',
       steps: ['📝 第一步…', '⚙️ 第二步…', '📦 第三步下载产物'],
       tips: ['💡 提示一', '💡 提示二'],
     },
*/
const OVERRIDES: Record<string, HowTo> = {
  example_export: {
    intro: '🧪 框架示例：粘几行文字，跑一遍完整链路，产出一个 xlsx。',
    steps: [
      '📝 在「条目列表」每行填一条（例：alpha / bravo / charlie）',
      '⚙️ 点「执行」——任务进入排队，worker 分三阶段处理',
      '📦 完成后在「产物」tab 下载 xlsx',
    ],
    tips: [
      '💡 想看断点续跑：任务跑起来后重启 worker，日志里会出现「复用上次已处理的 N 条」',
      '💡 「处理方式」选「详细」会故意放慢，方便观察进度条',
    ],
  },
}

const TYPE_VERB: Record<string, string> = {
  textarea: '📝 填写',
  text: '✏️ 填写',
  number: '🔢 填',
  select: '📂 选择',
  radio: '🔘 选择',
  boolean: '☑️ 勾选',
  month_multi: '📅 选择',
  category_multi: '🏷 选择',
  dimension_multi: '📐 选择',
  product_data_tagging: '🏷 配置',
}

/* 无手写覆盖时从字段 schema 生成 3-5 步，不逐字段铺开。 */
function autoHowTo(fields: SkillField[], fileFields: FileField[]): HowTo {
  const steps: string[] = []
  const primary = fields.find((f) => f.type === 'textarea') ?? fields.find((f) => f.required) ?? fields[0]
  if (primary) {
    steps.push(`${TYPE_VERB[primary.type] ?? '✏️ 填写'}「${primary.label}」`)
  }
  const others = fields.filter((f) => f !== primary)
  if (others.length > 0) {
    const names = others.slice(0, 3).map((f) => f.label).join(' / ')
    steps.push(`⚙️ 设置其它选项（${names}${others.length > 3 ? ' 等' : ''}）`)
  }
  if (fileFields.length > 0) {
    steps.push(`📎 上传${fileFields.map((f) => f.label).join(' / ')}`)
  }
  steps.push('▶️ 点「执行」开始任务')
  steps.push('📦 跑完到「产物」/「历史任务」下载结果')
  return { steps }
}

export function buildHowTo(name: string, fields: SkillField[] = [], fileFields: FileField[] = []): HowTo {
  return OVERRIDES[name] ?? autoHowTo(fields, fileFields)
}

export function HowToModal({ open, onClose, displayName, emoji, howto, overview }: {
  open: boolean
  onClose: () => void
  displayName: string
  emoji?: string
  howto: HowTo
  overview?: ReactNode
}) {
  if (!open) return null
  return (
    <Modal
      open
      onClose={onClose}
      width={overview ? 980 : 560}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 20, lineHeight: 1 }}>{emoji ?? '📖'}</span>
          {displayName} · 怎么用
        </span>
      }
      subtitle="简单几步上手"
      footer={<Button variant="primary" onClick={onClose}>知道了 👍</Button>}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* ① 操作步骤（置顶：怎么做） */}
        {howto.intro && (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6 }}>{howto.intro}</p>
        )}
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {howto.steps.map((s, i) => (
            <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{
                flexShrink: 0, width: 22, height: 22, borderRadius: '50%',
                background: 'var(--primary)', color: '#fff',
                fontSize: 12, fontWeight: 700,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}>{i + 1}</span>
              <span style={{ fontSize: 13.5, lineHeight: 1.55, paddingTop: 1 }}>{s}</span>
            </li>
          ))}
        </ol>
        {howto.tips && howto.tips.length > 0 && (
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {howto.tips.map((t, i) => (
              <div key={i} style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>{t}</div>
            ))}
          </div>
        )}
        {/* ② 完成后的效果（典型任务结果示例，展示「做完长什么样」） */}
        {overview && (
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)', marginBottom: 3 }}>📊 完成后的效果（示例）</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-subtle)', marginBottom: 12 }}>一次典型任务跑完后的产出效果，帮你预览这个 skill 能产出什么。</div>
            {overview}
          </div>
        )}
      </div>
    </Modal>
  )
}
