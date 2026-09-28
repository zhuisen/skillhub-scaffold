import { NextRequest } from 'next/server'
import { z } from 'zod'
import { and, eq, inArray } from 'drizzle-orm'

import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { dispatchSkillTask } from '@/lib/redis'
import { auditTask } from '@/lib/audit'
import { activeTaskCondition } from '@/lib/task-visibility'
import { scrubTaskRow } from '@/lib/task-secrets'

/**
 * 续跑 / 调参重析入口 —— 「人工门」型多阶段任务（SOP）用它把用户在门里做的选择写回去，
 * 然后从指定阶段继续跑。这是**通用模板**，各项目按自己的阶段名和门参数改。
 *
 * 与 `retry` 的区别：
 * - `retry` = 原参数重跑（失败后重试），不接受新输入
 * - `resume` = **带新参数**继续跑，可指定从哪个阶段重来（之前完成的阶段复用 checkpoint）
 *
 * 三条硬纪律（都是踩过的坑）：
 *
 * 1. **要传给 worker 的键必须落库**。scheduler 派发时是从 DB `input_params` 重建参数的，
 *    只随本次请求传、没写进库的键会被丢掉。
 * 2. **状态守卫要写进 UPDATE 的 WHERE**，不能只在 SELECT 之后判断 —— 否则并发的
 *    retry/resume 会拿旧快照整体覆写 inputParams，并对同一个 workspace 双派发。
 * 3. **一次性 flag 由 worker 跑完自清**；每次 resume 前先删旧值，避免不走本路由的
 *    重派发（如 broker 重投）误触发。
 */

/* 各项目按自己的阶段改。顺序即依赖顺序，要和 worker 侧的 StageSpec 对得上。 */
const STAGE_NAMES = ['input', 'download', 'analysis'] as const

const ResumeSchema = z.object({
  /* 从哪个阶段重来；不传 = 从第一个未完成的阶段继续 */
  resume_from: z.enum(STAGE_NAMES).optional(),
  /* 人工门里用户做的选择。换成你自己的门参数（示例：勾选保留的条目 id 列表）。 */
  kept_items: z.array(z.string()).optional(),
})

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { taskId } = await params

  const conditions = [eq(tasks.id, taskId), activeTaskCondition]
  if (auth.role !== 'admin') conditions.push(eq(tasks.userId, auth.userId))

  const [task] = await db.select().from(tasks).where(and(...conditions)).limit(1)
  if (!task) return Response.json({ error: '任务不存在' }, { status: 404 })

  /* 可续跑的状态：等待人工输入 / 失败 / 已完成（调参重析）。
     ★失败态必须放行 —— 「前置阶段成功、后置阶段失败」的任务要能改参数重提，
     而不是只剩原参数重试一条路。已完成态放行是为了「换个参数再算一遍」，
     前提是重算的阶段不产生外部成本（不重新下载 / 不烧配额）。 */
  const RESUMABLE = ['awaiting_input', 'failed', 'completed'] as const
  if (!(RESUMABLE as readonly string[]).includes(task.status)) {
    return Response.json({ error: `状态为 ${task.status} 的任务无法续跑` }, { status: 400 })
  }

  const parsed = ResumeSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return Response.json({ error: '参数不合法', detail: parsed.error.issues }, { status: 400 })
  }
  const body = parsed.data

  const updatedParams: Record<string, unknown> = {
    ...((task.inputParams as Record<string, unknown>) ?? {}),
  }
  /* 纪律 3：先删旧值再写新值，避免残留触发下一次非预期重跑 */
  delete updatedParams.resume_from
  if (body.resume_from) updatedParams.resume_from = body.resume_from
  if (body.kept_items) updatedParams.kept_items = body.kept_items

  /* 有外部凭证的项目在这里重拉凭证池（理由见 retry/route.ts 的注释）：
       await refreshCredentialPools(task.skill, task.userId, updatedParams) */

  const [updated] = await db
    .update(tasks)
    .set({
      status: 'queued',
      error: null,
      startedAt: null,
      finishedAt: null,
      inputParams: updatedParams,
    })
    /* 纪律 2：状态守卫进 WHERE；并发改状态时 returning 为空，直接 bail */
    .where(and(
      eq(tasks.id, taskId),
      inArray(tasks.status, [...RESUMABLE]),
      activeTaskCondition,
    ))
    .returning()
  if (!updated) {
    return Response.json({ error: '任务状态已变化（可能被并发操作），请刷新后重试' }, { status: 409 })
  }

  await dispatchSkillTask(
    taskId,
    task.skill,
    updatedParams,
    (task.inputFiles as Record<string, unknown>) ?? {},
  )

  await auditTask(auth.userId, 'task.resume', taskId, request, true)
  return Response.json(scrubTaskRow(updated))
}
