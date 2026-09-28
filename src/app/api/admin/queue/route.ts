import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks, users } from '@/lib/db/schema'
import { eq, and, desc, sql } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'

const DISPATCH_URL = process.env.DISPATCH_URL || 'http://127.0.0.1:8001'

interface CeleryWorker {
  id: string
  kind: 'python' | 'codex_cli' | 'claude_code'
  host: string
  cpu: number
  mem: number
  running: number
  capacity: number
  status: 'healthy' | 'idle' | 'busy' | 'error'
}

export async function GET(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '无权限' }, { status: 403 })

  /* Active tasks from DB */
  const [activeTasks, queuedCount, completedToday, failedToday] = await Promise.all([
    db.select({
      id: tasks.id,
      skill: tasks.skill,
      status: tasks.status,
      userId: tasks.userId,
      username: users.username,
      createdAt: tasks.createdAt,
      startedAt: tasks.startedAt,
    })
      .from(tasks)
      .leftJoin(users, eq(tasks.userId, users.id))
      .where(and(eq(tasks.status, 'processing'), activeTaskCondition))
      .orderBy(desc(tasks.createdAt))
      .limit(20),
    db.select({ count: sql<number>`count(*)` }).from(tasks).where(and(eq(tasks.status, 'queued'), activeTaskCondition)),
    db.select({ count: sql<number>`count(*)` }).from(tasks).where(and(
      eq(tasks.status, 'completed'),
      activeTaskCondition,
      sql`DATE(${tasks.finishedAt}) = CURRENT_DATE`,
    )),
    db.select({ count: sql<number>`count(*)` }).from(tasks).where(and(
      eq(tasks.status, 'failed'),
      activeTaskCondition,
      sql`DATE(${tasks.finishedAt}) = CURRENT_DATE`,
    )),
  ])

  /* Try to get worker info from dispatch server */
  let workers: CeleryWorker[] = []
  try {
    const res = await fetch(`${DISPATCH_URL}/api/workers`, { signal: AbortSignal.timeout(3000) })
    if (res.ok) {
      workers = await res.json() as CeleryWorker[]
    }
  } catch {
    /* dispatch server may not be running; fall back to placeholder */
    workers = [
      { id: 'w-py-01', kind: 'python', host: 'localhost', cpu: 0, mem: 0, running: 0, capacity: 4, status: 'idle' },
      { id: 'w-py-02', kind: 'python', host: 'localhost', cpu: 0, mem: 0, running: 0, capacity: 4, status: 'idle' },
      { id: 'w-cdx-01', kind: 'codex_cli', host: 'localhost', cpu: 0, mem: 0, running: 0, capacity: 2, status: 'idle' },
      { id: 'w-claude-01', kind: 'claude_code', host: 'localhost', cpu: 0, mem: 0, running: 0, capacity: 2, status: 'idle' },
    ]
  }

  return Response.json({
    workers,
    activeTasks,
    queuedCount: Number(queuedCount[0]?.count ?? 0),
    completedToday: Number(completedToday[0]?.count ?? 0),
    failedToday: Number(failedToday[0]?.count ?? 0),
  })
}
