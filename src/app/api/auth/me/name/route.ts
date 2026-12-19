import { NextRequest } from 'next/server'
import { getAuthPayload, getUserById } from '@/lib/auth'
import { appendAudit } from '@/lib/data-source/mock-store'

export async function PATCH(request: NextRequest): Promise<Response> {
  const payload = await getAuthPayload(request)
  if (!payload) return Response.json({ error: '未登录' }, { status: 401 })
  const user = getUserById(payload.userId)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 404 })

  let body: { name?: string }
  try {
    body = (await request.json()) as { name?: string }
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  const name = (body.name ?? '').trim()
  if (!name || name.length > 40) {
    return Response.json({ error: '昵称需在 1–40 个字符之间' }, { status: 400 })
  }
  user.name = name
  user.nameUpdatedAt = new Date().toISOString()
  appendAudit({ userId: user.id, username: user.username }, 'user.name_change', `user:${user.id}`, name)
  return Response.json({ user })
}
