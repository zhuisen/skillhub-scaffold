import type { StaffRole } from '@/lib/ui-constants'

export type UserRole = 'user' | 'admin'
export type UserStatus = 'active' | 'disabled'
export type TaskStatus = 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'awaiting_input'
export type TaskPriority = 'low' | 'normal' | 'high'

export interface Department {
  id: number
  name: string
  createdAt: string
}

export interface User {
  id: number
  username: string
  role: UserRole
  status: UserStatus
  createdAt: string
  /* P5 */
  name?: string | null
  email?: string | null
  departmentId?: number | null
  lastActiveAt?: string | null
  avatarUrl?: string | null
  /* v1.8.0 — server-side timestamp of last 称谓 change. Used by /profile to
     decide whether the half-yearly edit window is still locked. */
  nameUpdatedAt?: string | null
  /* v2.11.0 — 财务功能入口权限（侧栏「财务功能」块是否可点）。 */
  /* v2.11.3 — 岗位（职能，正交于 role）：dev/ops/finance/procurement，见 ui-constants STAFF_ROLES。 */
  staffRole?: StaffRole | null
  /* joined */
  departmentName?: string | null
}

export interface Task {
  id: string
  skill: string
  status: TaskStatus
  userId: number
  inputParams: Record<string, unknown> | null
  inputFiles: Record<string, unknown> | null
  outputFile: string | null
  error: string | null
  progress: TaskProgress | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  /* P5 */
  title?: string | null
  priority: TaskPriority
  assignedTo?: number | null
  /* joined */
  username?: string | null
  /* v1.8.0 — submitter 称谓; falls back to username when empty. */
  name?: string | null
  assignedToName?: string | null
  /* list-summary 模式（?fields=summary，性能第二批①）服务端预计算字段：
     workload = extractWorkload(完整 inputParams)（裁剪后前端算不了）；
     inputFileCount = 文件个数（代替整个 inputFiles blob）。全量模式下缺席。 */
  workload?: { n: number; key: string } | null
  inputFileCount?: number
}

export interface TaskProgress {
  step: number
  total: number
  detail: string
  stepLabel?: string
  percent?: number
  startedAt?: string
  residual_pct?: Record<string, number>
  /* Real-time item-level progress for batch downloaders
   * （批量下载类 skill 常用）。
   * Optional — only populated mid-flight by tasks that iterate per-item. */
  itemDone?: number
  itemTotal?: number
  itemFailed?: number
  itemLabel?: string  /* e.g. 'ASIN' / '关键词' — defaults to '项' if absent */
  currentItem?: string
  currentPage?: number
  currentPageTotal?: number
  currentRows?: number
  currentUniqueKeywords?: number
  retryCount?: number
  abaRankMin?: number
  abaRankMax?: number
  /* History of in-place retry-failed runs. Appended to by /retry-failed API
   * (status='pending') and finalised by the worker on completion. UI renders
   * as a vertical list under the OverviewTab so customers can see the trail
   * of '曾重跑失败 N 个' attempts and which ASINs each one resolved. */
  retryLog?: RetryLogEntry[]
  /* 编排型 skill 会并发扇出多个外部
   * subtasks in parallel. `subTasks` carries one entry per fan-out child so the
   * UI can render a dual progress bar; `stage` tags the overall pipeline phase
   * for human-readable copy. Both optional → existing tasks remain valid. */
  subTasks?: TaskSubProgress[]
  stage?: 'preparing' | 'downloading' | 'merging' | 'analyzing' | 'done' | string
  /* v2.6.0 — schema upgrade markers populated by worker.progress.ProgressReporter.
     `lastUpdate` is the server time of the last progress write; combined with
     `serverNow` (injected by /api/tasks/[id] at response time) the UI computes
     staleness without trusting the client's local clock. */
  schemaVersion?: number
  lastUpdate?: string
  serverNow?: string
  etaSeconds?: number
  ratePerMin?: number
}

export interface TaskSubProgress {
  name: string  /* machine name, e.g. 'sales' / 'keepa' */
  label?: string  /* human label rendered in the UI */
  itemDone: number
  itemTotal: number
  itemFailed?: number
  status?: 'queued' | 'processing' | 'completed' | 'failed' | string
}

export interface RetryLogEntry {
  at: string
  asins: string[]
  status: 'pending' | 'done' | 'errored'
  finishedAt?: string
  succeeded?: string[]
  failed?: string[]
  error?: string
}

export interface SkillDefinition {
  name: string
  displayName: string
  description: string
  icon: string
  type: 'async' | 'static'
  fields: SkillField[]
  fileFields: FileField[]
}

export interface SkillField {
  name: string
  label: string
  type: 'text' | 'textarea' | 'number' | 'select' | 'boolean' | 'radio' | 'month_multi' | 'category_multi' | 'dimension_multi' | 'product_data_tagging'
  placeholder?: string
  description?: string
  required?: boolean
  default?: unknown
  /* 标记为高级参数 → split-layout(files-right) 表单里收进默认收起的「高级设置」折叠区，
     保持默认视图清爽（阈值 / 口径 / 补爬开关这类）。 */
  advanced?: boolean
  options?: { value: string | number; label: string; disabled?: boolean }[]
  /* month_multi only: extra "最近 N 天" toggle chips rendered above the month grid
     （例：lately7 / lately30）。不给则默认单个「近 30 天」chip。 */
  latelyChips?: { value: string; label: string }[]
  /* month_multi only: earliest selectable month 'YYYY-MM' (floor). Absent → 默认近 36 个月。 */
  earliestMonth?: string
  /* month_multi only: 只渲染 latelyChips，不渲染月份网格（如 ad_traffic_monthly 的
     近1年/近2年/年份 粗粒度时间窗）。 */
  chipsOnly?: boolean
}

export interface FileField {
  name: string
  label: string
  accept: string
  multiple?: boolean
  showWhen?: Record<string, unknown>
}

export interface CookieRecord {
  id: number
  userId: number
  service: string
  label: string
  cookieValue: string
  updatedAt: string
  /* P5 */
  host?: string | null
  expiresAt?: string | null
  uses: number
  dailyQuotaSales?: number
  dailyUsedSales?: number
  dailyQuotaMarket?: number
  dailyUsedMarket?: number
  dailyQuotaEkr?: number
  dailyUsedEkr?: number
  lastUsedDate?: string | null
}

export interface OutputFile {
  filename: string
  size: number
}

export interface ChainEntry {
  id: string
  version: number
  reason: string | null
  status: TaskStatus
  createdAt: string
  residualPct?: Record<string, number>
}

/* ── P5 new types ─────────────────────────────────────── */

export interface AuditLog {
  id: number
  actorUserId: number | null
  action: string
  target: string | null
  detail: string | null
  ip: string | null
  success: boolean
  createdAt: string
  /* joined */
  actorUsername?: string | null
}

export type NotificationType =
  | 'task_assigned'
  | 'task_completed'
  | 'task_failed'
  | 'mention'
  | 'system'
  | 'quota'

export interface Notification {
  id: number
  userId: number
  type: NotificationType
  title: string
  detail: string | null
  linkType: string | null
  linkId: string | null
  read: boolean
  createdAt: string
}

/* audit action constants */
export const AUDIT_ACTIONS = {
  AUTH_LOGIN: 'auth.login',
  TASK_CREATE: 'task.create',
  TASK_CANCEL: 'task.cancel',
  TASK_DELETE: 'task.delete',
  TASK_RETRY: 'task.retry',
  TASK_RESUME: 'task.resume',
  USER_CREATE: 'user.create',
  USER_ROLE_CHANGE: 'user.role_change',
  USER_TOGGLE: 'user.toggle',
  USER_PASSWORD_RESET: 'user.password_reset',
  USER_PASSWORD_CHANGE: 'user.password_change',
  USER_AVATAR_UPDATE: 'user.avatar_update',
  USER_NAME_CHANGE: 'user.name_change',
  USER_COOKIE_LIMIT_CHANGE: 'user.cookie_limit_change',
  USER_FINANCE_ACCESS_CHANGE: 'user.finance_access_change',
  COOKIE_UPSERT: 'cookie.upsert',
  COOKIE_DELETE: 'cookie.delete',
  OPS_ORPHAN_OUTPUT_SCAN: 'ops.orphan_output_scan',
} as const
