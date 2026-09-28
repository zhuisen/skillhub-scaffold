import { NextRequest } from 'next/server'
import { getAuthPayload as getAuthUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { and, desc, eq, gte, inArray } from 'drizzle-orm'
import { activeTaskCondition } from '@/lib/task-visibility'

/* 提交前的「可续跑任务」检测。
 *
 * 解决的问题：一个下载到一半失败的任务，本可以点「重试」用 StageRunner 断点续跑；
 * 用户却新建了一个参数完全相同的任务 → 已下载的部分全部重下，白烧配额和时间。
 * 这个端点在新建提交前比对**归一化后的下载参数**，命中近期失败/取消的同参任务就返回候选，
 * 前端弹窗引导「转为重试」。纯读，零数据层风险。
 *
 * POST { skill, params: {...} } → { reusable: null | { taskId, createdAt, downloadedHint } }
 *
 * 归一化口径要与 worker 的 fingerprint 对齐：列表类参数排序去重；
 * 凭证 / 溯源字段 / 只影响传输不影响内容的参数不参与比对。
 */

/* 哪些 skill 参与「可续跑检测」。只对「重下载很贵」的 skill 开，避免无谓弹窗。 */
const SUPPORTED_SKILLS = new Set<string>([])
const LOOKBACK_DAYS = 7

function norm(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.map((x) => String(x).normalize('NFC').trim()).filter(Boolean))].sort()
}

export async function POST(request: NextRequest) {
  const auth = await getAuthUser(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: '请求体不是 JSON' }, { status: 400 })
  }
  const { skill, params } = body as { skill?: string; params?: Record<string, unknown> }
  if (!skill || !SUPPORTED_SKILLS.has(skill) || !params) {
    return Response.json({ reusable: null })
  }

  const askKeywords = norm(params.keywords)
  const askMonths = norm(params.months)
  const askMarket = String(params.market ?? 'US').toUpperCase()
  /* 评审 F5 — 这四个布尔改变导出内容（show_all_variants→symbolFlag 决定变体
     折叠=行集合不同；export_images→mainImage 改内容），必须参与同参判定；
     ua 只影响 transport 不比对（codex 核实）。与 worker STAGE_KEYS 对齐。 */
  const boolKey = (v: unknown) => (v === true || v === 'true' ? '1' : '0')
  const askBools = ['show_all_variants', 'export_images', 'full_export_images', 'dedupe_then_fetch_images']
    .map((k) => boolKey(params[k])).join('')
  if (!askKeywords.length || !askMonths.length) {
    return Response.json({ reusable: null })
  }

  /* 全量评审修复：months 含 'nearly'（滚动近30天窗口）时回看收紧到 24h——
     6 天前的 nearly 切片和今天字面同参但数据窗口已漂移，静默复用会混入过期数据。 */
  const lookbackMs = askMonths.includes('nearly') ? 86400_000 : LOOKBACK_DAYS * 86400_000
  const cutoff = new Date(Date.now() - lookbackMs)
  const rows = await db.select({
    id: tasks.id,
    inputParams: tasks.inputParams,
    createdAt: tasks.createdAt,
    error: tasks.error,
    userId: tasks.userId,
  }).from(tasks)
    .where(and(
      eq(tasks.skill, skill),
      inArray(tasks.status, ['failed', 'cancelled']),
      gte(tasks.createdAt, cutoff),
      activeTaskCondition,
      /* 评审 F6 + 全量评审：一律只在本人任务里找——admin 跨用户候选会把
         「新建提交」静默变成重试他人任务（配额归属/产物归属全错位）。 */
      eq(tasks.userId, auth.userId),
    ))
    /* 全量评审修复：升序+limit(50)+reverse 取的是窗口内最旧 50 条——候选超 50
       时最新的可续跑任务根本不在结果集。desc 保证候选池就是最近 50 条。 */
    .orderBy(desc(tasks.createdAt))
    .limit(50)

  for (const row of rows) {  // 已按最新优先排序
    const p = (row.inputParams ?? {}) as Record<string, unknown>
    /* 全量评审修复：排除已过人工闸门的任务（kept_asins/use_all/resume_from 在场）
       ——这类任务重试不会停 awaiting_input，会带着旧 ASIN 选择直接跑完全程，
       把用户想要的「全新撒网+人工筛选」静默替换成旧选择的成品。 */
    if (String(p.kept_asins ?? '').trim() || p.use_all_step1_asins === true || p.resume_from) continue
    if (norm(p.keywords).join('\n') !== askKeywords.join('\n')) continue
    if (norm(p.months).join('\n') !== askMonths.join('\n')) continue
    if (String(p.market ?? 'US').toUpperCase() !== askMarket) continue
    const rowBools = ['show_all_variants', 'export_images', 'full_export_images', 'dedupe_then_fetch_images']
      .map((k) => boolKey(p[k])).join('')
    if (rowBools !== askBools) continue
    /* 已下载进度提示：从 error 文案提取「已下载 n/m」（worker 失败文案自带），
       没有就不提示数字 */
    const m = /已下载\s*(\d+)\s*\/\s*(\d+)/.exec(row.error ?? '')
    return Response.json({
      reusable: {
        taskId: row.id,
        createdAt: row.createdAt,
        downloadedHint: m ? `${m[1]}/${m[2]}` : null,
        own: row.userId === auth.userId,
      },
    })
  }
  return Response.json({ reusable: null })
}
