import { NextRequest } from 'next/server'
import { getUserFromRequest } from '@/lib/auth'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { auditUser } from '@/lib/audit'

const MAX_NAME_LEN = 30
const SIX_MONTHS_MS = 1000 * 60 * 60 * 24 * 30 * 6

/* Reject ASCII control chars (NUL through US, plus DEL) so newlines / tabs /
   zero-width gremlins can't sneak into a display name and break renderers. */
function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}

/* PATCH /api/auth/me/name
   Body: { name: string | null } — null/empty clears the 称谓.
   Throttle: caller may change name at most once every 6 months (incl. clear).
   Locked → 423 with `unlockAt` ISO so the UI can show "x 天后可再次修改". */
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request)
  if (!user) return Response.json({ error: '未登录' }, { status: 401 })

  let body: { name?: unknown }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }

  const raw = body.name
  if (raw !== null && raw !== undefined && typeof raw !== 'string') {
    return Response.json({ error: '称谓格式错误' }, { status: 400 })
  }
  const next = typeof raw === 'string' ? raw.trim() : null
  if (next && next.length > MAX_NAME_LEN) {
    return Response.json({ error: `称谓不能超过 ${MAX_NAME_LEN} 个字符` }, { status: 400 })
  }
  if (next && hasControlChar(next)) {
    return Response.json({ error: '称谓包含非法字符' }, { status: 400 })
  }
  const normalized = next ? next : null

  const current = user.name ?? null
  if (normalized === current) {
    return Response.json({ ok: true, unchanged: true })
  }

  const lastChanged = user.nameUpdatedAt ? new Date(user.nameUpdatedAt).getTime() : 0
  if (lastChanged > 0 && Date.now() - lastChanged < SIX_MONTHS_MS) {
    const unlockAt = new Date(lastChanged + SIX_MONTHS_MS).toISOString()
    return Response.json({ error: '称谓 6 个月内只能修改一次', unlockAt }, { status: 423 })
  }

  const now = new Date()
  await db
    .update(users)
    .set({ name: normalized, nameUpdatedAt: now })
    .where(eq(users.id, user.id))

  await auditUser(
    user.id,
    'user.name_change',
    user.id,
    request,
    `name=${normalized ?? '<cleared>'}`,
  )

  return Response.json({
    ok: true,
    name: normalized,
    nameUpdatedAt: now.toISOString(),
  })
}
