import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { dispatchSkillTask } from '@/lib/redis'
import { generateTaskId } from '@/lib/tasks'
import { eq, and, sql } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'
import { resolve } from 'path'


/* POST /api/tasks/[taskId]/reanalyze —— 「调参重析」：复用源任务已上传的输入，用**新参数**
   开一个新任务；源任务保持不变。

   适用场景：跑完发现某个分析参数想换一个值。重新上传 + 重新下载既慢又烧配额，
   而输入其实一个字没变 —— 这个端点直接把源任务的 `inputFiles` 挂到新任务上。

   新任务的 `inputParams._reanalyze_from = <源 task id>`（前端据此显示「重析自 X」横幅）。
   5 分钟内同源同用户的重复请求返回同一个 task id（幂等，防手抖点两次出双任务）。
*/
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { taskId } = await params
  const body = await request.json().catch(() => ({}))

  const conditions = [eq(tasks.id, taskId), activeTaskCondition]
  if (auth.role !== 'admin') conditions.push(eq(tasks.userId, auth.userId))

  const [task] = await db.select().from(tasks).where(and(...conditions)).limit(1)
  if (!task) return Response.json({ error: '任务不存在' }, { status: 404 })
  if (task.status !== 'completed') {
    return Response.json({ error: '只能对已完成的任务重新分析' }, { status: 400 })
  }

  // Idempotency window — same source + same user within 5min returns existing
  const existing = await findRecentReanalyzeTask(taskId, auth.userId)
  if (existing) {
    return Response.json({ taskId: existing.id }, { status: 200 })
  }

  /* 默认所有 skill 都支持「复用输入 + 换参数」。
     某个 skill 需要特殊重析逻辑（例如把源任务的**产物**当新任务的输入），
     在这里加分支，返回自己的实现。 */
  return reanalyzeReuseInputs(task, body, auth.userId, task.skill)
}

async function findRecentReanalyzeTask(srcTaskId: string, userId: number) {
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000)
  const [row] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        sql`${tasks.inputParams}->>'_reanalyze_from' = ${srcTaskId}`,
        sql`${tasks.createdAt} > ${fiveMinAgo}`,
        eq(tasks.userId, userId),
        activeTaskCondition,
      ),
    )
    .limit(1)
  return row ?? null
}

async function reanalyzeReuseInputs(
  task: typeof tasks.$inferSelect,
  body: Record<string, unknown>,
  userId: number,
  skill: string,
) {
  const srcParams = (task.inputParams as Record<string, unknown>) ?? {}
  const srcFiles = (task.inputFiles as Record<string, unknown>) ?? {}
  if (!srcFiles || Object.keys(srcFiles).length === 0) {
    return Response.json(
      { error: '源任务无 inputFiles，无法重析（可能是旧任务或非上传 mode）' },
      { status: 400 },
    )
  }

  // 默认把 body 里非空字段覆盖到 srcParams 上（body 没传的保留源值）
  const newParams: Record<string, unknown> = { ...srcParams }
  for (const k of Object.keys(body)) {
    if (k === 'title' || k === 'rerun') continue
    if (body[k] !== undefined && body[k] !== null && body[k] !== '') {
      newParams[k] = body[k]
    }
  }
  newParams._reanalyze_from = task.id

  const newTaskId = await generateTaskId(skill)
  await db.insert(tasks).values({
    id: newTaskId, skill, status: 'queued', userId,
    inputParams: newParams, inputFiles: srcFiles,
    title: typeof body.title === 'string' && body.title.trim()
      ? body.title.trim()
      : `重析: ${task.title || task.id}`,
  })
  try {
    await dispatchSkillTask(newTaskId, skill, newParams, srcFiles)
  } catch (err) {
    const msg = err instanceof Error ? err.message : '派发失败'
    await db.update(tasks)
      .set({ status: 'failed', error: `任务派发失败: ${msg}`, finishedAt: new Date() })
      .where(eq(tasks.id, newTaskId))
    return Response.json({ error: `任务派发失败: ${msg}` }, { status: 502 })
  }
  return Response.json({ taskId: newTaskId }, { status: 201 })
}
