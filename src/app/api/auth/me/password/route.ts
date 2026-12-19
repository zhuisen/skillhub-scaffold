import { NextRequest } from 'next/server'
import { getAuthPayload, getUserById } from '@/lib/auth'
import { appendAudit } from '@/lib/data-source/mock-store'

async function handle(request: NextRequest): Promise<Response> {
  const payload = await getAuthPayload(request)
  if (!payload) return Response.json({ error: '未登录' }, { status: 401 })
  const user = getUserById(payload.userId)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 404 })

  let body: { newPassword?: string }
  try {
    body = (await request.json()) as { newPassword?: string }
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  if (!body.newPassword || body.newPassword.length < 6) {
    return Response.json({ error: '新密码至少 6 位' }, { status: 400 })
  }
  appendAudit({ userId: user.id, username: user.username }, 'user.password_change', `user:${user.id}`, '本地沙盒密码修改演示')
  return Response.json({ ok: true })
}

export const POST = handle
export const PATCH = handle
