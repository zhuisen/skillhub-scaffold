import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { auditTask } from '@/lib/audit'
import { revokeSkillTask } from '@/lib/redis'
import { activeTaskCondition } from '@/lib/task-visibility'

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

  if (!['queued', 'processing'].includes(task.status)) {
    return Response.json(
      { error: `状态为 ${task.status} 的任务无法取消` },
      { status: 400 },
    )
  }

  // Tell Celery to revoke. Don't fail the cancel if revoke is unreachable —
  // the DB status flip prevents UI from re-using the task and worker can still
  // observe the cancelled status when it next checks.
  try {
    await revokeSkillTask(taskId)
  } catch (err) {
    console.warn(`[task.cancel] revoke failed for ${taskId}:`, err)
  }

  const [updated] = await db
    .update(tasks)
    .set({ status: 'cancelled', finishedAt: new Date() })
    .where(and(eq(tasks.id, taskId), activeTaskCondition))
    .returning()

  await auditTask(auth.userId, 'task.cancel', taskId, request, true)
  return Response.json(updated)
}
