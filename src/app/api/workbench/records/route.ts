import { NextRequest } from 'next/server'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { fetchSkillHubGet } from '@/lib/data-source/skillhub-api'

export interface WorkbenchRecord {
  id: number
  no: number
  name: string
  brands: string[]
  tags: string[]
  words: string[]
  priority: string
  status: string
  statusSince: string | null
  projectType: string | null
  submitterLabel: string
  developerLabel: string
  operatorLabel: string
  commentCount: number
  createdAt: string
  updatedAt: string
  raw: Record<string, unknown>
}

function pickString(obj: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const k of keys) {
    const v = obj[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return null
}

function pickStringArray(obj: Record<string, unknown>, keys: readonly string[]): string[] {
  for (const k of keys) {
    const v = obj[k]
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
  }
  return []
}

function pickActor(obj: Record<string, unknown>, keys: readonly string[], fallback: string): string {
  for (const k of keys) {
    const v = obj[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (typeof v === 'number' && Number.isFinite(v)) return `成员 #${v}`
  }
  return fallback
}

/** Normalizes arbitrary upstream JSON records into the workbench UI contract. */
function mapRawRecord(r: Record<string, unknown>, idx: number): WorkbenchRecord {
  const numId = typeof r.id === 'number' ? r.id : Number(r.id) || idx + 1
  const numNo = typeof r.no === 'number' ? r.no : Number(r.no) || numId
  const created = pickString(r, ['created_at', 'createdAt']) ?? new Date().toISOString()
  const updated = pickString(r, ['updated_at', 'updatedAt']) ?? created
  const commentRaw = r.comment_count ?? r.commentCount ?? r.comments_count ?? 0

  return {
    id: numId,
    no: numNo,
    name: pickString(r, ['name', 'title', 'label']) ?? `#${numId}`,
    brands: pickStringArray(r, ['brands', 'categories', 'groups']),
    tags: pickStringArray(r, ['tags', 'labels']),
    words: pickStringArray(r, ['words', 'keywords']),
    priority: pickString(r, ['priority', 'level']) ?? '未分级',
    status: pickString(r, ['status', 'state']) ?? '未开发',
    statusSince: pickString(r, ['updated_at', 'updatedAt']) ?? null,
    projectType: pickString(r, ['type', 'category', 'kind']),
    submitterLabel: pickActor(r, ['creator', 'author', 'created_by'], '—'),
    developerLabel: pickActor(r, ['assignee', 'owner'], '待分配'),
    operatorLabel: pickActor(r, ['reviewer', 'maintainer'], '待分配'),
    commentCount: Number(commentRaw) || 0,
    createdAt: created,
    updatedAt: updated,
    raw: r,
  }
}

/* Generic synthetic fallback records for offline Mock mode (zero private business data) */
const MOCK_RECORDS: WorkbenchRecord[] = [
  {
    id: 1001, no: 220, name: 'Atlas Workspace Sync', brands: ['core-platform'], tags: ['sync'],
    words: ['realtime', 'webhook'], priority: '优先推进', status: '未开发',
    statusSince: '2026-12-19T03:30:00.000Z', projectType: '核心模块', submitterLabel: '示例管理员',
    developerLabel: '待分配', operatorLabel: '待分配', commentCount: 2,
    createdAt: '2026-12-19T03:30:00.000Z', updatedAt: '2026-12-19T03:30:00.000Z', raw: {},
  },
  {
    id: 1002, no: 219, name: 'Nova Report Builder', brands: ['analytics'], tags: ['export'],
    words: ['scheduled', 'csv'], priority: '保持观察', status: '开发中',
    statusSince: '2026-12-18T12:10:00.000Z', projectType: '功能迭代', submitterLabel: '示例成员',
    developerLabel: '示例管理员', operatorLabel: '待分配', commentCount: 1,
    createdAt: '2026-12-18T12:10:00.000Z', updatedAt: '2026-12-18T12:10:00.000Z', raw: {},
  },
  {
    id: 1003, no: 218, name: 'Prism Pipeline Runner', brands: ['automation'], tags: ['batch'],
    words: ['queue', 'retry'], priority: '已完成开发', status: '开发完毕',
    statusSince: '2026-12-17T09:15:00.000Z', projectType: '核心模块', submitterLabel: '示例成员',
    developerLabel: '示例成员', operatorLabel: '示例管理员', commentCount: 4,
    createdAt: '2026-12-17T09:15:00.000Z', updatedAt: '2026-12-18T08:00:00.000Z', raw: {},
  },
  {
    id: 1004, no: 217, name: 'Orbit Data Connector', brands: ['integrations'], tags: ['readonly'],
    words: ['adapter'], priority: '暂缓处理', status: '淘汰',
    statusSince: '2026-12-16T06:40:00.000Z', projectType: null, submitterLabel: '示例管理员',
    developerLabel: '待分配', operatorLabel: '待分配', commentCount: 0,
    createdAt: '2026-12-16T06:40:00.000Z', updatedAt: '2026-12-16T06:40:00.000Z', raw: {},
  },
  {
    id: 1005, no: 216, name: 'Pulse Alert Console', brands: ['observability'], tags: ['alerts'],
    words: ['digest', 'threshold'], priority: '合并讨论', status: '未开发',
    statusSince: '2026-12-15T11:20:00.000Z', projectType: '探索原型', submitterLabel: '示例成员',
    developerLabel: '待分配', operatorLabel: '待分配', commentCount: 3,
    createdAt: '2026-12-15T11:20:00.000Z', updatedAt: '2026-12-15T11:20:00.000Z', raw: {},
  },
]

const g = globalThis as unknown as {
  __workbenchLocalExtra?: WorkbenchRecord[]
  __workbenchStatsCache?: { at: number; path: string; byStatus: Record<string, number>; byPriority: Record<string, number>; total: number }
}

function summarize(items: readonly WorkbenchRecord[], reportedTotal?: number) {
  const byStatus: Record<string, number> = {}
  const byPriority: Record<string, number> = {}
  for (const r of items) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1
    byPriority[r.priority] = (byPriority[r.priority] ?? 0) + 1
  }
  return { byStatus, byPriority, total: reportedTotal ?? items.length }
}

async function loadUpstreamStats(
  cfg: ReturnType<typeof getDataSourceConfig>,
  endpointPath: string,
  firstPageItems: WorkbenchRecord[],
  total: number,
) {
  if (
    g.__workbenchStatsCache &&
    g.__workbenchStatsCache.path === endpointPath &&
    Date.now() - g.__workbenchStatsCache.at < 30_000 &&
    g.__workbenchStatsCache.total === total
  ) {
    return g.__workbenchStatsCache
  }
  const collected: WorkbenchRecord[] = []
  const maxPages = Math.min(4, Math.max(1, Math.ceil(total / 50)))
  const pages = await Promise.all(
    Array.from({ length: maxPages }, (_, idx) =>
      fetchSkillHubGet<{ items?: Array<Record<string, unknown>>; total?: number }>(endpointPath, { page: idx + 1, size: 50 }, cfg),
    ),
  )
  for (const p of pages) {
    if (p.ok && Array.isArray(p.data.items)) {
      p.data.items.forEach((item, idx) => collected.push(mapRawRecord(item, idx)))
    }
  }
  const base = collected.length > 0 ? collected : firstPageItems
  const stats = summarize(base, total)
  g.__workbenchStatsCache = { at: Date.now(), path: endpointPath, ...stats }
  return stats
}

export async function GET(request: NextRequest): Promise<Response> {
  const sp = request.nextUrl.searchParams
  const page = Math.max(1, Number.parseInt(sp.get('page') ?? '1', 10) || 1)
  const rawSize = Number.parseInt(sp.get('size') ?? '20', 10) || 20
  const size = rawSize === 10 || rawSize === 50 ? rawSize : 20
  const status = sp.get('status') ?? ''
  const prio = sp.get('prio') ?? ''
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''
  const q = (sp.get('q') ?? '').trim()

  const cfg = getDataSourceConfig()
  if (isSkillHubApiReady(cfg) && cfg.workbenchPath) {
    const res = await fetchSkillHubGet<{ items?: Array<Record<string, unknown>>; total?: number; page?: number; size?: number }>(
      cfg.workbenchPath,
      {
        page,
        size,
        ...(status ? { status } : {}),
        ...(prio ? { prio } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(q ? { q } : {}),
      },
      cfg,
    )
    if (res.ok) {
      const mapped = (res.data.items ?? []).map(mapRawRecord)
      const total = typeof res.data.total === 'number' ? res.data.total : mapped.length
      const hasFilters = Boolean(status || prio || from || to || q)
      const stats = hasFilters ? summarize(mapped, total) : await loadUpstreamStats(cfg, cfg.workbenchPath, mapped, total)
      return Response.json({
        items: mapped,
        total,
        page,
        size,
        source: 'skillhub-api',
        readOnly: true,
        stats,
      })
    }
  }

  const extra = g.__workbenchLocalExtra ?? []
  const all = [...extra, ...MOCK_RECORDS]
  const filtered = all.filter((r) => {
    if (status && r.status !== status) return false
    if (prio && r.priority !== prio) return false
    if (from && r.createdAt.slice(0, 10) < from) return false
    if (to && r.createdAt.slice(0, 10) > to) return false
    if (q) {
      const hay = `${r.no} ${r.name} ${r.brands.join(' ')} ${r.words.join(' ')}`.toLowerCase()
      if (!hay.includes(q.toLowerCase())) return false
    }
    return true
  })

  const offset = (page - 1) * size
  return Response.json({
    items: filtered.slice(offset, offset + size),
    total: filtered.length,
    page,
    size,
    source: 'mock',
    readOnly: false,
    stats: summarize(all, all.length),
  })
}

export async function POST(request: NextRequest): Promise<Response> {
  let body: { name?: string; brand?: string; priority?: string; status?: string; projectType?: string }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  const name = (body.name ?? '').trim()
  if (!name) return Response.json({ error: '名称必填' }, { status: 400 })

  const extra = g.__workbenchLocalExtra ?? []
  const nextNo = 221 + extra.length
  const now = new Date().toISOString()
  const rec: WorkbenchRecord = {
    id: 2000 + extra.length,
    no: nextNo,
    name,
    brands: body.brand?.trim() ? [body.brand.trim()] : [],
    tags: [],
    words: [],
    priority: body.priority || '优先推进',
    status: body.status || '未开发',
    statusSince: now,
    projectType: body.projectType?.trim() || null,
    submitterLabel: '本地沙盒',
    developerLabel: '待分配',
    operatorLabel: '待分配',
    commentCount: 0,
    createdAt: now,
    updatedAt: now,
    raw: { localSandbox: true },
  }
  g.__workbenchLocalExtra = [rec, ...extra]
  return Response.json({ item: rec, localOnly: true }, { status: 201 })
}
