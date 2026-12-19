import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { allocId, appendAudit, getSandboxStore } from '@/lib/data-source/mock-store'
import type { User } from '@/types'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可见' }, { status: 403 })
  return Response.json({ users: getSandboxStore().users })
}

export async function POST(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可操作' }, { status: 403 })
  let body: { username?: string; name?: string; role?: 'admin' | 'user' }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  const username = (body.username ?? '').trim()
  if (!username) return Response.json({ error: '缺少用户名' }, { status: 400 })
  const store = getSandboxStore()
  if (store.users.some((u) => u.username === username)) {
    return Response.json({ error: '用户名已存在' }, { status: 409 })
  }
  const user: User = {
    id: allocId(),
    username,
    name: (body.name ?? '').trim() || username,
    role: body.role === 'admin' ? 'admin' : 'user',
    status: 'active',
    departmentName: '沙盒示例组',
    staffRole: 'dev',
    createdAt: new Date().toISOString(),
    lastActiveAt: null,
  }
  store.users.push(user)
  appendAudit({ userId: auth.userId, username: auth.username }, 'user.create', `user:${user.id}`, username)
  return Response.json({ user }, { status: 201 })
}
