import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks, users } from '@/lib/db/schema'
import { dispatchSkillTask } from '@/lib/redis'
import { generateTaskId } from '@/lib/tasks'
import { eq, and, desc, sql, or, ilike } from 'drizzle-orm'
import { auditTask } from '@/lib/audit'
import { activeTaskCondition } from '@/lib/task-visibility'
import { scrubTaskSecrets } from '@/lib/task-secrets'
import { z } from 'zod'
import { jsonWithEtag } from '@/lib/etag'
import { extractWorkload } from '@/lib/task-eta'

const SKILL_RE = /^[a-zA-Z0-9_-]+$/
const TaskCreateSchema = z.object({
  skill: z.string().regex(SKILL_RE, 'skill 含非法字符').max(50),
  inputParams: z.record(z.string(), z.unknown()).optional(),
  inputFiles: z.record(z.string(), z.unknown()).optional(),
  /* legacy aliases */
  params: z.record(z.string(), z.unknown()).optional(),
  files: z.record(z.string(), z.unknown()).optional(),
  title: z.string().max(200).optional(),
  priority: z.enum(['low', 'normal', 'high']).optional(),
  assignedTo: z.number().int().positive().optional(),
})

export async function GET(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { searchParams } = request.nextUrl
  // v2.6.32 — limit cap bumped 100 → 200 给客户 "200 条/页" 选项
  const limit = Math.min(Number(searchParams.get('limit')) || 20, 200)
  const offset = Math.max(0, Number(searchParams.get('offset')) || 0)
  const status = searchParams.get('status')
  const skill = searchParams.get('skill')
  // v2.6.32 — server-side filter，配合前端 pagination 把"过滤+分页"都推到服务端
  const q = searchParams.get('q')?.trim() ?? ''
  const dateRange = searchParams.get('dateRange') ?? ''
  const view = searchParams.get('view') ?? ''
  const ownerParam = searchParams.get('owner') ?? ''

  /* v2.6.33 — 把 status filter 跟其他 filter 分开：状态 pill 的 count 需要
     "应用除 status 外所有 filter 后的 GROUP BY status"，否则切了状态 pill
     其他 pill 全显 0（实际上别的状态下还有几十条任务）。
     baseConditions: 不含 status filter
     where:          含 status filter，给分页 query 用
     whereForCounts: 不含 status filter，给 GROUP BY status query 用
     v2.6.118 — 再拆出 conditionsNoView（不含 view / owner / status filter），
     给 admin 的 tab badge query 用 — 每个 view tab 的 badge 应反映"点这个 tab
     会看到几条"，与当前 view 无关。否则切到「我的任务」时「全部任务」badge
     变成 108（实为 mine 计数），看着像数据少了一半。 */
  const conditionsNoView = []
  conditionsNoView.push(activeTaskCondition)

  if (skill && skill !== 'all') {
    conditionsNoView.push(eq(tasks.skill, skill))
  }
  if (q) {
    // 搜 id / skill / inputParams.batch_name 任一命中
    const pattern = `%${q}%`
    conditionsNoView.push(or(
      ilike(tasks.id, pattern),
      ilike(tasks.skill, pattern),
      sql`${tasks.inputParams}->>'batch_name' ILIKE ${pattern}`,
    )!)
  }
  if (dateRange && dateRange !== 'all') {
    // PG INTERVAL：today / 7d / 30d / 90d。直接走 raw SQL 避免 drizzle 类型纠缠
    if (dateRange === 'today') {
      conditionsNoView.push(sql`${tasks.createdAt} >= CURRENT_DATE`)
    } else if (dateRange === '7d') {
      conditionsNoView.push(sql`${tasks.createdAt} >= NOW() - INTERVAL '7 days'`)
    } else if (dateRange === '30d') {
      conditionsNoView.push(sql`${tasks.createdAt} >= NOW() - INTERVAL '30 days'`)
    } else if (dateRange === '90d') {
      conditionsNoView.push(sql`${tasks.createdAt} >= NOW() - INTERVAL '90 days'`)
    }
  }

  /* v2.13.0 — 日历区间筛选：前端把 SGT 日区间转成 naive-UTC 边界（左闭右开 [from, to)）。
     createdAt 存 naive-UTC，字符串直接比较即对齐（参数化，无注入）；格式校验挡脏参数。 */
  const dateFrom = searchParams.get('dateFrom')
  const dateTo = searchParams.get('dateTo')
  const TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
  if (dateFrom && TS_RE.test(dateFrom)) conditionsNoView.push(sql`${tasks.createdAt} >= ${dateFrom}`)
  if (dateTo && TS_RE.test(dateTo)) conditionsNoView.push(sql`${tasks.createdAt} < ${dateTo}`)

  // baseConditions = conditionsNoView + view/owner filter（仅给主 query / status pill 用）
  const baseConditions = [...conditionsNoView]

  // 非 admin 永远只能看自己的；admin 默认 all（"team" view 同 all）
  if (auth.role !== 'admin') {
    baseConditions.push(eq(tasks.userId, auth.userId))
  } else if (view === 'mine') {
    baseConditions.push(eq(tasks.userId, auth.userId))
  } else if (ownerParam && ownerParam !== 'all') {
    const ownerId = Number(ownerParam)
    if (Number.isFinite(ownerId) && ownerId > 0) {
      baseConditions.push(eq(tasks.userId, ownerId))
    }
  }

  const statusCondition = (status && status !== 'all')
    ? eq(tasks.status, status)
    : null
  const where = statusCondition
    ? and(...baseConditions, statusCondition)
    : (baseConditions.length > 0 ? and(...baseConditions) : undefined)
  const whereForCounts = baseConditions.length > 0 ? and(...baseConditions) : undefined

  /* v2.6.118 — admin 的 view tab badge 计数：应用 status/skill/q/dateRange，但
     忽略 view + owner filter。FILTER WHERE 让单次扫描产出 all / mine 两个 count；
     team = all - mine（前端 / 后端都不再 SQL 重复计算）。
     非 admin 不需要 — 他们只有 mine 一个 tab。 */
  const conditionsForViewCounts = statusCondition
    ? [...conditionsNoView, statusCondition]
    : conditionsNoView
  const whereForViewCounts = conditionsForViewCounts.length > 0
    ? and(...conditionsForViewCounts)
    : undefined

  /* v1.8.0 — always LEFT JOIN users so the submitter's 称谓 (name) lands on
     the row, even for non-admin "我的任务" view. Without this join the table
     falls back to "用户#<id>" because task.username is undefined.
     v2.6.33 — 加 statusGroupBy query：返回 each status 的真实计数（应用除
     status 外所有 filter）。前端切状态 pill 时其他 pill 仍显示对应真实数量。
     v2.6.118 — admin 加 viewCountsResult：算 all / mine 两个总数给 tab badge。 */
  const queries = [
    db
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
      .where(where)
      .orderBy(desc(tasks.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)` })
      .from(tasks)
      .where(where),
    db
      .select({ status: tasks.status, count: sql<number>`count(*)` })
      .from(tasks)
      .where(whereForCounts)
      .groupBy(tasks.status),
  ] as const
  const viewCountsQuery = auth.role === 'admin'
    ? db
        .select({
          all: sql<number>`count(*)`,
          mine: sql<number>`count(*) FILTER (WHERE ${tasks.userId} = ${auth.userId})`,
        })
        .from(tasks)
        .where(whereForViewCounts)
    : null

  const [rows, countResult, statusGroupResult, viewCountsResult] = await Promise.all([
    queries[0],
    queries[1],
    queries[2],
    viewCountsQuery,
  ])

  // 聚合 statusGroupResult 成 { all, queued, processing, completed, failed }
  const statusCounts: Record<string, number> = {
    all: 0, queued: 0, processing: 0, completed: 0, failed: 0, cancelled: 0,
  }
  for (const row of statusGroupResult) {
    const c = Number(row.count)
    statusCounts.all += c
    if (row.status && row.status in statusCounts) {
      statusCounts[row.status] = c
    }
  }

  let viewCounts: { all: number; mine: number; team: number } | null = null
  if (viewCountsResult && viewCountsResult.length > 0) {
    const row = viewCountsResult[0]
    const all = Number(row.all)
    const mine = Number(row.mine)
    viewCounts = { all, mine, team: Math.max(0, all - mine) }
  }

  /* Strip injected cookie/key secrets (and other `_`-prefixed worker internals)
     from each row's inputParams before returning. Persisted for resume but must
     never cross the API boundary. */
  const scrubbed = rows.map((row) => ({
    ...row,
    inputParams: scrubTaskSecrets(row.inputParams),
  }))

  /* list-summary 投影（性能第二批①，2026-08-06 消费点全表排查后定稿）：
     progress 的 subTasks/sop_summary 等大头（单任务最大 4.4KB）在列表侧零消费者，
     inputParams 列表侧只有 4 个标量被读。opt-in `?fields=summary`——默认仍全量，
     消费点逐个切换零破坏。体量列所需的处理量在服务端预计算成 `workload`
     （extractWorkload 需要完整 inputParams，裁剪后前端算不了）；「参数▾」与
     调参重析等深读 inputParams 的路径全部是点击门控 → 懒拉 /api/tasks/<id>（保持全量）。
     注：本投影在 JS 层（省 node 序列化 + 传输 + 浏览器解析）；DB 层 jsonb 投影留作
     后续优化（perf-concurrency-plan v2）。 */
  const PROGRESS_SUMMARY_KEYS = ['step', 'total', 'percent', 'detail', 'stepLabel',
    'itemDone', 'itemTotal', 'itemFailed', 'itemLabel'] as const
  const INPUT_SUMMARY_KEYS = ['batch_name', 'sop_flow', 'from_trend_task', 'source_core_task'] as const
  const wantSummary = searchParams.get('fields') === 'summary'
  const scrubbedRows = !wantSummary ? scrubbed : scrubbed.map((row) => {
    const ip = (row.inputParams ?? {}) as Record<string, unknown>
    const pg = (row.progress ?? null) as Record<string, unknown> | null
    const ipSlim: Record<string, unknown> = {}
    for (const k of INPUT_SUMMARY_KEYS) if (ip[k] !== undefined) ipSlim[k] = ip[k]
    const pgSlim: Record<string, unknown> | null = pg && (() => {
      const o: Record<string, unknown> = {}
      for (const k of PROGRESS_SUMMARY_KEYS) if (pg[k] !== undefined) o[k] = pg[k]
      return o
    })()
    return {
      id: row.id, skill: row.skill, status: row.status,
      userId: row.userId, username: row.username, name: row.name,
      title: row.title, createdAt: row.createdAt,
      startedAt: row.startedAt, finishedAt: row.finishedAt,
      error: row.error ? String(row.error).slice(0, 200) : row.error,
      progress: pgSlim,
      inputParams: ipSlim,
      workload: extractWorkload(ip),
      // 语义与 TaskTable 旧逻辑一致：数组值按元素数累加，非空标量记 1
      inputFileCount: row.inputFiles && typeof row.inputFiles === 'object'
        ? Object.values(row.inputFiles as Record<string, unknown>)
            .reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : v ? 1 : 0), 0)
        : 0,
    }
  })

  // ETag/304（性能第二批②）：列表轮询 95% 数据未变——指纹相同直接 304 空体，传输归零
  return jsonWithEtag(request, {
    tasks: scrubbedRows,
    total: Number(countResult[0].count),
    statusCounts,
    viewCounts,
    limit,
    offset,
  })
}

export async function POST(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: '无效的 JSON' }, { status: 400 })
  }

  const parsed = TaskCreateSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json(
      { error: '参数不合法', issues: parsed.error.issues },
      { status: 400 },
    )
  }
  const data = parsed.data
  const skill = data.skill

  // 2026-05-18 — block submissions to skills marked as coming-soon (UI greys
  // them out via same set, but admins / scripts hitting the API directly need
  // this server-side defence). Single source of truth: HIDDEN_AS_COMING_SOON.
  const { isHiddenAsComingSoon } = await import('@/lib/ui-constants')
  if (isHiddenAsComingSoon(skill)) {
    return Response.json(
      { error: `${skill} 暂停使用（即将重启），请使用替代 skill 提交` },
      { status: 503 },
    )
  }

  // v2.8.0 — skill 可见性：非超管不能提交「仅超管可见」的 skill（UI 目录已隐藏，这里是服务端硬拦截）。
  const { isSkillHiddenFor } = await import('@/lib/skill-visibility')
  if (await isSkillHiddenFor(skill, auth.role === 'admin')) {
    return Response.json({ error: '无权运行该 skill（仅超级管理员可用）' }, { status: 403 })
  }

  const inputParams = data.inputParams ?? data.params
  const inputFiles = data.inputFiles ?? data.files
  const taskTitle = data.title ?? null

  /* 这里是 **per-skill 服务端校验** 的位置。
     前端拦截挡不住直接 POST 或过期草稿恢复，凡是「跑起来才会失败、且要烧配额 / 时间」的
     输入错误，都应该在这个边界 400 掉。示例：

       if (skill === 'my_skill') {
         const params = (inputParams ?? {}) as Record<string, unknown>
         if (!String(params.some_required ?? '').trim()) {
           return Response.json({ error: 'some_required 不能为空' }, { status: 400 })
         }
       }

     引用其它任务 id 的参数**必须校验归属**（task id 是可猜的顺序号，
     不校验 = 任何登录用户都能读到别人任务的数据）。 */

  // v2.6.8 — non-admin can request 'normal' only; high/low silently coerced.
  // Per Gemini 评审：严禁下放 priority（博弈论陷阱）。
  const requestedPriority = data.priority ?? 'normal'
  const taskPriority = (auth.role === 'admin') ? requestedPriority : 'normal'

  /* Only admins may set assignedTo to anyone but themselves. */
  let assignedTo: number | null = null
  if (data.assignedTo !== undefined) {
    if (auth.role !== 'admin' && data.assignedTo !== auth.userId) {
      return Response.json({ error: '仅管理员可分配任务给其他用户' }, { status: 403 })
    }
    assignedTo = data.assignedTo
  }

  const taskId = await generateTaskId(skill)

  /* 需要外部凭证（cookie / API key）的项目，在这里把凭证注入 inputParams：

       const dispatchParams: Record<string, unknown> = { ...(inputParams ?? {}) }
       if (needsCredentials(skill)) dispatchParams._credentials = await fetchPool(auth.userId)

     两条纪律：
     1. 注入的键必须以 `_` 开头 —— `src/lib/task-secrets.ts` 对下划线键**默认拒绝**，
        不会随响应回给客户端（新增的机密键顺手加进 EXPLICIT_SECRET_KEYS 更保险）。
     2. 凭证必须**落库**到 inputParams —— scheduler 派发时是从 DB 重建参数的，
        只随本次请求传的键会被丢掉（resume / retry 就拿不到了）。 */

  const dispatchParams: Record<string, unknown> = { ...(inputParams ?? {}) }

  const taskValues = {
    id: taskId,
    skill,
    status: 'queued' as const,
    userId: auth.userId,
    inputParams: dispatchParams,
    inputFiles: inputFiles ?? null,
    title: taskTitle,
    priority: taskPriority as 'low' | 'normal' | 'high',
    assignedTo,
  }
  const [created] = await db.insert(tasks).values(taskValues).returning()
  if (!created) throw new Error('任务写入失败')
  const task: typeof tasks.$inferSelect = created

  /* 剥掉注入的机密后再把新建任务回给客户端。
     dispatchParams 会落库（worker / resume 要读），但绝不能跨过 API 边界。 */
  const taskResponse = { ...task, inputParams: scrubTaskSecrets(task.inputParams) }

  /* v2.6.35 — 本地 UI 测试时通常没起 dispatch sidecar / worker；fetch 要等 10-30s
     超时才返回，UI 一直转圈。`SKIP_DISPATCH=1` 跳过整个 dispatch 调用，task 留
     'queued' 状态，UI 流转测试不被打断。
     Prod 部署绝不要设这个 env（task 永远不会真跑）。 */
  const skipDispatch = process.env.SKIP_DISPATCH === '1'
  if (skipDispatch) {
    console.warn(`[dev] SKIP_DISPATCH=1, task ${taskId} 留 queued（不会真跑）`)
    await auditTask(auth.userId, 'task.create', taskId, request, true)
    return Response.json(taskResponse, { status: 201 })
  }

  try {
    await dispatchSkillTask(taskId, skill, dispatchParams, inputFiles ?? {})
  } catch (err) {
    const msg = err instanceof Error ? err.message : '派发失败'
    // 本地开发环境 dispatch unreachable 时仍保留 queued（兜底，万一忘了设 SKIP_DISPATCH）
    const isLocalDevDispatchMiss = process.env.NODE_ENV === 'development'
      && /fetch failed|ECONNREFUSED|aborted/i.test(msg)
    if (isLocalDevDispatchMiss) {
      console.warn(`[dev] dispatch unreachable, task ${taskId} 保持 queued: ${msg}`)
      await auditTask(auth.userId, 'task.create', taskId, request, true)
      return Response.json(taskResponse, { status: 201 })
    }
    const [failed] = await db
      .update(tasks)
      .set({ status: 'failed', error: `任务派发失败: ${msg}`, finishedAt: new Date() })
      .where(eq(tasks.id, taskId))
      .returning()
    await auditTask(auth.userId, 'task.create', taskId, request, false)
    return Response.json(
      { ...failed, inputParams: scrubTaskSecrets(failed.inputParams) },
      { status: 201 },
    )
  }

  await auditTask(auth.userId, 'task.create', taskId, request, true)
  return Response.json(taskResponse, { status: 201 })
}
