import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { appendAudit, getSandboxStore } from '@/lib/data-source/mock-store'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可操作' }, { status: 403 })
  const id = Number((await context.params).userId)
  const user = getSandboxStore().users.find((u) => u.id === id)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 404 })
  let body: { role?: 'admin' | 'user' } = {}
  try {
    body = (await request.json()) as typeof body
  } catch {
    /* ignore */
  }
  user.role = body.role === 'admin' ? 'admin' : 'user'
  appendAudit({ userId: auth.userId, username: auth.username }, 'user.role_change', `user:${id}`, user.role)
  return Response.json({ user })
}
