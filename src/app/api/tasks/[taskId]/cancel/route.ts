import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { appendAudit, updateMockTaskStatus } from '@/lib/data-source/mock-store'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params
  const task = updateMockTaskStatus(taskId, 'cancelled', null)
  if (!task) return Response.json({ error: '任务不存在或为只读外部任务' }, { status: 404 })
  appendAudit({ userId: auth.userId, username: auth.username }, 'task.cancel', `task:${taskId}`, '本地沙盒取消任务')
  return Response.json({ task })
}
