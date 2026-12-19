import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return new Response('Unauthorized', { status: 401 })
  const { taskId } = await context.params
  const lines = getSandboxStore().taskLogs[taskId] ?? []
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ line })}\n\n`))
      }
      controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`))
      controller.close()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  })
}
