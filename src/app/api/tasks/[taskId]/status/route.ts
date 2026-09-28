import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'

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
    .select({
      id: tasks.id,
      status: tasks.status,
      progress: tasks.progress,
      error: tasks.error,
    })
    .from(tasks)
    .where(and(...conditions))
    .limit(1)

  if (!task) {
    return Response.json({ error: '任务不存在' }, { status: 404 })
  }

  return Response.json(task)
}
