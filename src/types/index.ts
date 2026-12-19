import type { StaffRole } from '@/lib/ui-constants'

export type UserRole = 'user' | 'admin'
export type UserStatus = 'active' | 'disabled'
export type TaskStatus = 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'awaiting_input'
export type TaskPriority = 'low' | 'normal' | 'high'
export type DataSourceMode = 'mock' | 'skillhub-api'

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
  name?: string | null
  email?: string | null
  departmentId?: number | null
  lastActiveAt?: string | null
  avatarUrl?: string | null
  nameUpdatedAt?: string | null
  staffRole?: StaffRole | null
  departmentName?: string | null
}

export interface DeviceTokenSummary {
  id: number
  name: string
  createdAt: string
  lastUsedAt: string | null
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
  title?: string | null
  priority: TaskPriority
  assignedTo?: number | null
  username?: string | null
  name?: string | null
  assignedToName?: string | null
  workload?: { n: number; key: string } | null
  inputFileCount?: number
  /** Marks where this task record originated (local mock vs live read-only SkillHub Open API). */
  source?: DataSourceMode
}

export interface TaskProgress {
  step: number
  total: number
  detail: string
  stepLabel?: string
  percent?: number
  startedAt?: string
  residual_pct?: Record<string, number>
  itemDone?: number
  itemTotal?: number
  itemFailed?: number
  itemLabel?: string
  currentItem?: string
  currentPage?: number
  currentPageTotal?: number
  currentRows?: number
  currentUniqueKeywords?: number
  retryCount?: number
  rankMin?: number
  rankMax?: number
  retryLog?: RetryLogEntry[]
  subTasks?: TaskSubProgress[]
  stage?: 'preparing' | 'downloading' | 'merging' | 'analyzing' | 'done' | string
  schemaVersion?: number
  lastUpdate?: string
  serverNow?: string
  etaSeconds?: number
  ratePerMin?: number
}

export interface TaskSubProgress {
  name: string
  label?: string
  itemDone: number
  itemTotal: number
  itemFailed?: number
  status?: 'queued' | 'processing' | 'completed' | 'failed' | string
}

export interface RetryLogEntry {
  at: string
  items: string[]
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
  needsFiles?: boolean
  source?: DataSourceMode
}

export interface SkillField {
  name: string
  label: string
  type: 'text' | 'textarea' | 'number' | 'select' | 'boolean' | 'radio' | 'month_multi' | 'category_multi' | 'dimension_multi'
  placeholder?: string
  description?: string
  required?: boolean
  default?: unknown
  advanced?: boolean
  options?: { value: string | number; label: string; disabled?: boolean }[]
  latelyChips?: { value: string; label: string }[]
  earliestMonth?: string
  chipsOnly?: boolean
}

export interface FileField {
  name: string
  label: string
  accept: string
  multiple?: boolean
  showWhen?: Record<string, unknown>
}

export interface OutputFile {
  filename: string
  size: number
  downloadUrl?: string
  expiresAt?: string
}

export interface ChainEntry {
  id: string
  version: number
  reason: string | null
  status: TaskStatus
  createdAt: string
  residualPct?: Record<string, number>
}

export interface AuditLog {
  id: number
  actorUserId: number | null
  action: string
  target: string | null
  detail: string | null
  ip: string | null
  success: boolean
  createdAt: string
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

export interface ApiProbeResult {
  code: string
  label: string
  path: string
  status: number
  granted: boolean
  itemCount?: number
  sampleKeys?: string[]
  reason?: string
}

export interface DataSourceStatus {
  mode: DataSourceMode
  configured: boolean
  readOnly: true
  upstreamHost: string | null
  probes: ApiProbeResult[]
  checkedAt: string
}

export interface UiPrefs {
  look?: { theme?: 'light' | 'dark' | 'system' }
  chrome?: { sidebarWidth?: number; sidebarCollapsed?: boolean }
  nav?: {
    expanded?: Record<string, boolean>
    hidden?: string[]
    pinned?: string[]
    order?: string[]
  }
  dash?: { range?: string }
  tabs?: Array<{ path: string; label: string; scrollY?: number }>
  guides?: Record<string, boolean>
  colOrder?: Record<string, string[]>
}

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
  DEVICE_TOKEN_CREATE: 'device_token.create',
  DEVICE_TOKEN_REVOKE: 'device_token.revoke',
} as const
