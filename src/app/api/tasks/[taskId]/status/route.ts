import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { getSandboxStore } from '@/lib/data-source/mock-store'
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
    return Response.json({ id: local.id, status: local.status, progress: local.progress, error: local.error })
  }
  if (isSkillHubApiReady(getDataSourceConfig())) {
    const live = await fetchSkillHubTask(taskId)
    if (live.ok) {
      return Response.json({ id: live.data.id, status: live.data.status, progress: live.data.progress, error: live.data.error })
    }
  }
  return Response.json({ error: '任务不存在' }, { status: 404 })
}
