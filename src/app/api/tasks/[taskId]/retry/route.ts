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
  task.error = null
  task.finishedAt = new Date().toISOString()
  if (task.progress) {
    task.progress = { ...task.progress, percent: 100, step: task.progress.total, detail: '本地沙盒重试完成', lastUpdate: task.finishedAt }
  }
  store.taskLogs[taskId] = [...(store.taskLogs[taskId] ?? []), `[${task.finishedAt}] INFO  [Sandbox] 本地重试完成`]
  appendAudit({ userId: auth.userId, username: auth.username }, 'task.retry', `task:${taskId}`, '本地沙盒重试任务')
  return Response.json({ task })
}
