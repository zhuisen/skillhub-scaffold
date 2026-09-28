import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { access, stat } from 'fs/promises'
import { constants as FS } from 'fs'
import { join, resolve, sep } from 'path'
import { rangeFileResponse } from '@/lib/range-response'
import { getSkill } from '@/lib/skills-registry'
import { getSopBySkill } from '@/lib/sops-registry'
import { buildDownloadName } from '@/lib/download-naming'
import { activeTaskCondition } from '@/lib/task-visibility'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')
const OUTPUT_ROOT = resolve(OUTPUT_DIR)

/* v2.6.14 — defense in depth: 即使 worker 漏过滤 batch_name 让恶意 outputFile
 * 进 DB（含 `../`），下载 route 仍拒绝任何 resolve 结果落在 OUTPUT_ROOT 之外
 * 的候选路径。配合 `worker/utils/filename.sanitize_filename` 双重防御。*/
function withinOutputRoot(absPath: string): boolean {
  return absPath === OUTPUT_ROOT || absPath.startsWith(OUTPUT_ROOT + sep)
}

async function existsReadable(p: string): Promise<boolean> {
  try {
    await access(p, FS.R_OK)
    return true
  } catch { return false }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) {
    return Response.json({ error: '未登录' }, { status: 401 })
  }

  const { taskId } = await params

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

  if (!task.outputFile) {
    return Response.json({ error: '该任务没有输出文件' }, { status: 404 })
  }

  /* v2.3.1 fix — Resolution order matches /download/[filename]/route.ts:
       1. NEW per-task subdir: OUTPUT_DIR/<taskId>/<outputFile>
       2. LEGACY top-level: OUTPUT_DIR/<outputFile>
       3. LEGACY prefixed: OUTPUT_DIR/<taskId>__<outputFile>
     Previous implementation only checked option 2, so v2.0+ tasks
     (which write to per-task subdir) all 404'd on the main download button. */
  const candidates = [
    resolve(OUTPUT_DIR, taskId, task.outputFile),
    resolve(OUTPUT_DIR, task.outputFile),
    resolve(OUTPUT_DIR, `${taskId}__${task.outputFile}`),
  ]
  let filePath: string | null = null
  for (const cand of candidates) {
    if (!withinOutputRoot(cand)) continue  // path-traversal guard
    if (await existsReadable(cand)) {
      filePath = cand
      break
    }
  }
  if (!filePath) {
    return Response.json({ error: `产物文件不存在: ${task.outputFile}` }, { status: 404 })
  }

  try {
    const fileInfo = await stat(filePath)

    /* HTTP headers must be ASCII (RFC 7230). Putting raw Chinese chars in
       `filename="..."` makes Node's http layer throw invalid-character.
       Use ASCII fallback + RFC 5987 `filename*=UTF-8''<percent>` so modern
       browsers see the Chinese name and old clients get a sane fallback. */
    const skill = getSkill(task.skill)
    const skillName = skill?.displayName ?? getSopBySkill(task.skill)?.displayName ?? task.skill
    const taskName = task.title?.trim() || task.id
    const friendlyName = buildDownloadName(taskName, skillName, task.outputFile)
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
    return Response.json({ error: '文件读取失败' }, { status: 500 })
  }
}
