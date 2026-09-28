/* v2.13.3 — 活跃度日历按月聚合（dashboard 日历热力图数据源，用户定稿 2026-07-30）。

   GET /api/tasks/activity?month=YYYY-MM →
     { month, days: { 'YYYY-MM-DD': { s, f, o } } }   // s=completed f=failed o=其余(排队/运行/等待/取消)

   口径：
   - 日 bucket 按 **SGT**（createdAt 存 naive-UTC，+8h 后取日期），与 /tasks 页
     dateFrom/dateTo 筛选（sgtDayToUtcBound）同一时区语义——日历点某天跳转后数字必须对得上。
   - 可见性：admin = 全平台；非 admin = 只有自己的任务（与 /api/tasks 主列表同口径）。
   - 轻量：纯 SQL GROUP BY，不拉行数据——支持任意历史月翻页（此前日历只能算
     /api/tasks 首屏返回的任务，翻旧月份数据不全）。 */
import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { and, eq, sql } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export async function GET(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) {
    return Response.json({ error: 'month 参数格式应为 YYYY-MM' }, { status: 400 })
  }
  // SGT 月边界 → naive-UTC 时间戳字符串（[from, to)，与 /api/tasks dateFrom 同一转换：SGT = UTC+8）
  const [y, m] = month.split('-').map(Number)
  const utc = (yy: number, mm: number) => {
    const d = new Date(Date.UTC(yy, mm - 1, 1, -8, 0, 0))   // SGT 当月 1 日 00:00 → UTC -8h
    return d.toISOString().slice(0, 19).replace('T', ' ')
  }
  const from = utc(y, m)
  const to = m === 12 ? utc(y + 1, 1) : utc(y, m + 1)

  const conditions = [
    activeTaskCondition,
    sql`${tasks.createdAt} >= ${from}`,
    sql`${tasks.createdAt} < ${to}`,
  ]
  if (auth.role !== 'admin') conditions.push(eq(tasks.userId, auth.userId))

  const rows = await db
    .select({
      day: sql<string>`to_char(${tasks.createdAt} + interval '8 hours', 'YYYY-MM-DD')`,
      s: sql<number>`count(*) FILTER (WHERE ${tasks.status} = 'completed')`,
      f: sql<number>`count(*) FILTER (WHERE ${tasks.status} = 'failed')`,
      o: sql<number>`count(*) FILTER (WHERE ${tasks.status} NOT IN ('completed', 'failed'))`,
    })
    .from(tasks)
    .where(and(...conditions))
    .groupBy(sql`to_char(${tasks.createdAt} + interval '8 hours', 'YYYY-MM-DD')`)

  const days: Record<string, { s: number; f: number; o: number }> = {}
  for (const r of rows) days[r.day] = { s: Number(r.s), f: Number(r.f), o: Number(r.o) }
  return Response.json({ month, days })
}
