import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { appendAudit, getSandboxStore } from '@/lib/data-source/mock-store'
import { fetchSkillHubTask } from '@/lib/data-source/skillhub-api'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params

  const local = getSandboxStore().tasks.find((t) => t.id === taskId)
  if (local) {
    return Response.json({
      task: {
        ...local,
        progress: local.progress ? { ...local.progress, serverNow: new Date().toISOString() } : null,
      },
      source: 'mock',
    })
  }

  const cfg = getDataSourceConfig()
  if (isSkillHubApiReady(cfg)) {
    const live = await fetchSkillHubTask(taskId)
    if (live.ok) {
      return Response.json({
        task: {
          ...live.data,
          progress: live.data.progress ? { ...live.data.progress, serverNow: new Date().toISOString() } : null,
        },
        source: 'skillhub-api',
        readOnly: true,
      })
    }
  }

  return Response.json({ error: '任务不存在' }, { status: 404 })
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params
  const task = getSandboxStore().tasks.find((t) => t.id === taskId)
  if (!task) {
    return Response.json({ error: '外部只读任务或不存在的任务不可编辑' }, { status: 404 })
  }
  let body: { title?: string }
  try {
    body = (await request.json()) as { title?: string }
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }
  if (typeof body.title === 'string') {
    task.title = body.title.trim().slice(0, 200) || null
  }
  return Response.json({ task })
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params
  const store = getSandboxStore()
  const idx = store.tasks.findIndex((t) => t.id === taskId)
  if (idx < 0) return Response.json({ error: '任务不存在或为只读外部任务' }, { status: 404 })
  store.tasks.splice(idx, 1)
  appendAudit({ userId: auth.userId, username: auth.username }, 'task.delete', `task:${taskId}`, '删除本地示例任务')
  return Response.json({ ok: true })
}
