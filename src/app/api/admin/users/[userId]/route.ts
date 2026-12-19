import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'
import type { StaffRole } from '@/lib/ui-constants'

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可操作' }, { status: 403 })
  const id = Number((await context.params).userId)
  const user = getSandboxStore().users.find((u) => u.id === id)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 404 })

  let body: { name?: string; staffRole?: StaffRole | null; departmentName?: string | null }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  if (typeof body.name === 'string') user.name = body.name.trim() || null
  if (body.staffRole !== undefined) user.staffRole = body.staffRole
  if (body.departmentName !== undefined) user.departmentName = body.departmentName
  return Response.json({ user })
}
