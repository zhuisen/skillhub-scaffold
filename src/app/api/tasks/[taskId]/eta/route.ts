import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and, ne, isNotNull, desc } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'
import { extractWorkload, computeEtaPrior } from '@/lib/task-eta'

/* v2.10.2 — GET /api/tasks/<id>/eta：任务耗时先验预估（全局规则）。
 *
 * 基于同 skill 近 50 次完成任务的历史：能从 inputParams 提取处理量
 * （ASIN/关键词列表长度等）就按「中位单位速率 × 本次处理量」外推，
 * 否则回落历史中位耗时；样本 <3 返回 null（首跑无参考，前端不显示）。
 *
 * 单独端点而非并进 detail GET：详情页 queued/processing 时 1s 轮询
 * detail，历史查询不该跟着每秒打一次——先验一次性算好就够了。
 * 历史聚合含全库同 skill 任务（只出统计数字不出内容，无越权泄露面）。
 */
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
    .select({ id: tasks.id, skill: tasks.skill, inputParams: tasks.inputParams })
    .from(tasks)
    .where(and(...conditions))
    .limit(1)
  if (!task) {
    return Response.json({ error: '任务不存在' }, { status: 404 })
  }

  const workload = extractWorkload(task.inputParams as Record<string, unknown> | null)
  /* median 路径根本不读 inputParams——不取，省掉 50 份含 _cookies 池的多 KB jsonb。
     progress 一律要取：retryLog 用来剔除重试腿样本（started_at 每次转 processing
     都被覆写，重试任务的 finishedAt-startedAt 只是最后一腿）。 */
  const historyFields = {
    startedAt: tasks.startedAt,
    finishedAt: tasks.finishedAt,
    progress: tasks.progress,
    ...(workload ? { inputParams: tasks.inputParams } : {}),
  }
  const historyRows = await db
    .select(historyFields)
    .from(tasks)
    .where(and(
      eq(tasks.skill, task.skill),
      eq(tasks.status, 'completed'),
      ne(tasks.id, taskId),
      isNotNull(tasks.startedAt),
      isNotNull(tasks.finishedAt),
      activeTaskCondition,
    ))
    .orderBy(desc(tasks.finishedAt))
    .limit(50)

  const history = historyRows.map((r) => ({
    inputParams: (r as { inputParams?: unknown }).inputParams ?? null,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    progress: r.progress,
  }))
  const prior = computeEtaPrior(workload, history)
  /* serverNow：前端算 elapsed 时锚定服务端时钟（远端 Windows 客户端时钟偏移
     常见到分钟级，直接用 Date.now() 会让「预计还需」开局即负/虚高——与
     StalenessIndicator 同一套补偿模式）。 */
  return Response.json({ etaPrior: prior, serverNow: new Date().toISOString() })
}
