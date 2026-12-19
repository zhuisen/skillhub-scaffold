import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { buildMockArtifactContent } from '@/lib/data-source/mock-store'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string; path: string[] }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId, path } = await context.params
  const filename = (path ?? []).join('/').replace(/[/\\]/g, '_') || 'artifact.csv'
  const { content, contentType } = buildMockArtifactContent(taskId, filename)
  return new Response(content, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="${encodeURIComponent(filename)}"`,
    },
  })
}
