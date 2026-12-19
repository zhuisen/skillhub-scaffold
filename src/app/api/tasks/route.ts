import { NextRequest } from 'next/server'
import { getAuthPayload, getUserById } from '@/lib/auth'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { createMockTask, getSandboxStore } from '@/lib/data-source/mock-store'
import { fetchSkillHubTasks } from '@/lib/data-source/skillhub-api'
import { jsonWithEtag } from '@/lib/etag'
import type { Task } from '@/types'

function filterTasks(rows: Task[], sp: URLSearchParams, userId: number): Task[] {
  const status = sp.get('status')
  const skill = sp.get('skill')
  const q = (sp.get('q') ?? '').trim().toLowerCase()
  const scope = sp.get('scope')
  const mine = sp.get('mine') === '1' || scope === 'mine'

  return rows.filter((t) => {
    if (mine && t.source === 'mock' && t.userId !== userId) return false
    if (status && status !== 'all' && t.status !== status) return false
    if (skill && skill !== 'all' && t.skill !== skill) return false
    if (q) {
      const hay = `${t.id} ${t.skill} ${t.title ?? ''} ${t.name ?? ''} ${t.username ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const sp = request.nextUrl.searchParams
  const limit = Math.max(1, Math.min(200, Number.parseInt(sp.get('limit') ?? '50', 10) || 50))
  const page = Math.max(1, Number.parseInt(sp.get('page') ?? '1', 10) || 1)
  const cfg = getDataSourceConfig()

  let tasks: Task[] = []
  let source: 'mock' | 'skillhub-api' = 'mock'
  let fallbackReason: string | undefined

  if (isSkillHubApiReady(cfg)) {
    const live = await fetchSkillHubTasks({
      limit: Math.min(100, limit),
      cursor: sp.get('cursor') ?? undefined,
      mine: sp.get('mine') === '1' || sp.get('scope') === 'mine',
    })
    if (live.ok) {
      tasks = filterTasks(live.data.items, sp, auth.userId)
      source = 'skillhub-api'
    } else {
      tasks = filterTasks(getSandboxStore().tasks, sp, auth.userId)
      fallbackReason = `${live.status} · ${live.message}`
    }
  } else {
    tasks = filterTasks(getSandboxStore().tasks, sp, auth.userId)
  }

  const total = tasks.length
  const offset = (page - 1) * limit
  const paged = tasks.slice(offset, offset + limit)
  const payload = {
    tasks: paged,
    total,
    page,
    limit,
    source,
    ...(fallbackReason ? { fallbackReason } : {}),
  }

  return jsonWithEtag(request, payload)
}

export async function POST(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const user = getUserById(auth.userId)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 401 })

  let body: { skill?: string; title?: string; params?: Record<string, unknown>; priority?: Task['priority'] }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  if (!body.skill) return Response.json({ error: '缺少 skill 参数' }, { status: 400 })

  /* Always create in local sandbox only — never mutate upstream SkillHub production! */
  const task = createMockTask({
    user,
    skill: body.skill,
    title: body.title,
    params: body.params ?? {},
    priority: body.priority,
  })
  return Response.json({ id: task.id, task, source: 'mock' }, { status: 201 })
}
