import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'
import { SKILLS } from '@/lib/skills-registry'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可见' }, { status: 403 })
  const vis = getSandboxStore().skillVisibility
  return Response.json({
    items: SKILLS.map((s) => ({
      name: s.name,
      displayName: s.displayName,
      visibility: vis[s.name] ?? 'public',
    })),
  })
}

export async function POST(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可操作' }, { status: 403 })
  let body: { skill?: string; visibility?: 'public' | 'admin_only' }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  if (!body.skill) return Response.json({ error: '缺少 skill' }, { status: 400 })
  getSandboxStore().skillVisibility[body.skill] = body.visibility === 'admin_only' ? 'admin_only' : 'public'
  return Response.json({ ok: true })
}
