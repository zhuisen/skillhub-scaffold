import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { auditUser } from '@/lib/audit'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) {
    return Response.json({ error: '未登录' }, { status: 401 })
  }
  if (auth.role !== 'admin') {
    return Response.json({ error: '无权限' }, { status: 403 })
  }

  const { userId: userIdStr } = await params
  const userId = Number(userIdStr)

  if (userId === auth.userId) {
    return Response.json({ error: '不能修改自己的角色' }, { status: 400 })
  }

  const body = await request.json()
  const { role } = body as { role?: string }

  if (role !== 'user' && role !== 'admin') {
    return Response.json({ error: '角色无效，必须是 user 或 admin' }, { status: 400 })
  }

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) {
    return Response.json({ error: '用户不存在' }, { status: 404 })
  }

  const [updated] = await db
    .update(users)
    .set({ role })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      username: users.username,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
    })

  await auditUser(auth.userId, 'user.role_change', userId, request, `${user.role} → ${role}`)
  return Response.json(updated)
}
