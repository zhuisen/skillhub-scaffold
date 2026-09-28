import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser, hashPassword } from '@/lib/auth'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { logAudit, getClientIp } from '@/lib/audit'

/* PATCH /api/admin/users/<id>/password
   Body: { password }
   Admin-only forced reset (no current-password check). Used by the
   /admin/users page when a customer locks themselves out. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '无权限' }, { status: 403 })

  const { userId: userIdStr } = await params
  const userId = Number(userIdStr)
  if (!Number.isFinite(userId)) return Response.json({ error: '用户 ID 无效' }, { status: 400 })

  let body: { password?: string }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }

  const password = body.password
  if (!password || password.length < 6) {
    return Response.json({ error: '密码至少 6 位' }, { status: 400 })
  }

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!target) return Response.json({ error: '用户不存在' }, { status: 404 })

  const passwordHash = await hashPassword(password)
  await db.update(users).set({ passwordHash }).where(eq(users.id, userId))

  await logAudit({
    actorUserId: auth.userId,
    action: 'user.password_reset',
    target: String(userId),
    detail: `admin reset password for ${target.username}`,
    ip: getClientIp(request),
  })

  return Response.json({ ok: true })
}
