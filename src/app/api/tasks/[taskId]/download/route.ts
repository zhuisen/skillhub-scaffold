import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { buildMockArtifactContent, getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params
  const files = getSandboxStore().taskOutputs[taskId] ?? []
  const filename = files[0]?.filename ?? `sample-${taskId}.csv`
  const { content, contentType } = buildMockArtifactContent(taskId, filename)
  return new Response(content, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
    },
  })
}
