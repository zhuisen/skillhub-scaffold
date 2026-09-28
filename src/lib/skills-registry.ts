import type { SkillDefinition } from '@/types'

/**
 * Skill 目录（前端真值源）—— 每个条目决定：
 * - `/skills` 目录页的卡片
 * - `/skill/<name>` 表单渲染出哪些字段
 * - 提交时 `inputParams` 的键名（与 worker 侧读的键必须一致）
 *
 * 新增 skill 的完整接线清单见 `.claude/rules/worker-pipeline.md`。
 *
 * 字段类型速查（`src/app/(app)/skill/[name]/page.tsx` 的 SkillFormField 负责渲染）：
 * `text` `textarea` `number` `boolean` `select` `radio` `month_multi` `platform_choice`。
 * 需要新类型就在 SkillFormField 里加一个 case。
 */
export const SKILLS: SkillDefinition[] = [
  {
    name: 'example_export',
    displayName: '示例导出',
    description: '框架示例 skill：粘贴若干条目 → worker 分三阶段处理（可断点续跑）→ 产出一个 xlsx。零外部依赖，可直接跑通验证整条链路。',
    icon: '🧪',
    type: 'async',
    fields: [
      {
        name: 'items',
        label: '条目列表',
        type: 'textarea',
        required: true,
        placeholder: '每行一条，例如：\nalpha\nbravo\ncharlie',
        description: '每行一条；worker 会为每条生成一行示例数据。',
      },
      {
        name: 'batch_name',
        label: '批次名称',
        type: 'text',
        required: false,
        placeholder: '留空则用「示例导出」',
        description: '决定产物文件名（最终产物名一定会带任务 id 作区分符）。',
      },
      {
        name: 'mode',
        label: '处理方式',
        type: 'radio',
        default: 'fast',
        options: [
          { value: 'fast', label: '快速' },
          { value: 'detailed', label: '详细' },
        ],
      },
    ],
    fileFields: [
      {
        name: 'attachment',
        label: '附件（可选）',
        accept: '.txt,.csv,.xlsx',
        multiple: false,
      },
    ],
  },
]

export function getSkill(name: string): SkillDefinition | undefined {
  return SKILLS.find((s) => s.name === name)
}
