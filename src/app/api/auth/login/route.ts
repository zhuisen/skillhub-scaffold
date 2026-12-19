import { NextRequest, NextResponse } from 'next/server'
import { setAuthCookie } from '@/lib/auth'
import { appendAudit, getSandboxStore } from '@/lib/data-source/mock-store'

export async function POST(request: NextRequest): Promise<Response> {
  let body: { username?: string; password?: string; role?: 'admin' | 'user' }
  try {
    body = (await request.json()) as { username?: string; password?: string; role?: 'admin' | 'user' }
  } catch {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 })
  }

  const store = getSandboxStore()
  const username = (body.username ?? '').trim() || (body.role === 'user' ? 'member' : 'admin')
  const user = store.users.find((u) => u.username === username)
  if (!user) {
    return NextResponse.json({ error: `本地沙盒未找到账号「${username}」（默认可用 admin / member）` }, { status: 401 })
  }
  if (user.status !== 'active') {
    return NextResponse.json({ error: '该示例账号已停用' }, { status: 403 })
  }

  user.lastActiveAt = new Date().toISOString()
  appendAudit({ userId: user.id, username: user.username }, 'auth.login', `user:${user.id}`, '本地演示登录')

  const res = NextResponse.json({ user })
  setAuthCookie(res, { userId: user.id, username: user.username, role: user.role })
  return res
}
