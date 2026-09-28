import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'
import { readFile, stat } from 'fs/promises'
import { join } from 'path'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')

/* GET /api/tasks/<id>/log
   Returns the full _run.log content for a task. Plain-text fallback when
   EventSource isn't an option (e.g. completed tasks loaded fresh, or
   debugging via curl).

   Optional ?tail=N → return only last N bytes (default = full file).
   Returns 404 when no log file exists yet (early task lifecycle). */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  // v2.6.31 — 运行日志仅管理员可查看；任务 owner 也不行（包含 vendor cookie
  // 占位 / 内部错误信息 等敏感内容）
  if (auth.role !== 'admin') {
    return Response.json({ error: '运行日志仅管理员可查看' }, { status: 403 })
  }

  const { taskId } = await params
  const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), activeTaskCondition)).limit(1)
  if (!task) return Response.json({ error: '任务不存在' }, { status: 404 })

  const logPath = join(OUTPUT_DIR, taskId, '_run.log')
  try {
    const tailParam = request.nextUrl.searchParams.get('tail')
    const buf = await readFile(logPath)
    const content = tailParam
      ? buf.subarray(Math.max(0, buf.length - Number(tailParam) || 0)).toString('utf-8')
      : buf.toString('utf-8')
    return new Response(content, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    return Response.json({ error: '日志文件尚未生成' }, { status: 404 })
  }
}

/* HEAD same path → tells caller the current log size, used by client to
   detect if the file has grown since last poll. Avoids re-fetching unchanged
   content over slow connections. */
export async function HEAD(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return new Response(null, { status: 401 })
  // v2.6.31 — 同 GET：仅管理员可探测日志元信息
  if (auth.role !== 'admin') return new Response(null, { status: 403 })

  const { taskId } = await params
  const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), activeTaskCondition)).limit(1)
  if (!task) return new Response(null, { status: 404 })

  const logPath = join(OUTPUT_DIR, taskId, '_run.log')
  try {
    const info = await stat(logPath)
    return new Response(null, {
      status: 200,
      headers: {
        'X-Log-Size': String(info.size),
        'X-Log-Mtime': info.mtime.toISOString(),
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}
