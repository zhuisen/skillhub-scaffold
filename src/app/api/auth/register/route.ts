import { NextRequest, NextResponse } from 'next/server'
import { setAuthCookie } from '@/lib/auth'
import { allocId, appendAudit, getSandboxStore } from '@/lib/data-source/mock-store'
import type { User } from '@/types'

export async function POST(request: NextRequest): Promise<Response> {
  let body: { username?: string; name?: string }
  try {
    body = (await request.json()) as { username?: string; name?: string }
  } catch {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 })
  }
  const username = (body.username ?? '').trim()
  if (!username || username.length < 2 || username.length > 40) {
    return NextResponse.json({ error: '用户名长度需在 2–40 个字符之间' }, { status: 400 })
  }
  const store = getSandboxStore()
  if (store.users.some((u) => u.username === username)) {
    return NextResponse.json({ error: '该用户名已存在' }, { status: 409 })
  }
  const now = new Date().toISOString()
  const user: User = {
    id: allocId(),
    username,
    name: (body.name ?? '').trim() || username,
    role: 'user',
    status: 'active',
    departmentName: '沙盒体验组',
    staffRole: 'dev',
    createdAt: now,
    lastActiveAt: now,
  }
  store.users.push(user)
  appendAudit({ userId: user.id, username: user.username }, 'user.create', `user:${user.id}`, '本地演示注册')
  const res = NextResponse.json({ user }, { status: 201 })
  setAuthCookie(res, { userId: user.id, username: user.username, role: user.role })
  return res
}
