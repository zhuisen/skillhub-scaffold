import type { TaskStatus, UserRole } from '@/types'
import type { IconName } from '@/components/icons'
import { getSopBySkill } from './sops-registry'

export const ROLE_LABELS: Record<UserRole, { label: string; color: 'danger' | 'info' | 'warning' | 'neutral'; icon: IconName }> = {
  admin: { label: '超级管理员', color: 'danger', icon: 'crown' },
  user: { label: '成员', color: 'neutral', icon: 'user' },
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  queued: '排队中',
  processing: '处理中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  awaiting_input: '等待人工确认',
}

export interface SkillCategoryDef {
  id: string
  name: string
  icon: IconName
  color: string
}

export const SKILL_CATEGORIES: SkillCategoryDef[] = [
  { id: 'ops', name: '业务分析', icon: 'bar-chart', color: '#f97316' },
  { id: 'data', name: '数据处理', icon: 'download', color: '#0ea5e9' },
  { id: 'ai', name: 'AI 辅助', icon: 'sparkles', color: '#8b5cf6' },
  { id: 'utility', name: '通用工具', icon: 'tool', color: '#64748b' },
]

export type SkillBucket = 'ops' | 'dev'

export const BUCKET_SKILLS: Record<SkillBucket, string[]> = {
  ops: ['report_digest'],
  dev: ['example_export', 'data_normalizer'],
}

export const SKILL_BUCKET: Record<string, SkillBucket> = Object.fromEntries(
  (Object.entries(BUCKET_SKILLS) as [SkillBucket, string[]][])
    .flatMap(([bucket, names]) => names.map((n) => [n, bucket] as const)),
)

export const BUCKET_META: Record<SkillBucket, { label: string; accent: string; soft: string }> = {
  ops: { label: '业务', accent: '#f97316', soft: 'color-mix(in oklch, #f97316 14%, transparent)' },
  dev: { label: '研发', accent: '#8b5cf6', soft: 'color-mix(in oklch, #8b5cf6 14%, transparent)' },
}

export function getSkillBucket(name: string): SkillBucket {
  return SKILL_BUCKET[name] || 'ops'
}

export function skillBucketOrder(name: string): number {
  const i = BUCKET_SKILLS[getSkillBucket(name)].indexOf(name)
  return i < 0 ? 999 : i
}

export function orderBucketsByUsage(usage: (name: string) => number): SkillBucket[] {
  const sum = (b: SkillBucket): number => BUCKET_SKILLS[b].reduce((acc, n) => acc + usage(n), 0)
  const buckets: SkillBucket[] = ['ops', 'dev']
  return [...buckets].sort((a, b) => (sum(b) - sum(a)) || (buckets.indexOf(a) - buckets.indexOf(b)))
}

export const STAFF_ROLES = ['dev', 'ops', 'finance', 'procurement'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  dev: '开发', ops: '运营', finance: '财务', procurement: '采购',
}

const _ROLE_PRIMARY_BUCKET: Partial<Record<StaffRole, SkillBucket>> = { dev: 'dev', ops: 'ops' }

export function orderBucketsByRole(staffRole: StaffRole | null | undefined): SkillBucket[] {
  const all: SkillBucket[] = ['ops', 'dev']
  const primary = staffRole ? _ROLE_PRIMARY_BUCKET[staffRole] : undefined
  if (!primary) return all
  return [primary, ...all.filter((b) => b !== primary)]
}

export function shouldCollapseSkillsByRole(staffRole: StaffRole | null | undefined): boolean {
  return staffRole === 'finance'
}

export interface SkillUIMeta {
  cat: string
  icon: IconName
  runtime: 'python' | 'codex_cli' | 'claude_code' | 'static'
  version?: string
  featured?: boolean
  beta?: boolean
  comingSoon?: boolean
  cost?: string
}

export const SKILL_UI_META: Record<string, SkillUIMeta> = {
  example_export: { cat: 'utility', icon: 'file-spreadsheet', runtime: 'static', version: 'v1.0.0', featured: true, cost: '沙盒' },
  data_normalizer: { cat: 'data', icon: 'sliders', runtime: 'static', version: 'v1.0.0', featured: true, cost: '沙盒' },
  report_digest: { cat: 'ops', icon: 'bar-chart', runtime: 'static', version: 'v1.0.0', cost: '沙盒' },
}

export const SKILL_EMOJI: Record<string, string> = {
  example_export: '🧪',
  data_normalizer: '🧹',
  report_digest: '📊',
}

export function getSkillEmoji(name: string): string {
  return SKILL_EMOJI[name] || '🧩'
}

export function getTaskEmoji(skill: string): string {
  return SKILL_EMOJI[skill] || getSopBySkill(skill)?.emoji || '🧩'
}

export const COMING_SOON_SKILLS: Array<{ name: string; displayName: string; description: string }> = []

export const HIDDEN_AS_COMING_SOON: Set<string> = new Set<string>([])

export function isHiddenAsComingSoon(name: string): boolean {
  return HIDDEN_AS_COMING_SOON.has(name)
}

export const RUNTIME_LABELS: Record<SkillUIMeta['runtime'], string> = {
  python: 'Python',
  codex_cli: 'Codex CLI',
  claude_code: 'Claude Code',
  static: 'UI 沙盒',
}

export const RUNTIME_COLORS: Record<SkillUIMeta['runtime'], 'info' | 'teal' | 'primary' | 'neutral'> = {
  python: 'info',
  codex_cli: 'teal',
  claude_code: 'primary',
  static: 'neutral',
}

export function getSkillMeta(name: string): SkillUIMeta {
  return SKILL_UI_META[name] || { cat: 'utility', icon: 'package', runtime: 'static' }
}
