import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'
import { open, stat } from 'fs/promises'
import { join } from 'path'
import redis from '@/lib/redis'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')

export const runtime = 'nodejs'  // pub/sub needs node runtime, not edge
export const dynamic = 'force-dynamic'

/* GET /api/tasks/<id>/log/stream
   Server-Sent Events tail of _run.log:
     - On connect: send entire current file as initial 'snapshot' event
     - While task running: poll file size every 1s, send new bytes as 'append'
     - When task reaches terminal state (completed/failed/cancelled): send
       'eof' event and close
   Aborts cleanly when the client closes the EventSource.

   v2.6.14 — 终态识别从「每 1s DB select」改成「订阅 redis pub/sub」
   （gemini 审计：N 个并发日志查看者会消耗 N qps DB pool）。文件 tail 还是
   1s 轮询（log file 没 fsnotify 信号，inotify 跨容器/cf-tunnel 不可靠）。

   Why SSE not WebSocket: one-way push fits the use case, no extra runtime,
   no upgrade handshake, works over the existing http stack. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  // v2.6.31 — 运行日志仅管理员可查看（含 vendor cookie 占位 / 内部错误）
  if (auth.role !== 'admin') {
    return Response.json({ error: '运行日志仅管理员可查看' }, { status: 403 })
  }

  const { taskId } = await params

  const [initialTask] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), activeTaskCondition)).limit(1)
  if (!initialTask) return Response.json({ error: '任务不存在' }, { status: 404 })

  const logPath = join(OUTPUT_DIR, taskId, '_run.log')
  const encoder = new TextEncoder()
  const TERMINAL = new Set(['completed', 'failed', 'cancelled'])

  // 订阅 worker 的 publish_task_event(taskId, 'status.<state>') 消息
  // 替换循环里的 DB 查询。subscriber 必须 duplicate() — subscribe mode 占用连接。
  const subscriber = redis.duplicate()

  let cleanedUp = false
  const cleanup = () => {
    if (cleanedUp) return
    cleanedUp = true
    subscriber.unsubscribe(`tasks:user:${auth.userId}`).catch(() => {})
    subscriber.quit().catch(() => {})
  }

  const stream = new ReadableStream({
    async start(controller) {
      let offset = 0
      let aborted = false
      let terminalStatus: string | null = TERMINAL.has(initialTask.status) ? initialTask.status : null

      const abort = () => { aborted = true }
      request.signal.addEventListener('abort', abort)

      const send = (event: string, data: string) => {
        if (aborted || cleanedUp) return
        const payload = data.split('\n').map(l => `data: ${l}`).join('\n')
        try {
          controller.enqueue(encoder.encode(`event: ${event}\n${payload}\n\n`))
        } catch { /* controller closed */ }
      }

      // 订阅终态事件 — 仅当任务还没终态时才订阅。
      if (!terminalStatus) {
        subscriber.subscribe(`tasks:user:${auth.userId}`).catch(() => { /* fail-open */ })
        subscriber.on('message', (_chan, payload) => {
          try {
            const evt = JSON.parse(payload) as { taskId: string; kind: string }
            if (evt.taskId !== taskId) return
            if (!evt.kind?.startsWith('status.')) return
            const state = evt.kind.slice('status.'.length)
            if (TERMINAL.has(state)) terminalStatus = state
          } catch { /* bad JSON ignore */ }
        })
      }

      // Initial snapshot — read full file (or empty if not yet created).
      try {
        const info = await stat(logPath)
        const fh = await open(logPath, 'r')
        try {
          const buf = Buffer.alloc(info.size)
          await fh.read(buf, 0, info.size, 0)
          send('snapshot', buf.toString('utf-8'))
          offset = info.size
        } finally {
          await fh.close()
        }
      } catch {
        send('snapshot', '')
      }

      // Tail loop — file size poll only, no DB query.
      while (!aborted) {
        try {
          const info = await stat(logPath)
          if (info.size > offset) {
            const fh = await open(logPath, 'r')
            try {
              const len = info.size - offset
              const buf = Buffer.alloc(len)
              await fh.read(buf, 0, len, offset)
              send('append', buf.toString('utf-8'))
              offset = info.size
            } finally {
              await fh.close()
            }
          }
        } catch {
          // log file may not exist yet — ignore
        }
        if (terminalStatus) {
          // 再读一次 tail，确保 worker 在终态前最后那批 buffer 都送达
          try {
            const info = await stat(logPath)
            if (info.size > offset) {
              const fh = await open(logPath, 'r')
              try {
                const len = info.size - offset
                const buf = Buffer.alloc(len)
                await fh.read(buf, 0, len, offset)
                send('append', buf.toString('utf-8'))
                offset = info.size
              } finally {
                await fh.close()
              }
            }
          } catch { /* ignore */ }
          send('eof', terminalStatus)
          break
        }
        // Heartbeat keeps cf-tunnel from dropping the long-lived connection.
        send('ping', new Date().toISOString())
        await new Promise(r => setTimeout(r, 1000))
      }

      try { controller.close() } catch { /* already closed */ }
      request.signal.removeEventListener('abort', abort)
      cleanup()
    },
    cancel() {
      cleanup()
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',  // tell nginx/caddy not to buffer SSE
    },
  })
}
