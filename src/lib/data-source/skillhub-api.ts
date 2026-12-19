/**
 * Server-only, strictly READ-ONLY adapter for an upstream versioned Open API (`/api/v1/...`).
 *
 * Security invariants:
 * 1. Only GET requests are ever sent upstream; mutations are forbidden.
 * 2. Every path is validated against a strict regex + configurable deny prefixes.
 * 3. API keys are injected only in server-side Authorization headers and never returned or logged.
 * 4. Unconfigured or ungranted (403) endpoints return typed errors so callers fall back to mock data.
 */
import type { ApiProbeResult, OutputFile, SkillDefinition, SkillField, Task, TaskStatus } from '@/types'
import { getDataSourceConfig, isSkillHubApiReady, type ServerDataSourceConfig } from './config'

/** Default blocked upstream prefixes; extend via UPSTREAM_DENY_PREFIXES in local .env.local. */
export const DEFAULT_DENIED_PREFIXES: readonly string[] = ['/api/v1/admin']

const SAFE_VERSIONED_API_PATH_RE = /^\/api\/v\d+\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9._-]+)*$/

export interface UpstreamOk<T> {
  ok: true
  status: number
  data: T
}

export interface UpstreamErr {
  ok: false
  status: number
  code: string
  message: string
}

export type UpstreamResult<T> = UpstreamOk<T> | UpstreamErr

/** Validates and normalizes a versioned `/api/vN/...` path. Rejects traversal, non-versioned, or denied prefixes. */
export function validateUpstreamV1Path(
  rawPath: string,
  extraDeniedPrefixes: readonly string[] = [],
): { ok: true; path: string } | { ok: false; reason: string } {
  const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
  if (path.includes('..') || path.includes('\\') || path.includes('?') || path.includes('#')) {
    return { ok: false, reason: '非法路径字符' }
  }
  if (!SAFE_VERSIONED_API_PATH_RE.test(path)) {
    return { ok: false, reason: '只允许访问版本化只读开放接口路径（/api/v*/...）' }
  }
  const lower = path.toLowerCase()
  const blocked = [...DEFAULT_DENIED_PREFIXES, ...extraDeniedPrefixes]
  for (const denied of blocked) {
    const norm = denied.trim().toLowerCase().replace(/\/+$/, '')
    if (!norm) continue
    if (lower === norm || lower.startsWith(`${norm}/`)) {
      return { ok: false, reason: '该路径已被只读代理策略屏蔽' }
    }
  }
  return { ok: true, path }
}

/** Strips any accidental bearer token from upstream error strings before returning to UI. */
export function sanitizeUpstreamError(msg: string): string {
  const keyPrefix = ['shk', ''].join('_')
  const devPrefix = ['skd', ''].join('_')
  const keyRe = new RegExp(`${keyPrefix}[A-Za-z0-9_-]+`, 'g')
  const devRe = new RegExp(`${devPrefix}[A-Za-z0-9_-]+`, 'g')
  return msg
    .replace(keyRe, '[REDACTED_KEY]')
    .replace(devRe, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .slice(0, 300)
}

export async function fetchSkillHubGet<T>(
  rawPath: string,
  searchParams?: URLSearchParams | Record<string, string | number | undefined>,
  cfg: ServerDataSourceConfig = getDataSourceConfig(),
): Promise<UpstreamResult<T>> {
  if (!isSkillHubApiReady(cfg)) {
    return { ok: false, status: 503, code: 'unconfigured', message: '未配置上游 API 地址或只读密钥' }
  }
  const checked = validateUpstreamV1Path(rawPath, cfg.denyPrefixes)
  if (!checked.ok) {
    return { ok: false, status: 400, code: 'invalid_path', message: checked.reason }
  }

  const url = new URL(`${cfg.upstreamBase}${checked.path}`)
  if (searchParams instanceof URLSearchParams) {
    searchParams.forEach((v, k) => {
      if (k && v !== '') url.searchParams.append(k, v)
    })
  } else if (searchParams) {
    for (const [k, v] of Object.entries(searchParams)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v))
    }
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs)
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.apiKey!}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: ctrl.signal,
    })
    const text = await res.text()
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
    if (!res.ok) {
      const errObj = (parsed && typeof parsed === 'object' && 'error' in parsed
        ? (parsed as { error?: { code?: string; message?: string } | string }).error
        : null)
      const code = typeof errObj === 'object' && errObj?.code ? errObj.code : `http_${res.status}`
      const rawMsg =
        typeof errObj === 'object' && errObj?.message
          ? errObj.message
          : typeof errObj === 'string'
            ? errObj
            : `上游接口返回 ${res.status}`
      return { ok: false, status: res.status, code, message: sanitizeUpstreamError(rawMsg) }
    }
    return { ok: true, status: res.status, data: parsed as T }
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError'
      ? `上游请求超时（>${cfg.timeoutMs}ms）`
      : '无法连接到上游开放接口'
    return { ok: false, status: 502, code: 'upstream_unreachable', message: msg }
  } finally {
    clearTimeout(timer)
  }
}

/* ── Generic Open API shape mappers ──────────────────────────────────────── */

interface V1Task {
  id: string
  skill: string
  title?: string | null
  status: string
  progress?: number | null
  error?: string | null
  created_at: string
  started_at?: string | null
  finished_at?: string | null
}

function normalizeTaskStatus(raw: string): TaskStatus {
  const s = raw.toLowerCase()
  if (s === 'queued' || s === 'pending') return 'queued'
  if (s === 'processing' || s === 'running') return 'processing'
  if (s === 'completed' || s === 'succeeded' || s === 'done') return 'completed'
  if (s === 'failed' || s === 'error') return 'failed'
  if (s === 'cancelled' || s === 'canceled') return 'cancelled'
  if (s === 'awaiting_input' || s === 'waiting') return 'awaiting_input'
  return 'queued'
}

export function mapV1Task(row: V1Task): Task {
  const status = normalizeTaskStatus(row.status)
  const pct = typeof row.progress === 'number' ? Math.max(0, Math.min(100, Math.round(row.progress))) : (status === 'completed' ? 100 : 0)
  return {
    id: row.id,
    skill: row.skill,
    status,
    userId: 1,
    inputParams: null,
    inputFiles: null,
    outputFile: null,
    error: row.error ?? null,
    progress: {
      step: status === 'completed' ? 3 : status === 'processing' ? 2 : 1,
      total: 3,
      percent: pct,
      detail: status === 'completed' ? '已完成（来自上游只读接口）' : status === 'failed' ? (row.error ?? '任务失败') : '实时同步自上游只读接口',
      stepLabel: status === 'completed' ? '已完成' : status === 'processing' ? '处理中' : status === 'awaiting_input' ? '等待人工确认' : '排队中',
    },
    createdAt: row.created_at,
    startedAt: row.started_at ?? null,
    finishedAt: row.finished_at ?? null,
    title: row.title ?? null,
    priority: 'normal',
    username: 'api-user',
    name: 'Upstream API',
    source: 'skillhub-api',
  }
}

interface V1Skill {
  key: string
  name: string
  description?: string
  needs_files?: boolean
  params_schema?: {
    properties?: Record<string, {
      type?: string
      title?: string
      description?: string
      enum?: Array<string | number>
      default?: unknown
    }>
    required?: string[]
  }
}

export function mapV1Skill(row: V1Skill): SkillDefinition {
  const props = row.params_schema?.properties ?? {}
  const reqSet = new Set(row.params_schema?.required ?? [])
  const fields: SkillField[] = Object.entries(props).map(([key, spec]) => {
    const label = spec.title || key
    if (Array.isArray(spec.enum) && spec.enum.length > 0) {
      return {
        name: key,
        label,
        type: spec.enum.length <= 3 ? 'radio' : 'select',
        description: spec.description,
        required: reqSet.has(key),
        default: spec.default,
        options: spec.enum.map((v) => ({ value: v, label: String(v) })),
      }
    }
    if (spec.type === 'boolean') {
      return { name: key, label, type: 'boolean', description: spec.description, required: reqSet.has(key), default: spec.default }
    }
    if (spec.type === 'number' || spec.type === 'integer') {
      return { name: key, label, type: 'number', description: spec.description, required: reqSet.has(key), default: spec.default }
    }
    return {
      name: key,
      label,
      type: key.includes('list') || key.includes('items') || key.includes('text') ? 'textarea' : 'text',
      description: spec.description,
      required: reqSet.has(key),
      default: spec.default,
    }
  })

  return {
    name: row.key,
    displayName: row.name || row.key,
    description: row.description || '来自上游开放接口的只读技能定义',
    icon: 'zap',
    type: 'async',
    fields,
    fileFields: [],
    needsFiles: Boolean(row.needs_files),
    source: 'skillhub-api',
  }
}

export async function fetchSkillHubSkills(
  cfg: ServerDataSourceConfig = getDataSourceConfig(),
): Promise<UpstreamResult<SkillDefinition[]>> {
  if (!cfg.skillsPath) {
    return { ok: false, status: 503, code: 'unconfigured', message: '未配置 UPSTREAM_SKILLS_PATH' }
  }
  const res = await fetchSkillHubGet<{ items?: V1Skill[] }>(cfg.skillsPath, undefined, cfg)
  if (!res.ok) return res
  return { ok: true, status: res.status, data: (res.data.items ?? []).map(mapV1Skill) }
}

export async function fetchSkillHubTasks(
  opts: { limit?: number; cursor?: string; mine?: boolean } = {},
  cfg: ServerDataSourceConfig = getDataSourceConfig(),
): Promise<UpstreamResult<{ items: Task[]; nextCursor: string | null }>> {
  if (!cfg.tasksPath) {
    return { ok: false, status: 503, code: 'unconfigured', message: '未配置 UPSTREAM_TASKS_PATH' }
  }
  const res = await fetchSkillHubGet<{ items?: V1Task[]; next_cursor?: string | null }>(
    cfg.tasksPath,
    {
      limit: opts.limit ?? 50,
      cursor: opts.cursor,
      mine: opts.mine ? '1' : undefined,
    },
    cfg,
  )
  if (!res.ok) return res
  return {
    ok: true,
    status: res.status,
    data: {
      items: (res.data.items ?? []).map(mapV1Task),
      nextCursor: res.data.next_cursor ?? null,
    },
  }
}

export async function fetchSkillHubTask(
  taskId: string,
  cfg: ServerDataSourceConfig = getDataSourceConfig(),
): Promise<UpstreamResult<Task>> {
  if (!cfg.tasksPath) {
    return { ok: false, status: 503, code: 'unconfigured', message: '未配置 UPSTREAM_TASKS_PATH' }
  }
  const res = await fetchSkillHubGet<V1Task>(`${cfg.tasksPath}/${encodeURIComponent(taskId)}`, undefined, cfg)
  if (!res.ok) return res
  return { ok: true, status: res.status, data: mapV1Task(res.data) }
}

export async function fetchSkillHubArtifacts(
  taskId: string,
  cfg: ServerDataSourceConfig = getDataSourceConfig(),
): Promise<UpstreamResult<OutputFile[]>> {
  if (!cfg.tasksPath) {
    return { ok: false, status: 503, code: 'unconfigured', message: '未配置 UPSTREAM_TASKS_PATH' }
  }
  const res = await fetchSkillHubGet<{ items?: Array<{ name: string; size?: number; download_url?: string; expires_at?: string }> }>(
    `${cfg.tasksPath}/${encodeURIComponent(taskId)}/artifacts`,
    undefined,
    cfg,
  )
  if (!res.ok) return res
  return {
    ok: true,
    status: res.status,
    data: (res.data.items ?? []).map((a) => ({
      filename: a.name,
      size: a.size ?? 0,
      downloadUrl: a.download_url,
      expiresAt: a.expires_at,
    })),
  }
}

/* ── Capability Probe (driven solely by local .env.local config) ─────────── */

interface ProbeCache {
  at: number
  keyHash: string
  probes: ApiProbeResult[]
}

const g = globalThis as unknown as { __skillhubProbeCache?: ProbeCache }

export async function probeSkillHubCapabilities(force = false): Promise<ApiProbeResult[]> {
  const cfg = getDataSourceConfig()
  if (!isSkillHubApiReady(cfg)) return []

  const uniquePaths = Array.from(
    new Set([
      ...cfg.probePaths,
      ...(cfg.workbenchPath ? [cfg.workbenchPath] : []),
      ...(cfg.skillsPath ? [cfg.skillsPath] : []),
      ...(cfg.tasksPath ? [cfg.tasksPath] : []),
    ]),
  )
  if (uniquePaths.length === 0) return []

  const sig = `${cfg.upstreamBase}|${cfg.apiKey?.slice(-6) ?? ''}|${uniquePaths.join(',')}`
  if (!force && g.__skillhubProbeCache && g.__skillhubProbeCache.keyHash === sig && Date.now() - g.__skillhubProbeCache.at < 30_000) {
    return g.__skillhubProbeCache.probes
  }

  const probes = await Promise.all(
    uniquePaths.map(async (path, idx): Promise<ApiProbeResult> => {
      const label = path.split('/').filter(Boolean).slice(-2).join('/') || `endpoint-${idx + 1}`
      const res = await fetchSkillHubGet<{ items?: Array<Record<string, unknown>> }>(path, { page: 1, size: 10 }, cfg)
      if (res.ok) {
        const items = Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data)
            ? (res.data as Array<Record<string, unknown>>)
            : []
        return {
          code: `probe_${idx}`,
          label,
          path,
          status: res.status,
          granted: true,
          itemCount: items.length,
          sampleKeys: items[0] && typeof items[0] === 'object' ? Object.keys(items[0]).slice(0, 12) : [],
        }
      }
      return {
        code: `probe_${idx}`,
        label,
        path,
        status: res.status,
        granted: false,
        reason: res.message,
      }
    }),
  )

  g.__skillhubProbeCache = { at: Date.now(), keyHash: sig, probes }
  return probes
}
