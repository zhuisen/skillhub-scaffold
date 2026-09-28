import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { readdir, stat, readFile } from 'fs/promises'
import { join } from 'path'
import { activeTaskCondition } from '@/lib/task-visibility'

const OUTPUT_DIR = join(process.cwd(), 'data', 'output')

interface TaskSummary {
  total: number
  succeeded: number
  failed: number
  succeededAsins: string[]
  failedAsins: { asin: string; error: string }[]
  hasFailures: boolean
  itemLabel?: string
  marketProductExport?: {
    keywords?: string[]
    months?: string[]
    downloadedFiles?: number
    rawAsinRows?: number
    uniqueAsins?: number
    dedupedAsins?: number
    mergedFile?: string | null
    zipFile?: string | null
    mergeStats?: Record<string, unknown>
  }
  keywordResearchExport?: {
    months?: string[]
    departments?: string[]
    keyword_count_target?: number
    pages_per_subtask?: number
    pages_actual?: number
    total_retry_count?: number
    total_unique_keywords?: number
    aba_rank_min?: number | null
    aba_rank_max?: number | null
    mergedFile?: string | null
    zipFile?: string | null
    succeeded?: unknown[]
    failed?: unknown[]
  }
}

interface OutputEntry {
  filename: string
  size: number
  displayName?: string
}

function outputRank(filename: string): number {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm') || lower.endsWith('.csv') || lower.endsWith('.tsv')) return 0
  if (lower.endsWith('.zip')) return 1
  return 2
}

function sortOutputEntries(files: OutputEntry[], outputFile: string | null): OutputEntry[] {
  return [...files].sort((a, b) => {
    if (outputFile) {
      if (a.filename === outputFile) return -1
      if (b.filename === outputFile) return 1
    }
    const rankDelta = outputRank(a.filename) - outputRank(b.filename)
    if (rankDelta !== 0) return rankDelta
    return a.filename.localeCompare(b.filename, 'zh-CN')
  })
}

async function readSummary(taskDir: string): Promise<TaskSummary | null> {
  try {
    const buf = await readFile(join(taskDir, '_summary.json'), 'utf8')
    return JSON.parse(buf) as TaskSummary
  } catch {
    return null
  }
}

/* `_verify.json` 由 worker 在完成时写（可选的产物自检结果）
   right before the task is marked completed. Schema mirrors the shape the
   verify GET route returns so the UI can consume both interchangeably.
   We surface it on the outputs response so OverviewTab can render the verify
   banner without an extra fetch. */
async function readVerify(taskDir: string): Promise<unknown | null> {
  try {
    const buf = await readFile(join(taskDir, '_verify.json'), 'utf8')
    return JSON.parse(buf)
  } catch {
    return null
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

  const [task] = await db
    .select()
    .from(tasks)
    .where(and(...conditions))
    .limit(1)

  if (!task) {
    return Response.json({ error: '任务不存在' }, { status: 404 })
  }

  /* New layout (post-2026-05-09): per-task subdir at OUTPUT_DIR/<task_id>/ */
  const taskDir = join(OUTPUT_DIR, taskId)
  let files: OutputEntry[] = []
  let summary: TaskSummary | null = null
  let verify: unknown = null

  try {
    const entries = await readdir(taskDir)
    files = await Promise.all(
      entries
        .filter((f) => !f.startsWith('_') /* hide _summary.json _succeeded.txt _verify.json */)
        .map(async (filename) => {
          const info = await stat(join(taskDir, filename))
          return { filename, size: info.size }
        }),
    )
    summary = await readSummary(taskDir)
    verify = await readVerify(taskDir)
  } catch {
    /* Subdir doesn't exist — fall back to legacy layout for old tasks */
    try {
      const allFiles = await readdir(OUTPUT_DIR)
      const legacyFiles = allFiles.filter((f) => f.startsWith(taskId + '__') || f.startsWith(taskId + '-'))
      if (task.outputFile && allFiles.includes(task.outputFile) && !legacyFiles.includes(task.outputFile)) {
        legacyFiles.push(task.outputFile)
      }
      files = await Promise.all(
        legacyFiles.map(async (filename) => {
          const info = await stat(join(OUTPUT_DIR, filename))
          /* Strip legacy task_id prefix from display name for cleaner UI */
          const displayName = filename.startsWith(taskId + '__')
            ? filename.slice(taskId.length + 2)
            : filename
          return { filename, size: info.size, displayName }
        }),
      )
    } catch {
      files = []
    }
  }

  files = sortOutputEntries(files, task.outputFile ?? null)

  return Response.json({ files, summary, verify })
}
