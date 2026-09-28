import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { notifications } from '@/lib/db/schema'
import { eq, and, desc, sql } from 'drizzle-orm'

export async function GET(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { searchParams } = request.nextUrl
  const limit = Math.min(Number(searchParams.get('limit')) || 50, 200)
  const offset = Number(searchParams.get('offset')) || 0
  const unreadOnly = searchParams.get('unread') === '1'

  const conditions = [eq(notifications.userId, auth.userId)]
  if (unreadOnly) conditions.push(eq(notifications.read, false))

  const where = and(...conditions)

  const [rows, countResult] = await Promise.all([
    db.select().from(notifications).where(where)
      .orderBy(desc(notifications.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(notifications).where(where),
  ])

  return Response.json({
    notifications: rows,
    total: Number(countResult[0].count),
    limit,
    offset,
  })
}

export async function PATCH(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const body = await request.json() as { id?: number; markAllRead?: boolean }

  if (body.markAllRead) {
    await db.update(notifications).set({ read: true })
      .where(and(eq(notifications.userId, auth.userId), eq(notifications.read, false)))
    return Response.json({ ok: true, updated: 'all' })
  }

  if (!body.id) return Response.json({ error: '缺少 id' }, { status: 400 })

  const [updated] = await db.update(notifications).set({ read: true })
    .where(and(eq(notifications.id, body.id), eq(notifications.userId, auth.userId)))
    .returning()

  if (!updated) return Response.json({ error: '通知不存在' }, { status: 404 })
  return Response.json(updated)
}
