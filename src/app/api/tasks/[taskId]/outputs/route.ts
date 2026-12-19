import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { getSandboxStore } from '@/lib/data-source/mock-store'
import { fetchSkillHubArtifacts } from '@/lib/data-source/skillhub-api'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params

  const store = getSandboxStore()
  if (store.tasks.some((t) => t.id === taskId)) {
    return Response.json({ files: store.taskOutputs[taskId] ?? [], availability: 'local', source: 'mock' })
  }
  if (isSkillHubApiReady(getDataSourceConfig())) {
    const live = await fetchSkillHubArtifacts(taskId)
    if (live.ok) {
      return Response.json({ files: live.data, availability: 'local', source: 'skillhub-api', readOnly: true })
    }
  }
  return Response.json({ files: [], availability: 'missing' })
}
