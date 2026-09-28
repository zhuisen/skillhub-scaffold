import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { auditUser } from '@/lib/audit'
import { STAFF_ROLES, type StaffRole } from '@/lib/ui-constants'

/* v2.9.0 — Admin inline-edit per-user fields.
   目前接受 name / staffRole。
   覆盖 SKILL_COOKIE_CAPS env 默认。 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '无权限' }, { status: 403 })

  const { userId: userIdStr } = await params
  const userId = Number(userIdStr)
  if (!Number.isFinite(userId) || userId <= 0) {
    return Response.json({ error: 'userId 无效' }, { status: 400 })
  }

  const body = (await request.json().catch(() => ({}))) as {
    name?: unknown
    staffRole?: unknown
  }

  const patch: { name?: string | null; staffRole?: string | null } = {}
  /* v2.10.x — 超管可编辑用户「称谓」(name)。空串 → NULL（任务视图回落 username）。
     不动 nameUpdatedAt（那是用户自助改名的 6 个月节流，超管代改不占用户配额）。 */
  if (body.name !== undefined) {
    const nm = String(body.name).trim().slice(0, 100)
    patch.name = nm || null
  }
  /* v2.11.0 — 财务功能入口权限开关（侧栏「财务功能」块）。 */
  /* v2.11.3 — 岗位（职能，正交于 role）。设岗位联动财务入口默认：财务岗默认可进、非财务岗默认不可进
     （enforce「非财务岗不能进财务功能」；管理员仍可用上面的 financeAccess 显式覆盖）。 */
  if (body.staffRole !== undefined) {
    const sr = body.staffRole === null || body.staffRole === '' ? null : String(body.staffRole)
    if (sr !== null && !STAFF_ROLES.includes(sr as StaffRole)) {
      return Response.json({ error: 'staffRole 非法（须为 dev/ops/finance/procurement 或空）' }, { status: 400 })
    }
    patch.staffRole = sr
  }

  if (Object.keys(patch).length === 0) {
    return Response.json({ error: '无可更新字段' }, { status: 400 })
  }

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 404 })

  const [updated] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      username: users.username,
      name: users.name,
    })

  if (patch.name !== undefined) {
    await auditUser(auth.userId, 'user.name_change', userId, request,
      `${user.username}: 称谓 ${user.name || '(无)'} → ${updated.name || '(无)'}`)
  }

  return Response.json(updated)
}

export async function DELETE(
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
    return Response.json({ error: '不能删除自己' }, { status: 400 })
  }

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) {
    return Response.json({ error: '用户不存在' }, { status: 404 })
  }

  await db.delete(users).where(eq(users.id, userId))
  await auditUser(auth.userId, 'user.toggle', userId, request, `deleted ${user.username}`)

  return new Response(null, { status: 204 })
}
