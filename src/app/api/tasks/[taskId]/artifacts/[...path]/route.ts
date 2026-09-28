import { NextRequest } from 'next/server'
import { stat } from 'fs/promises'
import { join, resolve, basename } from 'path'
import { rangeFileResponse } from '@/lib/range-response'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')

/**
 * GET /api/tasks/<taskId>/artifacts/<...path>
 *
 * Stream a single artifact file from `data/output/<taskId>/_workspace/<path>`.
 * `path` is the rel_path from /artifacts listing.
 *
 * Path-traversal guard: resolve() the final path and check it stays within
 * the task's _workspace dir.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string; path: string[] }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { taskId, path: pathParts } = await params

  const conditions = [eq(tasks.id, taskId), activeTaskCondition]
  if (auth.role !== 'admin') {
    conditions.push(eq(tasks.userId, auth.userId))
  }
  const [task] = await db.select().from(tasks).where(and(...conditions)).limit(1)
  if (!task) return Response.json({ error: '任务不存在' }, { status: 404 })

  const taskDir = resolve(OUTPUT_DIR, taskId)
  const workspacePath = resolve(OUTPUT_DIR, taskId, '_workspace')

  /* step1/2/3 rel_paths live under _workspace; step4/5 (final/tagged/maxcost/delivery)
     are bare filenames in the TOP-LEVEL task dir. Mirror the listing route's dual-base
     resolution — else the files show as downloadable (exists=true) but 404 on click. */
  let requestedPath: string | null = null
  let fileStat: Awaited<ReturnType<typeof stat>> | null = null
  for (const base of [workspacePath, taskDir]) {
    const candidate = resolve(base, ...pathParts)
    // path traversal guard (per base)
    if (!candidate.startsWith(base + '/')) continue
    try {
      const s = await stat(candidate)
      if (s.isFile()) {
        requestedPath = candidate
        fileStat = s
        break
      }
    } catch {
      /* not under this base — try the next */
    }
  }
  if (!requestedPath || !fileStat) {
    return Response.json({ error: '产物文件不存在' }, { status: 404 })
  }

  const filename = basename(requestedPath)
  const ext = filename.toLowerCase().split('.').pop() ?? ''
  const contentType =
    ext === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : ext === 'zip' ? 'application/zip'
    : ext === 'json' ? 'application/json; charset=utf-8'
    : ext === 'csv' ? 'text/csv; charset=utf-8'
    : 'application/octet-stream'

  /* 2026-08-07 — readFile 整体缓冲改流式 + Range(v2.6.154 改造漏了本 route:
     pdp _workspace 的 step 级产物可达几十 MB,整读会占满 nextjs 容器内存)。 */
  return rangeFileResponse({
    filePath: requestedPath,
    stat: fileStat,
    rangeHeader: request.headers.get('range'),
    ifRangeHeader: request.headers.get('if-range'),
    contentType,
    extraHeaders: {
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
