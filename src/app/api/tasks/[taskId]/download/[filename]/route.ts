import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { buildMockArtifactContent } from '@/lib/data-source/mock-store'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string; filename: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId, filename } = await context.params
  const safeName = filename.replace(/[/\\]/g, '_')
  const { content, contentType } = buildMockArtifactContent(taskId, safeName)
  return new Response(content, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(safeName)}"`,
    },
  })
}
