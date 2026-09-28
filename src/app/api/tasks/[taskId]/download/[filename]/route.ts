import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { stat, access } from 'fs/promises'
import { constants as FS } from 'fs'
import { join, resolve, sep } from 'path'
import { rangeFileResponse } from '@/lib/range-response'
import { getSkill } from '@/lib/skills-registry'
import { getSopBySkill } from '@/lib/sops-registry'
import { buildDownloadName } from '@/lib/download-naming'
import { activeTaskCondition } from '@/lib/task-visibility'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')
const OUTPUT_ROOT = resolve(OUTPUT_DIR)

async function existsReadable(p: string): Promise<boolean> {
  try {
    await access(p, FS.R_OK)
    return true
  } catch { return false }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string; filename: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) {
    return Response.json({ error: '未登录' }, { status: 401 })
  }

  const { taskId, filename } = await params

  const conditions = [eq(tasks.id, taskId), activeTaskCondition]
  if (auth.role !== 'admin') {
    conditions.push(eq(tasks.userId, auth.userId))
  }

  const [task] = await db
    .select()
    .from(tasks)
    .where(and(...conditions))
    .limit(1)

  if (!task) {
    return Response.json({ error: '任务不存在' }, { status: 404 })
  }

  /* Resolution order:
       1. NEW per-task subdir: OUTPUT_DIR/<taskId>/<filename>  (always scoped to task)
       2. LEGACY taskId-prefixed: OUTPUT_DIR/<taskId>__<filename>  (always scoped to task)
       3. LEGACY top-level: OUTPUT_DIR/<filename>  (only if filename === task.outputFile)
     Each resolved path must stay under OUTPUT_ROOT (path-traversal guard).

     v2.6.14 — ownership check tightened (codex flagged): legacy top-level
     候选必须 filename 与 task.outputFile 严格相等，否则不放行；之前缺少这层
     校验，恶意 filename 可以读到顶层任意 legacy 文件（如其它用户的旧任务）。*/
  const taskDir = resolve(OUTPUT_DIR, taskId)
  const candidates: Array<{ path: string; allowed: boolean }> = [
    { path: resolve(taskDir, filename), allowed: true },
    { path: resolve(OUTPUT_DIR, `${taskId}__${filename}`), allowed: true },
    { path: resolve(OUTPUT_DIR, filename), allowed: filename === task.outputFile },
  ]

  let filePath: string | null = null
  for (const cand of candidates) {
    if (!cand.allowed) continue
    if (cand.path !== OUTPUT_ROOT && !cand.path.startsWith(OUTPUT_ROOT + sep)) continue
    if (await existsReadable(cand.path)) {
      filePath = cand.path
      break
    }
  }

  if (!filePath) {
    return Response.json({ error: '文件不存在' }, { status: 404 })
  }

  try {
    const fileInfo = await stat(filePath)
    /* v2.3.8 — Shared naming via @/lib/download-naming. Customer-chosen
       filenames（用户自填的 batch_name）pass through
       as-is；只有系统自动命名的 zip 会被装饰。 */
    const skill = getSkill(task.skill)
    const skillName = skill?.displayName ?? getSopBySkill(task.skill)?.displayName ?? task.skill
    const taskName = task.title?.trim() || task.id
    const friendlyName = buildDownloadName(taskName, skillName, filename)
    /* HTTP headers must be ASCII (RFC 7230) — fallback + RFC 5987 dual-segment. */
    const ascii = friendlyName.replace(/[^\x20-\x7E]/g, '_')
    const utf8 = encodeURIComponent(friendlyName)
    /* v2.6.154 流式回传;2026-08-07 加 Range/断点续传(@/lib/range-response)。 */
    return rangeFileResponse({
      filePath,
      stat: fileInfo,
      rangeHeader: request.headers.get('range'),
      ifRangeHeader: request.headers.get('if-range'),
      contentType: 'application/octet-stream',
      extraHeaders: {
        'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`,
      },
    })
  } catch {
    return Response.json({ error: '文件不存在' }, { status: 404 })
  }
}
