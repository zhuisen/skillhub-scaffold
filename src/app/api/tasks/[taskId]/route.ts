import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks, users } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { readdir, rm } from 'fs/promises'
import { join, resolve } from 'path'
import { auditTask } from '@/lib/audit'
import { activeTaskCondition } from '@/lib/task-visibility'
import { getTaskWorkerActivity } from '@/lib/redis'
import { scrubTaskRow } from '@/lib/task-secrets'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')
const OUTPUT_ROOT = resolve(OUTPUT_DIR)

async function getTaskForUser(taskId: string, auth: { userId: number; role: string }) {
  const conditions = [eq(tasks.id, taskId), activeTaskCondition]
  if (auth.role !== 'admin') {
    conditions.push(eq(tasks.userId, auth.userId))
  }
  const [task] = await db.select().from(tasks).where(and(...conditions)).limit(1)
  return task
}

async function removeTaskArtifacts(taskId: string, outputFile?: string | null) {
  const failures: string[] = []
  const removePath = async (path: string) => {
    const resolved = resolve(path)
    if (resolved !== OUTPUT_ROOT && !resolved.startsWith(`${OUTPUT_ROOT}/`)) {
      failures.push(`${path}: path escapes output root`)
      return
    }
    try {
      await rm(resolved, { recursive: true, force: true })
    } catch (error) {
      failures.push(`${path}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  await removePath(join(OUTPUT_DIR, taskId))

  try {
    const allFiles = await readdir(OUTPUT_DIR)
    await Promise.all(
      allFiles
        .filter((f) => f.startsWith(taskId))
        .map((f) => removePath(join(OUTPUT_DIR, f))),
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      failures.push(`${OUTPUT_DIR}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (outputFile) {
    await removePath(join(OUTPUT_DIR, outputFile))
  }

  if (failures.length > 0) {
    throw new Error(`删除任务产物失败：${failures.join('; ')}`)
  }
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

  /* v1.8.0 — JOIN users so the submitter 称谓 lands in the detail payload.
     Falls back to bare task row when userId has no matching user (legacy data). */
  const [row] = await db
    .select({
      id: tasks.id,
      skill: tasks.skill,
      status: tasks.status,
      userId: tasks.userId,
      username: users.username,
      name: users.name,
      inputParams: tasks.inputParams,
      inputFiles: tasks.inputFiles,
      outputFile: tasks.outputFile,
      error: tasks.error,
      progress: tasks.progress,
      createdAt: tasks.createdAt,
      startedAt: tasks.startedAt,
      finishedAt: tasks.finishedAt,
      title: tasks.title,
      priority: tasks.priority,
      assignedTo: tasks.assignedTo,
    })
    .from(tasks)
    .leftJoin(users, eq(tasks.userId, users.id))
    .where(and(...conditions))
    .limit(1)

  if (!row) {
    return Response.json({ error: '任务不存在' }, { status: 404 })
  }

  /* v2.6.0 — inject serverNow into the progress payload so the UI can compute
     staleness via `serverNow - progress.lastUpdate` without trusting the
     desktop client's local clock (Windows clock skew of several minutes is
     common and would otherwise either red-flag healthy tasks or hide stuck
     ones). Worker writes progress.lastUpdate; we stamp serverNow per request. */
  if (row.progress && typeof row.progress === 'object') {
    (row.progress as Record<string, unknown>).serverNow = new Date().toISOString()
  }

  /* Strip injected cookie/key secrets (and other `_`-prefixed worker internals)
     from inputParams before returning to the client. They are persisted in DB
     for resume but must never cross the API boundary. */
  scrubTaskRow(row)

  return Response.json(row)
}

/* v2.3.1 — PATCH /api/tasks/<id> for inline title editing. Allows the
   creator (or admin) to rename a task after submission so future history
   listings show the new label. Only `title` is mutable; everything else
   stays immutable to keep audit trails meaningful. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { taskId } = await params
  const task = await getTaskForUser(taskId, auth)
  if (!task) return Response.json({ error: '任务不存在' }, { status: 404 })

  let body: { title?: unknown }
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }

  const raw = body.title
  if (raw !== null && typeof raw !== 'string') {
    return Response.json({ error: 'title 必须是字符串或 null' }, { status: 400 })
  }
  const next = typeof raw === 'string' ? raw.trim() : null
  if (next && next.length > 200) {
    return Response.json({ error: '任务名最多 200 字符' }, { status: 400 })
  }

  const [updated] = await db
    .update(tasks)
    .set({ title: next || null })
    .where(and(eq(tasks.id, taskId), activeTaskCondition))
    .returning({
      id: tasks.id,
      title: tasks.title,
    })

  return Response.json(updated)
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) {
    return Response.json({ error: '未登录' }, { status: 401 })
  }

  const { taskId } = await params
  const task = await getTaskForUser(taskId, auth)

  if (!task) {
    return Response.json({ error: '任务不存在' }, { status: 404 })
  }

  if (['queued', 'processing'].includes(task.status)) {
    return Response.json({ error: '进行中的任务无法删除，请先取消' }, { status: 400 })
  }
  if (task.status === 'cancelled') {
    const activity = await getTaskWorkerActivity(taskId)
    if (activity.active) {
      const suffix = activity.reason === 'redis_error'
        ? '无法确认 worker 是否已退出，请稍后再试'
        : 'worker 仍在退出，请稍等 10 秒后再试'
      return Response.json(
        { error: suffix, reason: activity.reason, detail: activity.error },
        { status: 409 },
      )
    }
  }

  try {
    await removeTaskArtifacts(taskId, task.outputFile)
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : '删除任务产物失败' },
      { status: 500 },
    )
  }

  await db
    .update(tasks)
    .set({ deletedAt: new Date() })
    .where(and(eq(tasks.id, taskId), activeTaskCondition))
  await auditTask(auth.userId, 'task.delete', taskId, request, true)

  return Response.json({ ok: true })
}
