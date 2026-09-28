import type { TaskStatus, UserRole } from '@/types'
import type { IconName } from '@/components/icons'
import { getSopBySkill } from './sops-registry'

/* ---- Roles ---- */
/* DB has 2 roles: 'admin' / 'user'. The new design displays them with richer
   labels, but stays backed by 2 DB roles until P5 schema migration. */
export const ROLE_LABELS: Record<UserRole, { label: string; color: 'danger' | 'info' | 'warning' | 'neutral'; icon: IconName }> = {
  admin: { label: '超级管理员', color: 'danger', icon: 'crown' },
  user: { label: '成员', color: 'neutral', icon: 'user' },
}

/* ---- Task statuses ---- */
export const STATUS_LABELS: Record<TaskStatus, string> = {
  queued: '排队中',
  processing: '处理中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  awaiting_input: '等待人工筛 ASIN',
}

/* ---- Skill categories (UI-only metadata; matches prototype) ---- */
export interface SkillCategoryDef {
  id: string
  name: string
  icon: IconName
  color: string
}

export const SKILL_CATEGORIES: SkillCategoryDef[] = [
  { id: 'amazon', name: 'Amazon 运营', icon: 'shopping-cart', color: '#f97316' },
  { id: 'data', name: '数据下载', icon: 'download', color: '#0ea5e9' },
  { id: 'ai', name: 'AI 分析', icon: 'sparkles', color: '#8b5cf6' },
  { id: 'image', name: '图像 / 媒体', icon: 'image', color: '#ec4899' },
  { id: 'utility', name: '工具', icon: 'tool', color: '#64748b' },
]

/* skill 目录卡片的粗分桶：
   ops = 业务人员日常用的；dev = 开发 / 数据侧的。
   两个桶的卡片用不同 accent 色区分。 */
export type SkillBucket = 'ops' | 'dev'

/* 每个 bucket 的成员（有序）—— 数组顺序 = section 内「用量并列时」的兜底排序（保留 CEO 指定顺序）。
   隐藏 / coming-soon 的 skill 也归桶（不影响展示，getSkillBucket 不再 fallback 误判）。 */
export const BUCKET_SKILLS: Record<SkillBucket, string[]> = {
  // 数组顺序 = 同 bucket 内「用量并列时」的兜底排序。
  // 隐藏 / coming-soon 的 skill 也要归桶（不影响展示，但避免 getSkillBucket 走 fallback 误判）。
  ops: [],
  dev: [
    'example_export',
  ],
}

export const SKILL_BUCKET: Record<string, SkillBucket> = Object.fromEntries(
  (Object.entries(BUCKET_SKILLS) as [SkillBucket, string[]][])
    .flatMap(([bucket, names]) => names.map((n) => [n, bucket] as const)),
)

export const BUCKET_META: Record<SkillBucket, { label: string; accent: string; soft: string }> = {
  ops: { label: '运营',   accent: '#f97316', soft: 'color-mix(in oklch, #f97316 14%, transparent)' },
  dev: { label: '开发',   accent: '#8b5cf6', soft: 'color-mix(in oklch, #8b5cf6 14%, transparent)' },
}

export function getSkillBucket(name: string): SkillBucket {
  return SKILL_BUCKET[name] || 'ops'
}

/** section 内兜底排序用：返回该 skill 在其 bucket 数组里的序号（CEO 指定顺序）。未登记排末尾。 */
export function skillBucketOrder(name: string): number {
  const i = BUCKET_SKILLS[getSkillBucket(name)].indexOf(name)
  return i < 0 ? 999 : i
}

/** 按「用户对该 bucket 下 skill 的累计使用次数」给 bucket 排序（多的在前；并列时 ops 在前）。
 *  usage(name) 返回该 skill 的使用次数（任务数 / 访问数皆可）。版块顺序随用量动态上移。 */
export function orderBucketsByUsage(usage: (name: string) => number): SkillBucket[] {
  const sum = (b: SkillBucket): number => BUCKET_SKILLS[b].reduce((acc, n) => acc + usage(n), 0)
  const buckets: SkillBucket[] = ['ops', 'dev']
  return [...buckets].sort((a, b) => (sum(b) - sum(a)) || (buckets.indexOf(a) - buckets.indexOf(b)))
}

/* ---- 岗位（职能角色）——与 user.role（user/admin 权限维度）正交的独立概念 ----
 *  用户管理给同事标岗位；驱动 ① skill 版块排序 ② 财务入口默认权限 ③ 财务岗折叠 Skills 区。
 *  ★独立字段（非扩展 role）：一个开发岗同事可同时是 admin 或 user。
 *  ★值用英文 key（DB varchar 友好 + 与 SkillBucket 对齐）；STAFF_ROLE_LABELS 给中文展示。
 *  这些是纯逻辑 primitive；字段落库 / admin-users 选择器 / sidebar 接线在各自组件里做。 */
export const STAFF_ROLES = ['dev', 'ops', 'finance', 'procurement'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  dev: '开发', ops: '运营', finance: '财务', procurement: '采购',
}

/* 岗位 → 该岗位主关注的 skill bucket（放最前）。开发岗 dev 在前、运营岗 ops 在前；
 *  财务/采购无分析 skill 偏好 → 默认顺序（ops 优先）。返回全 bucket 有序列表。 */
const _ROLE_PRIMARY_BUCKET: Partial<Record<StaffRole, SkillBucket>> = { dev: 'dev', ops: 'ops' }

export function orderBucketsByRole(staffRole: StaffRole | null | undefined): SkillBucket[] {
  const all: SkillBucket[] = ['ops', 'dev']
  const primary = staffRole ? _ROLE_PRIMARY_BUCKET[staffRole] : undefined
  if (!primary) return all
  return [primary, ...all.filter((b) => b !== primary)]
}

/* 财务岗位默认折叠 Skills 区：财务同事走外部财务协作台，不用这些分析 skill。
 *  sidebar 的 skillsExpanded 初值可用 !shouldCollapseSkillsByRole(staffRole)。 */
export function shouldCollapseSkillsByRole(staffRole: StaffRole | null | undefined): boolean {
  return staffRole === 'finance'
}

/* ---- Skill metadata (UI overlay on top of skills-registry.ts) ---- */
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
  /* version 与 skills/<name>/VERSION 保持一致（真值源在那个文件，改版本两边一起动）。 */
  example_export: { cat: 'utility', icon: 'file-spreadsheet', runtime: 'python', version: 'v1.0.0', featured: true, cost: '免费' },
}

/* Emoji glyph per skill — used by the big-card grid for warm/colorful look.
   Falls back to '🧩' when not mapped. */
export const SKILL_EMOJI: Record<string, string> = {
  example_export: '🧪',
}

export function getSkillEmoji(name: string): string {
  return SKILL_EMOJI[name] || '🧩'
}

/* SOP-aware variant for rendering a *task's* emoji. A SOP task's `task.skill`
   is the internal pipeline name, intentionally absent from SKILL_EMOJI, so it
   would otherwise fall to the generic 🧩. Resolve the SopDef emoji first.
   Use getSkillEmoji for catalog/skill-name contexts, getTaskEmoji for tasks. */
export function getTaskEmoji(skill: string): string {
  return SKILL_EMOJI[skill] || getSopBySkill(skill)?.emoji || '🧩'
}

/* 还没实现、但想先在目录里占位「即将上线」的 skill。 */
export const COMING_SOON_SKILLS: Array<{ name: string; displayName: string; description: string }> = []

/* 临时遮罩 set：这些 skill **实际已上线**（registry 里有、worker 也跑得了），
   但 UI 上一律显示成「即将上线」——变灰、点不动、快捷入口隐藏。
   想放开某个 skill：从这个 set 里删掉它的 name 即可，不用改别处。
   （用 set 而不是 record，是因为目前只有「遮住」这一种语义。） */
export const HIDDEN_AS_COMING_SOON: Set<string> = new Set<string>([])

export function isHiddenAsComingSoon(name: string): boolean {
  return HIDDEN_AS_COMING_SOON.has(name)
}

export const RUNTIME_LABELS: Record<SkillUIMeta['runtime'], string> = {
  python: 'Python',
  codex_cli: 'Codex CLI',
  claude_code: 'Claude Code',
  static: '静态',
}

export const RUNTIME_COLORS: Record<SkillUIMeta['runtime'], 'info' | 'teal' | 'primary' | 'neutral'> = {
  python: 'info',
  codex_cli: 'teal',
  claude_code: 'primary',
  static: 'neutral',
}

export function getSkillMeta(name: string): SkillUIMeta {
  return SKILL_UI_META[name] || { cat: 'utility', icon: 'package', runtime: 'python' }
}
