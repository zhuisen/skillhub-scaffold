import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { AUTH_COOKIE, AUTH_COOKIE_MAX_AGE, verifyPassword, createToken, sessionCookieOptions } from '@/lib/auth'
import { eq } from 'drizzle-orm'
import { auditAuth } from '@/lib/audit'

export async function POST(request: Request) {
  const body = await request.json()
  const { username, password } = body as { username?: string; password?: string }

  if (!username || !password) {
    return Response.json({ error: '请输入用户名和密码' }, { status: 400 })
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.username, username))
    .limit(1)

  if (!user) {
    return Response.json({ error: '用户名或密码错误' }, { status: 401 })
  }

  if (user.status !== 'active') {
    return Response.json({ error: '账号已禁用' }, { status: 403 })
  }

  const valid = await verifyPassword(password, user.passwordHash)
  if (!valid) {
    await auditAuth(user.id, 'auth.login', request, false)
    return Response.json({ error: '用户名或密码错误' }, { status: 401 })
  }

  /* P5: update lastActiveAt */
  await db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, user.id))

  const accessToken = await createToken(user.id, user.role)
  await auditAuth(user.id, 'auth.login', request, true)

  const res = NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      name: user.name,
      avatarUrl: user.avatarUrl,
      nameUpdatedAt: user.nameUpdatedAt,
    },
  })
  res.cookies.set(AUTH_COOKIE, accessToken, sessionCookieOptions(request, AUTH_COOKIE_MAX_AGE))
  return res
}
