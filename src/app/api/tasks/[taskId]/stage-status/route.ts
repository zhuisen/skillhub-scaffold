import { NextRequest } from 'next/server'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')

/* GET /api/tasks/<id>/stage-status
   Returns the v2.3.0 manifest contents (if any) so the UI can render the
   "上次失败在 X 阶段，重试将从 Y 阶段开始" prompt + per-ASIN status table.

   Returns { supportsResume: false } if the task predates v2.3.0 (no
   _workspace), so the UI can fall back to the old "重试" button. */
export async function GET(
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

  const manifestPath = join(OUTPUT_DIR, taskId, '_workspace', 'manifest.json')
  try {
    const buf = await readFile(manifestPath, 'utf8')
    const manifest = JSON.parse(buf) as {
      stages?: Record<string, { status?: string; asin_results?: Record<string, Record<string, string>> }>
      generation?: number
      input_snapshot?: Record<string, unknown>
    }

    // Determine "where does retry resume from"
    const stageOrder = ['input', 'downloads', 'analysis']
    let resumeFrom: string | null = null
    for (const name of stageOrder) {
      const status = manifest.stages?.[name]?.status
      if (status !== 'done') {
        resumeFrom = name
        break
      }
    }

    // Aggregate per-ASIN counts for the failed banner
    const dlResults = manifest.stages?.downloads?.asin_results ?? {}
    const counts = { sales: { success: 0, permanent: 0, transient: 0, other: 0 },
                     keepa: { success: 0, permanent: 0, transient: 0, other: 0 } }
    for (const row of Object.values(dlResults)) {
      for (const lane of ['sales', 'keepa'] as const) {
        const s = row?.[lane]
        if (s === 'success') counts[lane].success++
        else if (s === 'permanent_failed') counts[lane].permanent++
        else if (s === 'transient_failed') counts[lane].transient++
        else if (s) counts[lane].other++
      }
    }

    return Response.json({
      supportsResume: true,
      generation: manifest.generation ?? 1,
      stages: stageOrder.map(name => ({
        name,
        status: manifest.stages?.[name]?.status ?? 'pending',
      })),
      resumeFrom,
      asinCounts: counts,
      inputSnapshot: manifest.input_snapshot ?? null,
    })
  } catch {
    return Response.json({ supportsResume: false })
  }
}
