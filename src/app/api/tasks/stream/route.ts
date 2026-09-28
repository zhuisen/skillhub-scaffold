/* v2.6.7 — Server-Sent Events endpoint for task updates.
 *
 * Subscribes to redis pub/sub channel `tasks:user:<userId>` and forwards
 * events to the browser EventSource. Worker side publishes via
 * `worker.progress.publish_task_event(task_id, kind)`.
 *
 * Design notes (per double-blind review codex+gemini):
 *  - **Scope**: per-user channel; one SSE connection covers all tasks the
 *    user can see. Admin separately gets `tasks:user:<own>` (admin views
 *    其他用户 task 时仍走 SWR fallback poll).
 *  - **Payload**: minimal `{taskId, kind, ts}` only — not full progress.
 *    Client receives event → calls SWR `mutate(key)` → fetch fresh from PG.
 *    DB is single source of truth.
 *  - **Keep-alive**: 20s comment-only ping prevents cf-tunnel from closing
 *    idle connections (default 100s; we stay well under).
 *  - **cf-tunnel**: `X-Accel-Buffering: no` header forces upstream proxies
 *    to flush each chunk; without this, intermediate proxy may buffer.
 *  - **ioredis subscriber**: must `duplicate()` the main client because
 *    once subscribed it cannot send normal commands.
 *  - **Cleanup**: aborted requests fire AbortController → unsubscribe + close.
 */
import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import redis from '@/lib/redis'

export const runtime = 'nodejs'  // pub/sub needs node runtime, not edge
export const dynamic = 'force-dynamic'

const KEEPALIVE_INTERVAL_MS = 20_000  // 20s — well under cf 100s idle close

export async function GET(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) {
    return new Response('unauthorized', { status: 401 })
  }

  const channel = `tasks:user:${auth.userId}`
  const encoder = new TextEncoder()

  // Each SSE request gets its own subscriber — ioredis subscribe mode locks
  // the connection. duplicate() returns a fresh client sharing config.
  const subscriber = redis.duplicate()

  /* v2.6.14 — cleanup 统一入口，由 4 个路径触发（codex 审计）：
   *   1) `request.signal.abort` — 客户端 navigates away / EventSource.close()
   *   2) `ReadableStream.cancel()` — 反压 / 流被读取端取消
   *   3) `safeEnqueue` 写入失败 — controller 已关闭
   *   4) `subscriber.subscribe` 回调返回 err — redis 订阅失败
   * 修复前只挂在 (1)，路径 2/3/4 会泄漏 ioredis subscriber + ping timer。*/
  let cleanedUp = false
  let pingTimer: ReturnType<typeof setInterval> | null = null
  let messageListener: ((_chan: string, payload: string) => void) | null = null

  const cleanup = (closeController?: () => void) => {
    if (cleanedUp) return
    cleanedUp = true
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null }
    if (messageListener) {
      subscriber.off('message', messageListener)
      messageListener = null
    }
    subscriber.unsubscribe(channel).catch(() => {})
    subscriber.quit().catch(() => {})
    if (closeController) { try { closeController() } catch { /* already closed */ } }
  }

  const stream = new ReadableStream({
    async start(controller) {
      const safeEnqueue = (s: string) => {
        if (cleanedUp) return
        try {
          controller.enqueue(encoder.encode(s))
        } catch {
          // writer closed — likely between cancel and abort firing
          cleanup()
        }
      }

      // Initial event so client knows connection is live (powers Live indicator).
      safeEnqueue(`event: connected\ndata: ${JSON.stringify({ scope: channel, ts: new Date().toISOString() })}\n\n`)

      // Keep-alive ping every 20s — SSE comment line, no event handler fires.
      pingTimer = setInterval(() => {
        safeEnqueue(`: keepalive ${Date.now()}\n\n`)
      }, KEEPALIVE_INTERVAL_MS)

      // Subscribe + forward
      subscriber.subscribe(channel, (err) => {
        if (err) {
          safeEnqueue(`event: error\ndata: ${JSON.stringify({ message: 'subscribe failed' })}\n\n`)
          cleanup(() => controller.close())
        }
      })
      messageListener = (_chan: string, payload: string) => {
        // Forward verbatim — client decodes the {taskId, kind, ts} JSON.
        safeEnqueue(`event: task.update\ndata: ${payload}\n\n`)
      }
      subscriber.on('message', messageListener)

      request.signal.addEventListener('abort', () => {
        cleanup(() => controller.close())
      })
    },
    cancel() {
      cleanup()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',  // critical for cf-tunnel + nginx upstream
    },
  })
}
