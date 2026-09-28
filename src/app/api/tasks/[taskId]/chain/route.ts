import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and, sql, asc, inArray } from 'drizzle-orm'
import type { ChainEntry, TaskStatus } from '@/types'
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
  const visibilityConditions = auth.role === 'admin'
    ? [activeTaskCondition]
    : [activeTaskCondition, eq(tasks.userId, auth.userId)]

  // Step 1: Walk up to find root task
  let currentId: string | null = taskId
  const visited = new Set<string>()
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const [task] = await db
      .select({ id: tasks.id, inputParams: tasks.inputParams })
      .from(tasks)
      .where(and(eq(tasks.id, currentId), ...visibilityConditions))
      .limit(1)
    if (!task) break
    const params = task.inputParams as Record<string, unknown> | null
    const from = params?._reanalyze_from as string | undefined
    currentId = from && !visited.has(from) ? from : null
  }
  const rootId = [...visited].pop()!

  // Step 2: Walk down from root to collect all descendants
  const chainIds = new Set<string>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    const parentId = queue.shift()!
    const children = await db
      .select({ id: tasks.id, inputParams: tasks.inputParams })
      .from(tasks)
      .where(
        and(
          sql`${tasks.inputParams}->>'_reanalyze_from' = ${parentId}`,
          ...visibilityConditions,
        ),
      )
    for (const child of children) {
      if (!chainIds.has(child.id)) {
        chainIds.add(child.id)
        queue.push(child.id)
      }
    }
  }

  // Step 3: Fetch full task data for all chain members
  const chainTaskIds = [...chainIds]
  if (chainTaskIds.length === 0) {
    return Response.json({ chain: [], currentVersion: 0 })
  }

  const allTasks = await db
    .select({
      id: tasks.id,
      status: tasks.status,
      inputParams: tasks.inputParams,
      progress: tasks.progress,
      createdAt: tasks.createdAt,
    })
    .from(tasks)
    .where(
      and(
        inArray(tasks.id, chainTaskIds),
        ...visibilityConditions,
      ),
    )
    .orderBy(asc(tasks.createdAt))

  // Step 4: Build chain entries
  const taskMap = new Map(allTasks.map(t => [t.id, t]))
  const chain: ChainEntry[] = []
  let version = 0
  let currentVersion = 0

  // Walk from root down
  const ordered: typeof allTasks = []
  let walkId: string | null = rootId
  const walked = new Set<string>()
  while (walkId && !walked.has(walkId)) {
    walked.add(walkId)
    const t = taskMap.get(walkId)
    if (t) ordered.push(t)
    // Find child
    const child = allTasks.find(ct => {
      const p = ct.inputParams as Record<string, unknown> | null
      return p?._reanalyze_from === walkId && !walked.has(ct.id)
    })
    walkId = child?.id ?? null
  }

  for (const t of ordered) {
    version++
    const params = t.inputParams as Record<string, unknown> | null
    const progress = t.progress as Record<string, unknown> | null
    const entry: ChainEntry = {
      id: t.id,
      version,
      reason: (params?._reanalyze_reason as string) ?? null,
      status: t.status as TaskStatus,
      createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
      residualPct: (progress?.residual_pct as Record<string, number>) ?? undefined,
    }
    chain.push(entry)
    if (t.id === taskId) currentVersion = version
  }

  return Response.json({ chain, currentVersion })
}
