import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser, hashPassword } from '@/lib/auth'
import { db } from '@/lib/db'
import { users, tasks } from '@/lib/db/schema'
import { desc, eq, sql } from 'drizzle-orm'
import { auditUser } from '@/lib/audit'

export async function GET(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '无权限' }, { status: 403 })

  /* Single LEFT JOIN + COUNT — avoids N+1 task lookups for the table.
     COALESCE because users without any task get NULL → coerce to 0. */
  const allUsers = await db.select({
    id: users.id,
    username: users.username,
    role: users.role,
    status: users.status,
    createdAt: users.createdAt,
    name: users.name,
    nameUpdatedAt: users.nameUpdatedAt,
    email: users.email,
    departmentId: users.departmentId,
    lastActiveAt: users.lastActiveAt,
    avatarUrl: users.avatarUrl,
    staffRole: users.staffRole,
    taskCount: sql<number>`COALESCE(COUNT(${tasks.id}) FILTER (WHERE ${tasks.deletedAt} IS NULL), 0)::int`,
  })
    .from(users)
    .leftJoin(tasks, eq(tasks.userId, users.id))
    .groupBy(users.id)
    .orderBy(desc(users.createdAt))

  return Response.json(allUsers)
}

export async function POST(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '无权限' }, { status: 403 })

  const body = await request.json()
  const { username, password, role, name, email } = body as {
    username?: string
    password?: string
    role?: string
    name?: string
    email?: string
  }

  if (!username || username.length < 2 || username.length > 50) {
    return Response.json({ error: '用户名需 2-50 个字符' }, { status: 400 })
  }
  if (!password || password.length < 6) {
    return Response.json({ error: '密码至少 6 位' }, { status: 400 })
  }
  if (role && role !== 'user' && role !== 'admin') {
    return Response.json({ error: '角色无效' }, { status: 400 })
  }

  const passwordHash = await hashPassword(password)

  try {
    const [newUser] = await db.insert(users).values({
      username,
      passwordHash,
      role: role || 'user',
      name: name || null,
      email: email || null,
    }).returning({
      id: users.id,
      username: users.username,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
      name: users.name,
      email: users.email,
    })

    await auditUser(auth.userId, 'user.create', newUser.id, request, `username=${username}`)
    return Response.json(newUser, { status: 201 })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : ''
    if (msg.includes('unique') || msg.includes('duplicate')) {
      return Response.json({ error: '用户名已存在' }, { status: 409 })
    }
    return Response.json({ error: '创建失败' }, { status: 500 })
  }
}
