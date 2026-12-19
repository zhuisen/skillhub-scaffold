import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'

/** Lightweight local SSE heartbeat stream for UI live-indicator demonstration. */
export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return new Response('Unauthorized', { status: 401 })

  const encoder = new TextEncoder()
  let timer: ReturnType<typeof setInterval> | null = null

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`event: ready\ndata: ${JSON.stringify({ ok: true, mode: 'sandbox' })}\n\n`))
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`))
        } catch {
          if (timer) clearInterval(timer)
        }
      }, 20_000)
    },
    cancel() {
      if (timer) clearInterval(timer)
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}
