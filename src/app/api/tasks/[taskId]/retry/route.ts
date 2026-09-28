import { NextRequest } from 'next/server'
import { rename, stat, readFile } from 'fs/promises'
import { join } from 'path'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { dispatchSkillTask } from '@/lib/redis'
import { eq, and, inArray } from 'drizzle-orm'
import { auditTask } from '@/lib/audit'
import { activeTaskCondition } from '@/lib/task-visibility'
import { scrubTaskRow } from '@/lib/task-secrets'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')

/* v2.3.0 — when ?full=1 is passed, archive the existing _workspace before
   re-dispatching so the worker starts a totally fresh run (instead of
   resuming from the last checkpoint). Used as the "全量重跑" escape hatch
   when smart resume picks up bad cached state. We rename instead of rmtree
   so a still-running worker (rare race) won't crash on disappearing files;
   the cron cleaner will eventually delete archive_* dirs. */
async function archiveWorkspaceForFullRerun(taskId: string): Promise<boolean> {
  const ws = join(OUTPUT_DIR, taskId, '_workspace')
  try {
    await stat(ws)
  } catch {
    return false  // workspace doesn't exist — nothing to archive
  }
  let oldGen = 0
  try {
    const buf = await readFile(join(ws, 'manifest.json'), 'utf8')
    const m = JSON.parse(buf) as { generation?: number }
    oldGen = Number(m.generation ?? 0)
  } catch { /* manifest unreadable, default gen=0 */ }
  const ts = new Date().toISOString().replace(/[:.]/g, '').slice(0, 15)
  const archive = join(OUTPUT_DIR, taskId, `_workspace_archive_gen${oldGen}_${ts}`)
  await rename(ws, archive)
  return true
}

export async function POST(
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

  if (!['failed', 'cancelled'].includes(task.status)) {
    return Response.json(
      { error: `状态为 ${task.status} 的任务无法重试` },
      { status: 400 },
    )
  }

  // v2.3.0 — ?full=1 → archive workspace and force fresh run; otherwise
  // worker reads existing manifest and resumes from last incomplete stage.
  const fullRerun = request.nextUrl.searchParams.get('full') === '1'
  let archived = false
  if (fullRerun) {
    archived = await archiveWorkspaceForFullRerun(taskId)
  }

  const retryParams = { ...((task.inputParams as Record<string, unknown>) ?? {}) }
  /* 全量重跑 = 从零开始，之前人工门里的选择要一并清掉，否则会跳过门直接沿用旧选择。
     项目里有人工门参数时在这里 delete。 */
  if (fullRerun) {
    delete retryParams.resume_from
  }
  /* ⚠️ 有外部凭证的项目：**重派发必须重拉凭证池**。
     两个踩过的坑：① scheduler 派发时会把凭证键覆写成锁定子集，沿用旧 params 会把
     候选池永久冻窄；② 只在「键已存在」时才刷新的写法，对「创建时零凭证」的任务
     永远刷不进用户新加的凭证 → 重试恒报缺凭证。正解是无条件按 skill 身份重取整池：

       await refreshCredentialPools(task.skill, task.userId, retryParams)
   */

  const [updated] = await db
    .update(tasks)
    .set({
      status: 'queued',
      error: null,
      progress: null,
      startedAt: null,
      finishedAt: null,
      inputParams: retryParams,
    })
    /* 全量评审修复：状态守卫进 UPDATE（防 SELECT 后并发 resume/重试把状态改走，
       旧快照整体覆写 inputParams + 双派发同一 workspace）；returning 空即 bail。 */
    .where(and(
      eq(tasks.id, taskId),
      inArray(tasks.status, ['failed', 'cancelled']),
      activeTaskCondition,
    ))
    .returning()
  if (!updated) {
    return Response.json({ error: '任务状态已变化（可能被并发操作），请刷新后重试' }, { status: 409 })
  }

  await dispatchSkillTask(
    taskId,
    task.skill,
    retryParams,
    (task.inputFiles as Record<string, unknown>) ?? {},
  )

  await auditTask(auth.userId, 'task.retry', taskId, request, true)
  return Response.json({ ...scrubTaskRow(updated), fullRerun, archived })
}
