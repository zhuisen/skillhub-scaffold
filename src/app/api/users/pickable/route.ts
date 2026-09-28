import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { and, eq, ne, asc } from 'drizzle-orm'

/* 隔空投递目标选择：任意登录用户可拉「可分享给谁」的列表 = 活跃用户，排除自己。
   只返回 id + 展示名（name→username），不含任何敏感字段。 */
export async function GET(request: NextRequest) {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const rows = await db
    .select({ id: users.id, username: users.username, name: users.name })
    .from(users)
    .where(and(eq(users.status, 'active'), ne(users.id, auth.userId)))
    .orderBy(asc(users.username))
    .limit(500)
  return Response.json({ users: rows.map((u) => ({ id: u.id, label: u.name || u.username })) })
}
