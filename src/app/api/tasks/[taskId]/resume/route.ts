import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { appendAudit, getSandboxStore } from '@/lib/data-source/mock-store'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params
  const store = getSandboxStore()
  const task = store.tasks.find((t) => t.id === taskId)
  if (!task) return Response.json({ error: '任务不存在或为只读外部任务' }, { status: 404 })
  task.status = 'completed'
  task.finishedAt = new Date().toISOString()
  if (task.progress) {
    task.progress = { ...task.progress, percent: 100, step: task.progress.total, stepLabel: '已完成', detail: '已通过人工确认并完成沙盒执行' }
  }
  appendAudit({ userId: auth.userId, username: auth.username }, 'task.resume', `task:${taskId}`, '本地沙盒恢复任务')
  return Response.json({ task })
}
