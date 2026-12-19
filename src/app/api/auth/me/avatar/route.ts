import { NextRequest } from 'next/server'
import { getAuthPayload, getUserById } from '@/lib/auth'
import { appendAudit } from '@/lib/data-source/mock-store'

async function upload(request: NextRequest): Promise<Response> {
  const payload = await getAuthPayload(request)
  if (!payload) return Response.json({ error: '未登录' }, { status: 401 })
  const user = getUserById(payload.userId)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 404 })
  appendAudit({ userId: user.id, username: user.username }, 'user.avatar_update', `user:${user.id}`, '本地沙盒头像上传演示')
  return Response.json({ avatarUrl: user.avatarUrl ?? null, message: '纯 UI 沙盒模式：已模拟头像更新' })
}

export const POST = upload
export const PUT = upload

export async function DELETE(request: NextRequest): Promise<Response> {
  const payload = await getAuthPayload(request)
  if (!payload) return Response.json({ error: '未登录' }, { status: 401 })
  const user = getUserById(payload.userId)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 404 })
  user.avatarUrl = null
  return Response.json({ ok: true })
}
