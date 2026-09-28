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
    return Response.json({ error: '不能禁用自己的账号' }, { status: 400 })
  }

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) {
    return Response.json({ error: '用户不存在' }, { status: 404 })
  }

  const newStatus = user.status === 'active' ? 'disabled' : 'active'

  const [updated] = await db
    .update(users)
    .set({ status: newStatus })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      username: users.username,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
    })

  await auditUser(auth.userId, 'user.toggle', userId, request, `${user.status} → ${newStatus}`)
  return Response.json(updated)
}
