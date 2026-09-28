import { NextRequest } from 'next/server'
import { getUserFromRequest, hashPassword, verifyPassword } from '@/lib/auth'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { auditUser } from '@/lib/audit'

/* PATCH /api/auth/me/password
   Body: { currentPassword, newPassword }
   Used by /profile so the customer can rotate their own password without
   admin intervention. We re-verify the current password to prevent CSRF-style
   abuse where a hijacked session could silently rotate the password and lock
   the real user out. */
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request)
  if (!user) return Response.json({ error: '未登录' }, { status: 401 })

  let body: { currentPassword?: string; newPassword?: string }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }

  const { currentPassword, newPassword } = body
  if (!currentPassword || !newPassword) {
    return Response.json({ error: '当前密码和新密码均不能为空' }, { status: 400 })
  }
  if (newPassword.length < 6) {
    return Response.json({ error: '新密码至少 6 位' }, { status: 400 })
  }
  if (newPassword === currentPassword) {
    return Response.json({ error: '新密码不能与当前密码相同' }, { status: 400 })
  }

  const ok = await verifyPassword(currentPassword, user.passwordHash)
  if (!ok) {
    return Response.json({ error: '当前密码错误' }, { status: 403 })
  }

  const passwordHash = await hashPassword(newPassword)
  await db.update(users).set({ passwordHash }).where(eq(users.id, user.id))

  await auditUser(user.id, 'user.password_change', user.id, request, 'self password change')

  /* Note: we do NOT invalidate the current session — JWT-based, can't be
     revoked centrally without a denylist. Caller can `logout()` on the client
     side if they want a clean cycle, but the existing token stays valid until
     SESSION_DAYS expiry. Documented intentionally. */
  return Response.json({ ok: true })
}
