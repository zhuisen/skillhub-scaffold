import { NextRequest } from 'next/server'
import { getAuthPayload, getUserById } from '@/lib/auth'
import { createMockTask, getSandboxStore } from '@/lib/data-source/mock-store'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const user = getUserById(auth.userId)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 401 })
  const { taskId } = await context.params
  const base = getSandboxStore().tasks.find((t) => t.id === taskId)
  if (!base) return Response.json({ error: '任务不存在或为只读外部任务' }, { status: 404 })
  let body: { params?: Record<string, unknown>; reason?: string } = {}
  try {
    body = (await request.json()) as typeof body
  } catch {
    /* ignore */
  }
  const cloned = createMockTask({
    user,
    skill: base.skill,
    title: `${base.title ?? base.skill}（再分析）`,
    params: { ...(base.inputParams ?? {}), ...(body.params ?? {}) },
  })
  return Response.json({ id: cloned.id, task: cloned }, { status: 201 })
}
