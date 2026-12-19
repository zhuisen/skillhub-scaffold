import type { SkillDefinition } from '@/types'

/**
 * Built-in demo skills for offline Mock mode.
 * When DATA_SOURCE=skillhub-api and the colleague's key includes `skills.list`,
 * live skills from SkillHub Open API are merged / served automatically.
 */
export const SKILLS: SkillDefinition[] = [
  {
    name: 'example_export',
    displayName: '示例导出',
    description: '纯 UI 脚手架内置示例：输入条目列表与参数 → 本地沙盒模拟三步处理 → 生成可下载示例产物。',
    icon: '🧪',
    type: 'async',
    source: 'mock',
    fields: [
      {
        name: 'items',
        label: '条目列表',
        type: 'textarea',
        required: true,
        placeholder: '每行一条，例如：\nSKU-1001\nSKU-1002\nSKU-1003',
        description: '每行一条；提交后会在本地沙盒生成对应示例输出。',
      },
      {
        name: 'batch_name',
        label: '批次名称',
        type: 'text',
        required: false,
        placeholder: '留空则用「示例导出」',
        description: '决定示例产物文件名前缀（自动附带任务 id）。',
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
        label: '附件（支持拖拽文件夹）',
        accept: '.txt,.csv,.xlsx,.json',
        multiple: true,
      },
    ],
  },
  {
    name: 'data_normalizer',
    displayName: '数据清洗与字段映射',
    description: '演示分栏表单、文件上传与高级选项折叠：对结构化表进行字段校验、去重与标准列映射。',
    icon: '🧹',
    type: 'async',
    source: 'mock',
    fields: [
      {
        name: 'items',
        label: '数据集标识',
        type: 'textarea',
        required: true,
        placeholder: '每行一个数据集名称，例如：\norders_2026_10\norders_2026_11',
      },
      {
        name: 'mode',
        label: '校验严格度',
        type: 'radio',
        default: 'strict',
        options: [
          { value: 'strict', label: '严格校验' },
          { value: 'relaxed', label: '宽松跳过' },
        ],
      },
      {
        name: 'dedupe',
        label: '自动去除重复行',
        type: 'boolean',
        default: true,
        advanced: true,
      },
    ],
    fileFields: [
      {
        name: 'source_files',
        label: '待清洗数据文件',
        accept: '.csv,.xlsx,.json',
        multiple: true,
      },
    ],
  },
  {
    name: 'report_digest',
    displayName: '周期指标摘要',
    description: '演示单选/下拉/日期组合表单：按时间范围与分组维度生成结构化 Markdown 与 CSV 摘要。',
    icon: '📊',
    type: 'async',
    source: 'mock',
    fields: [
      {
        name: 'range',
        label: '统计区间',
        type: 'select',
        default: 'last_7d',
        options: [
          { value: 'last_7d', label: '近 7 天' },
          { value: 'last_30d', label: '近 30 天' },
          { value: 'quarter', label: '本季度' },
        ],
      },
      {
        name: 'group_by',
        label: '聚合维度',
        type: 'radio',
        default: 'channel',
        options: [
          { value: 'channel', label: '按渠道' },
          { value: 'category', label: '按分类' },
        ],
      },
    ],
    fileFields: [],
  },
]

export function getSkill(name: string): SkillDefinition | undefined {
  return SKILLS.find((s) => s.name === name)
}
