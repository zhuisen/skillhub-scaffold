import { NextRequest } from 'next/server'
import { readFile, readdir, stat } from 'fs/promises'
import { join, resolve } from 'path'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')

/**
 * GET /api/tasks/<taskId>/artifacts
 *
 * Reads `data/output/<taskId>/_workspace/manifest.json` and returns the
 * stage-by-stage artifact list (paths + sizes + done status).
 *
 * SOP 向导用它渲染每一步的产物
 * download links + "重跑这一步" button visibility.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { taskId } = await params

  const conditions = [eq(tasks.id, taskId), activeTaskCondition]
  if (auth.role !== 'admin') {
    conditions.push(eq(tasks.userId, auth.userId))
  }
  const [task] = await db.select().from(tasks).where(and(...conditions)).limit(1)
  if (!task) return Response.json({ error: '任务不存在' }, { status: 404 })

  const taskDir = resolve(OUTPUT_DIR, taskId)
  const workspacePath = resolve(OUTPUT_DIR, taskId, '_workspace')
  const manifestPath = join(workspacePath, 'manifest.json')

  let manifest: unknown
  try {
    const raw = await readFile(manifestPath, 'utf8')
    manifest = JSON.parse(raw)
  } catch {
    return Response.json({
      task_id: taskId,
      manifest_exists: false,
      stages: {},
      message: '该任务尚未生成 manifest (worker 可能还未到 v0.4.0 或任务未跑过)',
    })
  }

  type Stage = { status?: string; extras?: Record<string, unknown>; completed_at?: string }
  const stages = (manifest as { stages?: Record<string, Stage> })?.stages ?? {}
  const stageArtifacts: Record<string, {
    status: string
    completed_at: string | null
    extras: Record<string, unknown>
    artifacts: Array<{ rel_path: string; size: number | null; exists: boolean }>
  }> = {}

  for (const [stageName, stage] of Object.entries(stages)) {
    const extras = stage.extras ?? {}
    const artifactRels: string[] = []
    /* SOP 的 mark_done extras 约定 —— 把所有
       *_xlsx / *_json / *_zip key 当作产物路径（rel to _workspace）。
       step3 有多个 artifact，分开列。 */
    for (const [k, v] of Object.entries(extras)) {
      if (typeof v !== 'string') continue
      if (!/(_xlsx|_json|_zip|_pptx|\.xlsx$|\.json$|\.zip$|\.pptx$)/.test(k)) continue
      artifactRels.push(v)
    }
    /* Step 1 may have downloaded many official export xlsx files before a
       later request fails or a duplicated Celery delivery is rejected. Those
       source files are usable recovery artifacts even before mark_done writes
       the merged_xlsx into manifest. Keep completed stages compact by only
       exposing this discovery fallback while Step 1 is incomplete. */
    if (stageName === 'step1_scatter' && stage.status !== 'done') {
      const stageDir = join(workspacePath, 'step1_scatter')
      const entries = await readdir(stageDir, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.xlsx')) continue
        const rel = `step1_scatter/${entry.name}`
        if (!artifactRels.includes(rel)) artifactRels.push(rel)
      }
    }
    const artifactInfo = await Promise.all(artifactRels.map(async (rel) => {
      /* step1/2/3 extras store paths relative to _workspace; step4/5 extras store
         bare filenames (final_xlsx / tagged_xlsx / maxcost_xlsx / delivery_xlsx)
         that live in the TOP-LEVEL task output dir, not _workspace. Try workspace
         first, then the task dir — else final-dir files resolve exists=false
         (codex-flagged: 最终/maxcost xlsx never showed as downloadable). */
      for (const base of [workspacePath, taskDir]) {
        const absPath = resolve(base, rel)
        // path traversal guard
        if (!absPath.startsWith(base + '/')) continue
        try {
          const s = await stat(absPath)
          return { rel_path: rel, size: s.size, exists: true }
        } catch {
          /* not under this base — try the next */
        }
      }
      return { rel_path: rel, size: null, exists: false }
    }))
    stageArtifacts[stageName] = {
      status: stage.status ?? 'pending',
      completed_at: stage.completed_at ?? null,
      extras,
      artifacts: artifactInfo,
    }
  }

  return Response.json({
    task_id: taskId,
    manifest_exists: true,
    skill_version: (manifest as { skill_version?: string })?.skill_version,
    stages: stageArtifacts,
  })
}
