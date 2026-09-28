import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { auditLogs, users } from '@/lib/db/schema'
import { eq, and, desc, sql, ilike } from 'drizzle-orm'

export async function GET(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '无权限' }, { status: 403 })

  const { searchParams } = request.nextUrl
  const limit = Math.min(Number(searchParams.get('limit')) || 50, 200)
  const offset = Number(searchParams.get('offset')) || 0
  const action = searchParams.get('action')
  const userId = searchParams.get('userId')
  const q = searchParams.get('q')

  const conditions = []
  if (action) conditions.push(eq(auditLogs.action, action))
  if (userId) conditions.push(eq(auditLogs.actorUserId, Number(userId)))
  if (q) conditions.push(ilike(auditLogs.detail, `%${q}%`))

  const where = conditions.length > 0 ? and(...conditions) : undefined

  const [rows, countResult] = await Promise.all([
    db.select({
      id: auditLogs.id,
      actorUserId: auditLogs.actorUserId,
      action: auditLogs.action,
      target: auditLogs.target,
      detail: auditLogs.detail,
      ip: auditLogs.ip,
      success: auditLogs.success,
      createdAt: auditLogs.createdAt,
      actorUsername: users.username,
    })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ count: sql<number>`count(*)` }).from(auditLogs).where(where),
  ])

  return Response.json({
    logs: rows,
    total: Number(countResult[0].count),
    limit,
    offset,
  })
}
