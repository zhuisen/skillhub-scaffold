import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { hashPassword } from '@/lib/auth'
import { count } from 'drizzle-orm'

type RegistrationMode = 'first-admin-only' | 'invite' | 'disabled'

function readMode(): RegistrationMode {
  const v = (process.env.REGISTRATION_MODE || 'first-admin-only').toLowerCase()
  if (v === 'invite' || v === 'disabled') return v
  return 'first-admin-only'
}

export async function POST(request: Request) {
  const body = await request.json()
  const { username, password, inviteCode } = body as {
    username?: string
    password?: string
    inviteCode?: string
  }

  if (!username || !password) {
    return Response.json({ error: '请输入用户名和密码' }, { status: 400 })
  }

  if (username.length < 2 || username.length > 50) {
    return Response.json({ error: '用户名长度需为 2-50 个字符' }, { status: 400 })
  }

  if (password.length < 6) {
    return Response.json({ error: '密码长度至少 6 个字符' }, { status: 400 })
  }

  const [{ total }] = await db.select({ total: count() }).from(users)
  const isFirst = total === 0
  const mode = readMode()

  if (!isFirst) {
    if (mode === 'disabled') {
      return Response.json({ error: '注册已关闭，请联系管理员创建账号' }, { status: 403 })
    }
    if (mode === 'first-admin-only') {
      return Response.json({ error: '注册已关闭，仅允许 bootstrap 第一个管理员' }, { status: 403 })
    }
    /* mode === 'invite' */
    const expected = process.env.REGISTRATION_INVITE_CODE
    if (!expected || !inviteCode || inviteCode !== expected) {
      return Response.json({ error: '邀请码无效' }, { status: 403 })
    }
  }

  const role = isFirst ? 'admin' : 'user'
  const passwordHash = await hashPassword(password)

  try {
    const [user] = await db
      .insert(users)
      .values({ username, passwordHash, role })
      .returning({ id: users.id, username: users.username, role: users.role })

    return Response.json(user, { status: 201 })
  } catch (err: unknown) {
    if (
      err instanceof Error &&
      err.message.includes('unique')
    ) {
      return Response.json({ error: '用户名已存在' }, { status: 409 })
    }
    throw err
  }
}
