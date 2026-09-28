'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import useSWR, { useSWRConfig } from 'swr'
import { useTaskStream } from '@/components/task/use-task-stream'
import { useAuthStore } from '@/stores/auth-store'
import { Skeleton } from '@/components/ui/feedback'
import { authFetcher } from '@/lib/client'
import { fmt } from '@/lib/format'
import { getSkillMeta, getSkillEmoji, getTaskEmoji, isHiddenAsComingSoon, SKILL_CATEGORIES } from '@/lib/ui-constants'
import { getSopBySkill, taskViewHref } from '@/lib/sops-registry'
import type { SkillDefinition, Task, TaskStatus } from '@/types'

/* 📢 版本更新公告 — 每次发版改这里（与 docs/CHANGELOG.md 对齐，写用户可感知的 2-4 条）。
   v2.6.158.1 修复：标题版本号改用公告自带的 version（原来读 NEXT_PUBLIC_APP_VERSION，
   文案却写死 → 每次发版都变成「新版本号 + 旧文案」错配。公告可以滞后，但不许错配）。 */
/* 首页右下角的「更新」公告卡。**每次发版随版本号一起改这里**（版本号写死在这，
   不读 env —— 曾出过「新版本号 + 旧文案」的错配，被用户抓包）。
   写用户能感知的 2-4 条亮点即可。 */
const RELEASE_NOTE = {
  version: '1.0.0',
  body: (
    <>
      <li style={{ marginBottom: 8 }}><b>框架首个版本</b>：登录 / 权限 / 任务队列 / 断点续跑 / 进度日志 / 产物下载 / 部署脚本全部就位。</li>
      <li style={{ marginBottom: 8 }}><b>示例 skill</b>：<code>示例导出</code> 零外部依赖，粘几行文字即可跑通整条链路。</li>
      <li><b>加自己的 skill</b>：照 <code>worker/tasks/example_export.py</code> 抄，接线清单见 <code>.claude/rules/worker-pipeline.md</code>。</li>
    </>
  ),
}

/* ═══════════ Dashboard「柔和渐变」皮肤 ═══════════
   GV_CSS 的数值是设计交接包里的权威 token，像素级保持：
   浅色 = 交接包逐字值；深色 = [data-theme="dark"] 映射到全局 token
   （交接包没定义暗色，暗色是适配层，**浅色才是验收基准**）。
   ★关键约束：全局导航不归本文件管（这里只渲染内容区）；skill 图标一律走注册表
   （getSkillEmoji / skillColor 彩色瓦片，30×30 圆角 10），禁用占位线性图标。 */
const GV_HUES = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b']
const GV_SCALE = ['#f2f4f7', '#d6f5e8', '#a9ecd2', '#5fd7ab', '#10b981']
const MONO = "'JetBrains Mono', 'SF Mono', ui-monospace, monospace"
const SANS = "'Manrope', 'Noto Sans SC', system-ui, sans-serif"

const GV_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&family=Noto+Sans+SC:wght@400;500;600;700&display=swap');
.gv{font-family:${SANS};color:#101828;background:linear-gradient(180deg,#f6f8f7,#f2f4f8);min-height:100%;-webkit-font-smoothing:antialiased;
  margin:-24px -28px -48px;padding:0}
.gv *,.gv *::before,.gv *::after{box-sizing:border-box}
.gv a{color:#047857;text-decoration:none;font-weight:600}
.gv a:hover{color:#065f46}
.gv-wrap{max-width:1400px;margin:0 auto;padding:30px 32px 60px}
.gv-num{font-feature-settings:"tnum";letter-spacing:-.3px}
.gv-mono{font-family:${MONO}}
.gv-card{background:#fff;border:1px solid #fff;border-radius:20px;box-shadow:0 1px 2px rgba(16,24,40,.04),0 12px 32px -18px rgba(16,24,40,.14)}
.gv-chead{display:flex;align-items:baseline;gap:8px;padding:17px 22px 0}
.gv-chead-t{font-size:14px;font-weight:800;letter-spacing:-.1px}
.gv-chead-s{font-size:11.5px;color:#98a2b3;font-weight:500}
.gv-chead-r{margin-left:auto;font-size:12.5px}
.gv-grid{display:grid;grid-template-columns:repeat(12,1fr);gap:16px}
.gv-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:99px;font-size:11px;font-weight:700;white-space:nowrap}
.gv-chip[data-tone="good"]{background:#ecfdf5;color:#047857}
.gv-chip[data-tone="bad"]{background:#fff1f2;color:#be123c}
.gv-chip[data-tone="wait"]{background:#fffbeb;color:#b45309}
.gv-chip[data-tone="neutral"]{background:#f2f4f7;color:#475467}
.gv-strip{display:flex;align-items:center;gap:22px;padding:13px 22px;font-size:12.5px;color:#667085;flex-wrap:wrap}
.gv-strip b{color:#101828;font-weight:700}
.gv-sep{width:1px;height:14px;background:#eef0f4}
.gv-row{display:flex;align-items:center;gap:12px;padding:10px 22px;border-top:1px solid #f5f6f8}
.gv-row-link{transition:background .1s}
.gv-row-link:hover{background:#fafbfc}
.gv-tile{width:30px;height:30px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.gv-ava{width:26px;height:26px;border-radius:99px;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.gv-kpis{display:grid;grid-template-columns:repeat(2,1fr)}
.gv-kpi{padding:18px 22px 0;overflow:hidden;min-width:0;display:flex;flex-direction:column}
.gv-kpi:nth-child(2n){border-left:1px solid #f5f6f8}
.gv-kpi:nth-child(n+3){border-top:1px solid #f5f6f8}
.gv-kpi .gv-area{margin:10px -22px 0}
.gv-btn{height:36px;padding:0 15px;border-radius:12px;border:1px solid #fff;background:#fff;font-family:inherit;font-size:12.5px;font-weight:700;color:#344054;cursor:pointer;display:inline-flex;align-items:center;gap:6px;box-shadow:0 1px 2px rgba(16,24,40,.06),0 6px 16px -10px rgba(16,24,40,.18);transition:all .15s;text-decoration:none}
.gv-btn:hover{transform:translateY(-1px);box-shadow:0 2px 4px rgba(16,24,40,.06),0 10px 22px -10px rgba(16,24,40,.22);color:#344054}
@keyframes gvRise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.gv-in{animation:gvRise .55s cubic-bezier(.22,1,.36,1) both}
@keyframes gvGrow{from{width:0}}
.gv-bar i{animation:gvGrow .9s cubic-bezier(.22,1,.36,1) both}
@keyframes gvSweep{from{stroke-dashoffset:var(--full)}}
.gv-ring{animation:gvSweep 1.1s cubic-bezier(.22,1,.36,1) both}
@keyframes gvPop{from{opacity:0;transform:scale(.85)}to{opacity:1;transform:none}}
.gv-cell{position:relative;height:46px;border-radius:12px;cursor:pointer;transition:transform .13s,box-shadow .13s;animation:gvPop .4s ease-out both}
.gv-cell:hover{transform:translateY(-2px);box-shadow:0 8px 18px -8px rgba(16,24,40,.3);z-index:2}
.gv-cell .d{position:absolute;top:6px;left:9px;font-size:10.5px;font-weight:600}
.gv-cell .v{position:absolute;bottom:6px;right:9px;font-size:13px;font-weight:800;font-feature-settings:"tnum"}
.gv-tip{position:fixed;z-index:60;pointer-events:none;background:#101828;color:#fff;font-size:11px;line-height:1.5;padding:7px 10px;border-radius:10px;box-shadow:0 8px 24px -8px rgba(16,24,40,.4);transform:translate(-50%,calc(-100% - 10px));white-space:nowrap;font-feature-settings:"tnum"}
.gv-tip b{color:#fff;font-weight:800}
.gv-tip .mut{color:#98a2b3}
.gv-area-wrap{position:relative;margin:10px -22px 0;margin-top:auto;padding-top:10px;cursor:crosshair}
.gv-area-wrap .gv-guide{position:absolute;top:0;bottom:0;width:1px;background:#d0d5dd;pointer-events:none}
.gv-rank-col2{border-left:1px solid #f5f6f8}
@media (prefers-reduced-motion: reduce){
  .gv-in,.gv-bar i,.gv-ring,.gv-cell{animation:none}
}
/* ── 深色适配（handoff 未定义暗色；映射全局 token，防「暗色白卡」回归 v2.10.1 报障）── */
[data-theme="dark"] .gv{background:var(--bg);color:var(--text)}
[data-theme="dark"] .gv-card{background:var(--surface);border-color:var(--border);box-shadow:none}
[data-theme="dark"] .gv-strip{color:var(--text-muted)}
[data-theme="dark"] .gv-strip b,[data-theme="dark"] .gv-chead-t{color:var(--text)}
[data-theme="dark"] .gv-row{border-top-color:var(--border-subtle)}
[data-theme="dark"] .gv-row-link:hover{background:var(--surface-2)}
[data-theme="dark"] .gv-kpi:nth-child(2n){border-left-color:var(--border-subtle)}
[data-theme="dark"] .gv-kpi:nth-child(n+3){border-top-color:var(--border-subtle)}
[data-theme="dark"] .gv-rank-col2{border-left-color:var(--border-subtle)}
[data-theme="dark"] .gv-sep{background:var(--border)}
[data-theme="dark"] .gv a{color:var(--primary)}
[data-theme="dark"] .gv-btn{background:var(--surface);border-color:var(--border);color:var(--text)}
[data-theme="dark"] .gv-chip[data-tone="neutral"]{background:var(--surface-3);color:var(--text-muted)}
`

/* ⚠️ SSOT: skill category color goes through SKILL_CATEGORIES from ui-constants. */
const CAT_COLOR: Record<string, string> = Object.fromEntries(
  SKILL_CATEGORIES.map(c => [c.id, c.color]),
)

interface TaskWithUser extends Task {
  username?: string | null
}

function skillColor(skillName: string): string {
  const cat = getSkillMeta(skillName).cat ?? 'utility'
  return CAT_COLOR[cat] ?? CAT_COLOR.utility
}

/* ⚠️ SSOT INVARIANT: dashboard never hardcodes skill emoji/color —
   getSkillEmoji / getSkillMeta from ui-constants only（README 关键约束 2：图标走线上注册表）. */

export default function DashboardPage() {
  const { user, isAdmin } = useAuthStore()
  const tasksKey = '/api/tasks?fields=summary'
  const { data: tasksData, isLoading: tasksLoading } = useSWR<{ tasks: TaskWithUser[] }>(tasksKey, authFetcher, {
    refreshInterval: (latest) => {
      const list = latest?.tasks ?? []
      const hasActive = list.some(t => t.status === 'queued' || t.status === 'processing')
      return hasActive ? 2_000 : 30_000
    },
    dedupingInterval: 500,
  })
  useTaskStream({ mutateKeys: [tasksKey], mutateDebounceMs: 1_500 })
  const { data: skillsData, isLoading: skillsLoading } = useSWR<{ skills: SkillDefinition[] }>('/api/skills', authFetcher, { revalidateOnFocus: false })

  const tasks = useMemo(() => tasksData?.tasks ?? [], [tasksData])
  const skills = useMemo(() => skillsData?.skills ?? [], [skillsData])
  const isLoading = tasksLoading || skillsLoading

  const stats = useMemo(() => {
    const now = Date.now()
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const todayTs = today.getTime()
    const weekAgo = now - 7 * 86_400_000
    const yesterdayTs = todayTs - 86_400_000

    const tasksToday = tasks.filter(t => new Date(t.createdAt).getTime() >= todayTs).length
    const tasksYesterday = tasks.filter(t => {
      const ts = new Date(t.createdAt).getTime()
      return ts >= yesterdayTs && ts < todayTs
    }).length
    const completed = tasks.filter(t => t.status === 'completed').length
    const failed = tasks.filter(t => t.status === 'failed').length
    const successRate = (completed + failed) > 0 ? (completed / (completed + failed)) * 100 : 0
    const failedToday = tasks.filter(t => t.status === 'failed' && new Date(t.createdAt).getTime() >= todayTs).length
    const failedYesterday = tasks.filter(t => {
      if (t.status !== 'failed') return false
      const ts = new Date(t.createdAt).getTime()
      return ts >= yesterdayTs && ts < todayTs
    }).length
    const running = tasks.filter(t => t.status === 'processing').length
    const queued = tasks.filter(t => t.status === 'queued').length

    const waitSamples = tasks
      .filter(t => t.startedAt && new Date(t.createdAt).getTime() >= now - 86_400_000)
      .map(t => (new Date(t.startedAt!).getTime() - new Date(t.createdAt).getTime()) / 1000)
      .filter(s => s >= 0 && s < 86_400)
    const avgWaitSec = waitSamples.length
      ? Math.round(waitSamples.reduce((a, b) => a + b, 0) / waitSamples.length)
      : null

    const thisWeek = tasks.filter(t => new Date(t.createdAt).getTime() >= weekAgo)
    const thisWeekDone = thisWeek.filter(t => t.status === 'completed').length
    const thisWeekFailed = thisWeek.filter(t => t.status === 'failed').length
    const thisWeekRate = (thisWeekDone + thisWeekFailed) > 0
      ? (thisWeekDone / (thisWeekDone + thisWeekFailed)) * 100
      : 0

    return {
      tasksToday, tasksYesterday,
      successRate, failedToday, failedYesterday,
      running, queued, total: tasks.length,
      avgWaitSec, thisWeekTotal: thisWeek.length, thisWeekRate,
    }
  }, [tasks])

  const myTasks = useMemo(() => tasks.filter(t => t.userId === user?.id), [tasks, user?.id])
  const myPending = myTasks.filter(t => t.status === 'queued' || t.status === 'processing')
  const myDone = myTasks.filter(t => t.status === 'completed').length

  const skillUsage = useMemo(() => {
    const counts = new Map<string, number>()
    for (const t of tasks) counts.set(t.skill, (counts.get(t.skill) ?? 0) + 1)
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count, skill: skills.find(s => s.name === name) }))
      .filter(x => x.skill && !isHiddenAsComingSoon(x.name))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)   /* 2026-07-30 用户定稿：排行榜 12 名，卡片内双列展示 */
  }, [tasks, skills])

  const personalFavorites = useMemo(() => {
    const personalUsage = new Map<string, number>()
    for (const t of myTasks) personalUsage.set(t.skill, (personalUsage.get(t.skill) ?? 0) + 1)
    const personalList = [...personalUsage.entries()]
      .map(([name, uses]) => ({ skill: skills.find(s => s.name === name), uses }))
      .filter((x): x is { skill: SkillDefinition; uses: number } => !!x.skill && !isHiddenAsComingSoon(x.skill.name))
      .sort((a, b) => b.uses - a.uses)
      .slice(0, 4)
    if (personalList.length >= 3) return personalList
    const seen = new Set(personalList.map(p => p.skill.name))
    const featured = skills
      .filter(s => getSkillMeta(s.name).featured && !isHiddenAsComingSoon(s.name) && !seen.has(s.name))
      .map(s => ({ skill: s, uses: 0 }))
    return [...personalList, ...featured].slice(0, 4)
  }, [myTasks, skills])

  const liveTasks = useMemo(() => {
    return (isAdmin ? tasks : myTasks)
      .filter(t => t.status === 'processing')
      .slice(0, 3)
  }, [isAdmin, tasks, myTasks])

  const recentMine = myTasks
    .filter(t => t.status === 'completed' || t.status === 'failed')
    .slice(0, 4)

  const teamActivity = useMemo(() => {
    if (!isAdmin) return []
    return tasks
      .filter(t => t.userId !== user?.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 4)
  }, [isAdmin, tasks, user?.id])

  /* KPI 数列：近 28 天切成 前14（幽灵虚线）/ 近14（主线）——handoff「上周期幽灵线」用真数据 */
  const scope = isAdmin ? tasks : myTasks
  const bucket28 = useMemo(() => buildDailyCounts(scope, 28), [scope])
  const done28 = useMemo(() => buildDailyCounts(scope.filter(t => t.status === 'completed'), 28), [scope])
  const fail28 = useMemo(() => buildDailyCounts(scope.filter(t => t.status === 'failed'), 28), [scope])
  const rate28 = bucket28.map((_, i) => {
    const d = done28[i]; const f = fail28[i]
    return (d + f) > 0 ? Math.round((d / (d + f)) * 100) : 0
  })
  const cur = (a: number[]) => a.slice(14)
  const prev = (a: number[]) => a.slice(0, 14)
  const cum = (a: number[]) => a.reduce<number[]>((acc, v) => { acc.push((acc[acc.length - 1] ?? 0) + v); return acc }, [])

  const dToday = stats.tasksToday - stats.tasksYesterday
  const dFailToday = stats.failedToday - stats.failedYesterday
  const dWeekRecent7 = cur(bucket28).slice(7).reduce((a, b) => a + b, 0)

  /* delta chip 语义（验收清单）：成功率↑绿 / 失败↓绿 / 任务量增减中性灰 */
  const kpiCards: GvKpi[] = isAdmin
    ? [
        /* 2×2 顺序（2026-07-30 用户定稿）：上层 今日任务|累计任务，下层 今日失败|成功率 */
        { label: '今日任务', v: String(stats.tasksToday), unit: '', sub: `近 14 日 · ${cur(bucket28).reduce((a, b) => a + b, 0)} 累计`, delta: signed(dToday), tone: 'neutral', spark: cur(bucket28), prev: prev(bucket28) },
        { label: '累计任务', v: String(stats.total), unit: '', sub: `近 14 日新增 ${cur(bucket28).reduce((a, b) => a + b, 0)}`, delta: `+${dWeekRecent7} 本周`, tone: 'neutral', spark: cum(cur(bucket28)), prev: cum(prev(bucket28)) },
        { label: '今日失败', v: String(stats.failedToday), unit: '次', sub: `近 14 日 · ${cur(fail28).reduce((a, b) => a + b, 0)} 累计`, delta: signed(dFailToday), tone: dFailToday > 0 ? 'bad' : 'good', spark: cur(fail28), prev: prev(fail28) },
        { label: '成功率', v: stats.successRate.toFixed(1), unit: '%', sub: `累计 ${stats.total} 任务`, delta: rangeBand(cur(rate28)), tone: bandDir(cur(rate28)) === 'up' ? 'good' : bandDir(cur(rate28)) === 'down' ? 'bad' : 'neutral', spark: cur(rate28), prev: prev(rate28) },
      ]
    : [
        { label: '我的待办', v: String(myPending.length), unit: '个', sub: '排队 + 运行中', delta: '—', tone: 'neutral', spark: cur(bucket28), prev: prev(bucket28) },
        { label: '我的累计', v: String(myTasks.length), unit: '', sub: `近 14 日新增 ${cur(bucket28).reduce((a, b) => a + b, 0)}`, delta: `+${dWeekRecent7} 本周`, tone: 'neutral', spark: cum(cur(bucket28)), prev: cum(prev(bucket28)) },
        { label: '失败', v: String(cur(fail28).reduce((a, b) => a + b, 0)), unit: '次', sub: '近 14 日', delta: '—', tone: 'neutral', spark: cur(fail28), prev: prev(fail28) },
        { label: '已完成', v: String(myDone), unit: '个', sub: `累计 ${myTasks.length} 任务`, delta: '—', tone: 'good', spark: cur(done28), prev: prev(done28) },
      ]

  const kpiDates = useMemo(() => {
    const base = new Date(); base.setHours(0, 0, 0, 0)
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date(base.getTime() - (13 - i) * 86_400_000)
      return `${d.getMonth() + 1}月${d.getDate()}日`
    })
  }, [])

  const maxRank = skillUsage[0]?.count ?? 1
  const now = new Date()
  const weekNum = getISOWeek(now)

  return (
    <div className="gv">
      <style>{GV_CSS}</style>
      <div className="gv-wrap">
        {isLoading ? (
          <GvSkeleton />
        ) : (
          <>
            {/* ─── 问候头 ─── */}
            <div className="gv-in" style={{ display: 'flex', alignItems: 'flex-end', marginBottom: 20, flexWrap: 'wrap', gap: 16 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, color: '#98a2b3' }}>
                  {now.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })} · {now.toLocaleDateString('zh-CN', { weekday: 'long' })}
                  <span className="gv-chip gv-mono" data-tone="neutral">WEEK {weekNum}</span>
                </div>
                <h1 style={{ margin: '10px 0 0', fontSize: 28, fontWeight: 800, letterSpacing: '-0.8px', lineHeight: 1.1 }}>
                  {greetByHour(now.getHours())}，<span style={{ color: '#98a2b3', fontWeight: 700 }}>@{user?.username ?? '...'}</span>
                </h1>
                <p style={{ margin: '8px 0 0', fontSize: 13, color: '#667085' }}>
                  {isAdmin
                    ? <>你今天有 <b className="gv-mono" style={{ color: 'inherit' }}>{myPending.length}</b> 个待处理任务 · 平台 <b className="gv-mono" style={{ color: 'inherit' }}>{stats.running}</b> 个任务正在跑 · <b className="gv-mono" style={{ color: 'inherit' }}>{stats.queued}</b> 个排队中</>
                    : <>你有 <b className="gv-mono" style={{ color: 'inherit' }}>{myPending.length}</b> 个待处理任务，已完成 <b className="gv-mono" style={{ color: 'inherit' }}>{myDone}</b> 个</>}
                </p>
              </div>
              <div style={{ marginLeft: 'auto' }}>
                <Link href="/skills" className="gv-btn">浏览 Skills</Link>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* 运行中任务实时条（线上既有模块，GV 化保留） */}
              {liveTasks.map(t => <GvLiveRow key={t.id} t={t} skills={skills} />)}

              {/* 系统状态条 */}
              {isAdmin && (
                <div className="gv-card gv-strip gv-in">
                  <span className="gv-chip" data-tone="good" style={{ fontSize: 12 }}>● 平台正常</span>
                  <span className="gv-sep" />
                  <span>运行中 <b className="gv-mono">{stats.running}</b></span>
                  <span>排队中 <b className="gv-mono">{stats.queued}</b></span>
                  <span>平均等待 <b className="gv-mono">{stats.avgWaitSec != null ? formatSec(stats.avgWaitSec) : '—'}</b></span>
                  <span className="gv-sep" />
                  <span>本周任务 <b className="gv-mono">{stats.thisWeekTotal}</b></span>
                  <span>成功率 <b className="gv-mono" style={{ color: '#047857' }}>{stats.thisWeekRate.toFixed(0)}%</b></span>
                  <Link href="/tasks" style={{ marginLeft: 'auto', fontSize: 12.5 }}>查看详情 →</Link>
                </div>
              )}

              <div className="gv-grid">
                {/* 2026-07-30 用户定稿布局：KPI 2×2(span7) + 日历(span5) 同排，排行独占整行 */}
                <GvKpis cards={kpiCards} dates={kpiDates} />
                <GvCalendar isAdmin={isAdmin} />
                <GvRank usage={skillUsage} maxRank={maxRank} />
                <GvCard span={4} title="我的最近任务" link={{ href: '/tasks', label: '查看全部' }} delay={360}>
                  <div style={{ padding: '8px 0 12px' }}>
                    {recentMine.length === 0
                      ? <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: '#98a2b3' }}>还没有任务</div>
                      : recentMine.map((t, i) => <GvTaskRow key={t.id} t={t} skills={skills} first={i === 0} showRetry />)}
                  </div>
                </GvCard>
                {isAdmin && (
                  <GvCard span={4} title="同事最近运行" sub="团队动态" link={{ href: '/tasks', label: '查看全部' }} delay={420}>
                    <div style={{ padding: '8px 0 12px' }}>
                      {teamActivity.length === 0
                        ? <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: '#98a2b3' }}>暂无团队活动</div>
                        : teamActivity.map((t, i) => <GvTaskRow key={t.id} t={t} skills={skills} first={i === 0} withUser />)}
                    </div>
                  </GvCard>
                )}
                <div style={{ gridColumn: `span 4`, display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div className="gv-card gv-in" style={{ animationDelay: '480ms' }}>
                    <div className="gv-chead">
                      <span className="gv-chead-t">快速启动</span><span className="gv-chead-s">· 推荐 Skills</span>
                      <Link className="gv-chead-r" href="/skills" style={{ fontSize: 16, lineHeight: 1 }}>+</Link>
                    </div>
                    <div style={{ padding: '8px 0 12px' }}>
                      {personalFavorites.map((f, i) => (
                        <Link key={f.skill.name} href={`/skill/${f.skill.name}`} className="gv-row gv-row-link" style={{ borderTop: i ? undefined : 'none', textDecoration: 'none', color: 'inherit', fontWeight: 400 }}>
                          <span className="gv-tile" style={{ background: skillColor(f.skill.name), color: '#fff', fontSize: 15 }}>{getSkillEmoji(f.skill.name)}</span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.skill.displayName}</span>
                            <span style={{ display: 'block', fontSize: 11, color: '#98a2b3', marginTop: 1 }}>使用 {f.uses} 次</span>
                          </span>
                          <span style={{ color: '#d0d5dd', fontSize: 14 }}>›</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                  <div className="gv-card gv-in" style={{ flex: 1, animationDelay: '540ms' }}>
                    <div className="gv-chead" style={{ alignItems: 'center' }}>
                      <span className="gv-tile" style={{ width: 28, height: 28, background: '#ecfdf5', color: '#047857', borderRadius: 9, fontSize: 13 }}>📢</span>
                      <span className="gv-chead-t">更新</span>
                      <span className="gv-chip gv-mono" data-tone="neutral">v{RELEASE_NOTE.version}</span>
                    </div>
                    <ul style={{ margin: 0, padding: '12px 22px 18px 36px', fontSize: 12, color: '#667085', lineHeight: 1.6 }}>
                      {RELEASE_NOTE.body}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ────────────────────────────── GV 组件 ────────────────────────────── */

function GvCard({ span, title, sub, link, right, children, delay = 0 }: {
  span: number; title?: string; sub?: string
  link?: { href: string; label: string }; right?: React.ReactNode
  children: React.ReactNode; delay?: number
}) {
  return (
    <div className="gv-card gv-in" style={{ gridColumn: `span ${span}`, display: 'flex', flexDirection: 'column', position: 'relative', animationDelay: `${delay}ms` }}>
      {title && (
        <div className="gv-chead">
          <span className="gv-chead-t">{title}</span>
          {sub && <span className="gv-chead-s">· {sub}</span>}
          {link && <Link className="gv-chead-r" href={link.href}>{link.label} ›</Link>}
          {right && <span className="gv-chead-r">{right}</span>}
        </div>
      )}
      {children}
    </div>
  )
}

function GvLiveRow({ t, skills }: { t: TaskWithUser; skills: SkillDefinition[] }) {
  const displayName = skills.find(s => s.name === t.skill)?.displayName ?? getSopBySkill(t.skill)?.displayName ?? t.skill
  const progress = t.progress
  const pct = progress?.percent ?? (progress && progress.total > 0 ? Math.round((progress.step / progress.total) * 100) : 0)
  const detail = progress?.stepLabel || progress?.detail || ''
  return (
    <Link href={taskViewHref(t)} className="gv-card gv-in" style={{ display: 'block', padding: '12px 22px', textDecoration: 'none', color: 'inherit', fontWeight: 400 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span className="gv-tile" style={{ background: skillColor(t.skill), color: '#fff', fontSize: 15 }}>{getTaskEmoji(t.skill)}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>{displayName}</span>
          <span className="gv-mono" style={{ fontSize: 11, color: '#98a2b3', marginLeft: 8 }}>{t.id}</span>
          {detail && <span style={{ fontSize: 11, color: '#667085', marginLeft: 8 }}>{detail}</span>}
        </span>
        <b className="gv-mono gv-num" style={{ fontSize: 15, color: '#047857' }}>{pct}%</b>
      </div>
      <div className="gv-bar" style={{ marginTop: 9, height: 6, borderRadius: 99, background: '#f2f4f7', overflow: 'hidden' }}>
        <i style={{ display: 'block', height: '100%', borderRadius: 99, width: `${pct}%`, background: 'linear-gradient(90deg,#34d39988,#0d9488)' }} />
      </div>
    </Link>
  )
}

function ring(name: string, used: number, limit: number, hue: string, extra?: string) {
  const remaining = Math.max(0, limit - used)
  const out = limit > 0 && remaining <= 0
  const pct = limit > 0 ? remaining / limit * 100 : 0
  const left = out ? `已用尽${extra ? ` · ${extra}` : ''}` : `剩 ${remaining.toLocaleString()}${extra ? ` · ${extra}` : ''}`
  return { name, pct, hue: out ? '#f43f5e' : hue, out, left }
}

interface GvKpi { label: string; v: string; unit: string; sub: string; delta: string; tone: 'good' | 'bad' | 'neutral'; spark: number[]; prev: number[] }

function GvKpis({ cards, dates }: { cards: GvKpi[]; dates: string[] }) {
  return (
    <div className="gv-card gv-kpis gv-in" style={{ gridColumn: 'span 7', animationDelay: '180ms', overflow: 'hidden' }}>
      {cards.map((k, i) => <GvKpiCell key={k.label} k={k} i={i} dates={dates} />)}
    </div>
  )
}

/* KPI 单格：面积图悬浮 → 竖线 + tooltip（日期 / 本期值 / 上周期值）。用户定稿 2026-07-30。 */
function GvKpiCell({ k, i, dates }: { k: GvKpi; i: number; dates: string[] }) {
  const [hov, setHov] = useState<{ idx: number; x: number; y: number } | null>(null)
  const n = k.spark.length
  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const idx = Math.min(n - 1, Math.max(0, Math.round((e.clientX - rect.left) / rect.width * (n - 1))))
    setHov({ idx, x: e.clientX, y: rect.top })
  }
  return (
    <div className="gv-kpi">
      <div style={{ display: 'flex', alignItems: 'center', fontSize: 12, fontWeight: 600, color: '#667085' }}>
        {k.label}
        <span className="gv-chip gv-mono" data-tone={k.tone} style={{ marginLeft: 'auto' }}>{k.delta}</span>
      </div>
      <div className="gv-num" style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-1.3px', marginTop: 9 }}>{k.v}<span style={{ fontSize: 13, color: '#98a2b3', fontWeight: 600, letterSpacing: 0 }}>{k.unit}</span></div>
      <div style={{ fontSize: 11, color: '#98a2b3', marginTop: 5 }}>{k.sub} · <span style={{ color: '#d0d5dd' }}>┄ 上周期</span></div>
      <div className="gv-area-wrap" onMouseMove={onMove} onMouseLeave={() => setHov(null)}>
        <GvArea vals={k.spark} prev={k.prev} hue={GV_HUES[i % 4]} id={i} />
        {hov && <span className="gv-guide" style={{ left: `${hov.idx / (n - 1 || 1) * 100}%` }} />}
      </div>
      {hov && createPortal(
        <div className="gv-tip gv-mono" style={{ left: hov.x, top: hov.y }}>
          <span className="mut">{dates[hov.idx] ?? ''}</span><br />
          {k.label} <b>{k.spark[hov.idx]}{k.unit}</b>
          {k.prev[hov.idx] != null && <><span className="mut"> · 上周期 </span><b>{k.prev[hov.idx]}{k.unit}</b></>}
        </div>,
        document.body,
      )}
    </div>
  )
}

function GvArea({ vals, prev, hue, id }: { vals: number[]; prev?: number[]; hue: string; id: number }) {
  const uid = useId()
  const max = Math.max(...vals, ...(prev ?? []), 1)
  const nm = (a: number[]) => a.map(v => v / max * 100)
  const d = gvSpark(nm(vals), 220, 46, 3)
  return (
    <svg width="100%" height="46" viewBox="0 0 220 46" preserveAspectRatio="none" style={{ display: 'block' }}>
      <defs>
        <linearGradient id={`gvs${id}-${uid}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor={hue} stopOpacity=".5" /><stop offset="100%" stopColor={hue} /></linearGradient>
        <linearGradient id={`gvf${id}-${uid}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={hue} stopOpacity=".28" /><stop offset="100%" stopColor={hue} stopOpacity="0" /></linearGradient>
      </defs>
      {prev && prev.length > 1 && <path d={gvSpark(nm(prev), 220, 46, 3)} fill="none" stroke="#e4e7ec" strokeWidth="1.3" strokeDasharray="3 4" />}
      <path d={`${d} L217,46 L3,46 Z`} fill={`url(#gvf${id}-${uid})`} />
      <path d={d} fill="none" stroke={`url(#gvs${id}-${uid})`} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

/* handoff dvSpark 逐字移植（平滑三次贝塞尔）*/
function gvSpark(vals: number[], w: number, h: number, pad = 2): string {
  if (vals.length === 0) return ''
  if (vals.length === 1) return `M${pad},${h - pad}`
  const max = Math.max(...vals, 1); const min = 0
  const n = vals.length
  const x = (i: number) => pad + i * (w - 2 * pad) / (n - 1)
  const y = (v: number) => h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad)
  let d = `M${x(0)},${y(vals[0])}`
  for (let i = 1; i < n; i++) {
    const xc = (x(i - 1) + x(i)) / 2
    d += ` C${xc.toFixed(1)},${y(vals[i - 1]).toFixed(1)} ${xc.toFixed(1)},${y(vals[i]).toFixed(1)} ${x(i).toFixed(1)},${y(vals[i]).toFixed(1)}`
  }
  return d
}

function GvRank({ usage, maxRank }: { usage: Array<{ name: string; count: number; skill?: SkillDefinition }>; maxRank: number }) {
  const total = usage.reduce((a, s) => a + s.count, 0)
  /* 2026-07-30 用户定稿：12 名双列（列优先——1-6 左列、7-12 右列，排行榜阅读顺序）。
     ≤6 名退化单列，右半不留空洞。 */
  const twoCol = usage.length > 6
  const colRows = twoCol ? Math.ceil(usage.length / 2) : usage.length
  return (
    <GvCard span={12} title="Skill 调用排行" sub={`累计 ${total} 次`} link={{ href: '/skills', label: '查看全部' }} delay={240}>
      <div style={{ padding: '8px 0 12px', ...(twoCol ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: `repeat(${colRows}, auto)`, gridAutoFlow: 'column' } : {}) }}>
        {usage.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: '#98a2b3' }}>暂无调用记录</div>
        ) : usage.map((r, i) => {
          const hue = GV_HUES[i % 4]
          return (
            <Link href={`/skill/${r.name}`} className={`gv-row gv-row-link${twoCol && i >= colRows ? ' gv-rank-col2' : ''}`} key={r.name} title={`${r.skill?.displayName ?? r.name} · 调用 ${r.count} 次`} style={{ borderTop: (twoCol ? i % colRows : i) ? undefined : 'none', textDecoration: 'none', color: 'inherit', fontWeight: 400 }}>
              <span style={{ width: 26, height: 26, borderRadius: 8, background: `${hue}16`, color: hue, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10.5, fontWeight: 800, flexShrink: 0 }} className="gv-mono">{i + 1}</span>
              <span className="gv-tile" style={{ background: skillColor(r.name), color: '#fff', fontSize: 15 }}>{getSkillEmoji(r.name)}</span>
              <span style={{ width: 168, fontWeight: 600, fontSize: 12.5, flexShrink: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.skill?.displayName ?? r.name}</span>
              <span className="gv-bar" style={{ flex: 1, height: 10, borderRadius: 99, background: '#f2f4f7', overflow: 'hidden' }}>
                <i style={{ display: 'block', height: '100%', borderRadius: 99, width: `${r.count / maxRank * 100}%`, background: `linear-gradient(90deg,${hue}77,${hue})`, animationDelay: `${340 + i * 90}ms` }} />
              </span>
              <b className="gv-mono gv-num" style={{ width: 20, textAlign: 'right', fontSize: 13 }}>{r.count}</b>
            </Link>
          )
        })}
      </div>
    </GvCard>
  )
}

/* ── 活跃度 · 日历热力图（当月默认 · ‹› 翻月 · 点击某天跳当日任务筛选；2026-07-30 用户定稿）──
   数据走 /api/tasks/activity?month=（SQL 按月聚合，任意历史月数据完整——不再受首屏任务列表截断）。
   点击跳转视角随角色：admin → 全部任务，普通用户 → 我的任务（API 侧本就按角色缩窄，这里对齐 tab）。 */
function GvCalendar({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter()
  const [tip, setTip] = useState<{ text: React.ReactNode; x: number; y: number } | null>(null)
  const nowD = new Date()
  const curYm = { y: nowD.getFullYear(), m: nowD.getMonth() }   // m 0-indexed
  const [ym, setYm] = useState(curYm)
  const monthKey = `${ym.y}-${String(ym.m + 1).padStart(2, '0')}`
  const { data } = useSWR<{ days: Record<string, { s: number; f: number; o: number }> }>(
    `/api/tasks/activity?month=${monthKey}`, authFetcher, { revalidateOnFocus: false },
  )
  const daysInMonth = new Date(ym.y, ym.m + 1, 0).getDate()
  const isCurMonth = ym.y === curYm.y && ym.m === curYm.m
  const dayKey = (d: number) => `${monthKey}-${String(d).padStart(2, '0')}`
  const act = (d: number) => data?.days?.[dayKey(d)] ?? { s: 0, f: 0, o: 0 }
  const totals = Array.from({ length: daysInMonth }, (_, i) => { const a = act(i + 1); return a.s + a.f + a.o })
  const monthSucc = Array.from({ length: daysInMonth }, (_, i) => act(i + 1).s).reduce((x, y) => x + y, 0)
  const monthFail = Array.from({ length: daysInMonth }, (_, i) => act(i + 1).f).reduce((x, y) => x + y, 0)
  const monthTotal = totals.reduce((x, y) => x + y, 0)
  const rate = (monthSucc + monthFail) > 0 ? Math.round(monthSucc / (monthSucc + monthFail) * 100) : 0
  const peak = Math.max(...totals, 1)
  const firstDow = (new Date(ym.y, ym.m, 1).getDay() + 6) % 7   // 周一起始偏移
  const cells: Array<{ blank?: boolean; d?: number; key: string }> = []
  for (let i = 0; i < firstDow; i++) cells.push({ blank: true, key: `b${i}` })
  for (let d = 1; d <= daysInMonth; d++) cells.push({ d, key: String(d) })
  const navBtn = (dir: -1 | 1, disabled: boolean) => (
    <button type="button" disabled={disabled}
      onClick={() => setYm(({ y, m }) => { const n = m + dir; return n < 0 ? { y: y - 1, m: 11 } : n > 11 ? { y: y + 1, m: 0 } : { y, m: n } })}
      style={{ width: 22, height: 22, borderRadius: 7, border: 'none', background: disabled ? 'transparent' : '#f2f4f7',
               color: disabled ? '#d0d5dd' : '#475467', fontSize: 12, fontWeight: 800, cursor: disabled ? 'default' : 'pointer',
               display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
      {dir < 0 ? '‹' : '›'}
    </button>
  )
  return (
    <GvCard span={5} title="活跃度日历" sub={`${ym.y}年${ym.m + 1}月 · 点某天看当日任务`} delay={300} right={
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        {navBtn(-1, false)}
        <span className="gv-mono gv-num" style={{ fontSize: 12.5, fontWeight: 800, color: '#047857' }}>{rate}%</span>
        <span className="gv-chead-s">{monthTotal} 任务</span>
        {navBtn(1, isCurMonth)}
      </span>
    }>
      <div style={{ padding: '12px 20px 4px', flex: 1 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 6, marginBottom: 7 }}>
          {['一', '二', '三', '四', '五', '六', '日'].map(w => <span key={w} style={{ textAlign: 'center', fontSize: 11, color: '#98a2b3', fontWeight: 600 }}>{w}</span>)}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 6 }}>
          {cells.map((c, idx) => {
            if (c.blank || !c.d) return <span key={c.key} />
            const a = act(c.d)
            const t = a.s + a.f + a.o
            const failOnly = a.f > 0 && a.s === 0 && a.o === 0
            const future = isCurMonth && c.d > nowD.getDate()
            const isToday = isCurMonth && c.d === nowD.getDate()
            const lvl = t === 0 ? 0 : Math.max(1, Math.ceil(t / peak * 4))
            const bg = future ? '#fbfcfd' : failOnly ? 'linear-gradient(135deg,#fb7185,#f43f5e)' : GV_SCALE[lvl]
            const dark = failOnly || lvl >= 3
            /* 2026-08-07 用户点名强化：成功/失败次数结构化加粗（绿/红），一眼分清。 */
            const title = future ? `${ym.m + 1}月${c.d}日` : t > 0 ? (
              <>
                {ym.m + 1}月{c.d}日 · 成功 <b style={{ color: '#34d399' }}>{a.s}</b> · 失败{' '}
                <b style={{ color: a.f > 0 ? '#fb7185' : undefined }}>{a.f}</b>
                {a.o ? <span className="mut"> · 其他 {a.o}</span> : null}
                <span className="mut"> · 点击查看</span>
              </>
            ) : `${ym.m + 1}月${c.d}日 · 无任务`
            return (
              <div key={c.key} className="gv-cell"
                onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ text: title, x: r.left + r.width / 2, y: r.top }) }}
                onMouseLeave={() => setTip(null)}
                onClick={() => {
                  if (future) return
                  const day = dayKey(c.d!)
                  router.push(`/tasks?dateFrom=${day}&dateTo=${day}&view=${isAdmin ? 'all' : 'mine'}`)
                }}
                style={{
                background: bg, animationDelay: `${350 + idx * 14}ms`,
                border: future ? '1.5px dashed #e4e7ec' : 'none',
                outline: isToday ? '2px solid #101828' : 'none', outlineOffset: 1.5,
                cursor: future ? 'default' : 'pointer',
              }}>
                <span className="d" style={{ color: future ? '#cbd5e1' : dark ? 'rgba(255,255,255,.8)' : '#98a2b3' }}>{c.d}</span>
                {!future && t > 0 && <span className="v" style={{ color: dark ? '#fff' : '#065f46' }}>{failOnly ? `✕${a.f}` : t}</span>}
                {a.f > 0 && a.s > 0 && !future && <span style={{ position: 'absolute', top: 6, right: 8, width: 7, height: 7, borderRadius: 99, background: '#f43f5e', boxShadow: '0 0 0 2px #fff' }} />}
              </div>
            )
          })}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 22px 16px', fontSize: 11.5, color: '#667085' }}>
        <span className="gv-chip" data-tone="good">成功 {monthSucc}</span>
        <span className="gv-chip" data-tone="bad">失败 {monthFail}</span>
        <span style={{ marginLeft: 'auto', color: '#98a2b3', fontSize: 10.5 }}>少 {GV_SCALE.slice(1).map((c, i) => <i key={i} style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: c, margin: '0 1.5px', verticalAlign: -1 }} />)} 多 · 点格子跳当日</span>
      </div>
      {/* fixed 定位必须 portal 到 body——.gv-card 的 gv-in 动画停帧后 computed transform
          是恒等 matrix（非 none），建立 containing block 把 viewport 坐标劫持为卡内坐标，
          tooltip 飞到右下角（2026-08-07 用户截图实锤）。 */}
      {tip && createPortal(
        <div className="gv-tip gv-mono" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>,
        document.body,
      )}
    </GvCard>
  )
}

const GV_STATUS: Record<TaskStatus, { label: string; tone: 'good' | 'bad' | 'wait' | 'neutral' }> = {
  completed: { label: '已完成', tone: 'good' },
  failed: { label: '失败', tone: 'bad' },
  processing: { label: '运行中', tone: 'wait' },
  queued: { label: '排队中', tone: 'wait' },
  awaiting_input: { label: '等待筛 ASIN', tone: 'wait' },
  cancelled: { label: '已取消', tone: 'neutral' },
}

function GvTaskRow({ t, skills, first, withUser, showRetry }: {
  t: TaskWithUser; skills: SkillDefinition[]; first: boolean; withUser?: boolean; showRetry?: boolean
}) {
  const { mutate } = useSWRConfig()
  const [retrying, setRetrying] = useState(false)
  const displayName = skills.find(s => s.name === t.skill)?.displayName ?? getSopBySkill(t.skill)?.displayName ?? t.skill
  const st = GV_STATUS[t.status]
  const userName = t.username || `u${t.userId}`

  async function handleRetry(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation()
    setRetrying(true)
    try {
      await fetch(`/api/tasks/${t.id}/retry`, { method: 'POST', credentials: 'include' })
      await mutate('/api/tasks')
    } finally {
      setRetrying(false)
    }
  }

  return (
    <Link href={taskViewHref(t)} className="gv-row gv-row-link" style={{ borderTop: first ? 'none' : undefined, textDecoration: 'none', color: 'inherit', fontWeight: 400 }}>
      {withUser
        ? <span className="gv-ava" style={{ background: avatarColor(userName) }}>{userName.charAt(0).toUpperCase()}</span>
        : <span className="gv-tile" style={{ background: skillColor(t.skill), color: '#fff', fontSize: 15 }}>{getTaskEmoji(t.skill)}</span>}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName}</span>
        <span style={{ display: 'block', fontSize: 11, color: '#98a2b3', marginTop: 1 }}>{withUser ? `@${userName} · ` : ''}{fmt(t.finishedAt ?? t.createdAt)}</span>
      </span>
      {showRetry && t.status === 'failed' && (
        <button onClick={handleRetry} disabled={retrying}
          style={{ fontSize: 10.5, padding: '3px 9px', borderRadius: 8, background: '#fff', border: '1px solid #fecdd3', color: '#be123c', cursor: retrying ? 'wait' : 'pointer', fontWeight: 600, fontFamily: 'inherit' }}>
          {retrying ? '...' : '重试'}
        </button>
      )}
      <span className="gv-chip" data-tone={st.tone}>{st.label}</span>
    </Link>
  )
}

function GvSkeleton() {
  return (
    <div>
      <Skeleton width={260} height={32} />
      <div style={{ marginTop: 16 }}><Skeleton width={400} height={14} /></div>
      <div style={{ marginTop: 24, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="gv-card" style={{ padding: 18 }}>
            <Skeleton width={80} height={12} />
            <div style={{ marginTop: 14 }}><Skeleton width={80} height={36} /></div>
            <div style={{ marginTop: 14 }}><Skeleton width={120} height={32} /></div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ────────────────────────────── utils ────────────────────────────── */

function buildDailyCounts(tasks: Task[], days: number): number[] {
  const out = Array(days).fill(0) as number[]
  const today = new Date(); today.setHours(0, 0, 0, 0)
  for (const t of tasks) {
    const d = new Date(t.createdAt); d.setHours(0, 0, 0, 0)
    const diff = Math.floor((today.getTime() - d.getTime()) / 86_400_000)
    if (diff >= 0 && diff < days) out[days - 1 - diff]++
  }
  return out
}

function signed(n: number): string {
  if (n === 0) return '0'
  return n > 0 ? `+${n}` : String(n)
}
function dirOf(n: number): 'up' | 'down' | 'flat' {
  return n > 0 ? 'up' : n < 0 ? 'down' : 'flat'
}
function rangeBand(arr: number[]): string {
  if (arr.length < 2) return '0%'
  const d = arr[arr.length - 1] - arr[0]
  return d === 0 ? '0%' : `${d > 0 ? '+' : ''}${d.toFixed(1)}%`
}
function bandDir(arr: number[]): 'up' | 'down' | 'flat' {
  if (arr.length < 2) return 'flat'
  return dirOf(arr[arr.length - 1] - arr[0])
}
function formatSec(s: number): string {
  if (s < 60) return `${s} 秒`
  if (s < 3600) return `${Math.round(s / 60)} 分钟`
  return `${(s / 3600).toFixed(1)} 小时`
}
function greetByHour(h: number): string {
  if (h < 5) return '夜深了'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}
function getISOWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7)
}
function avatarColor(name: string): string {
  const palette = ['#0891b2', '#db2777', '#7c3aed', '#16a34a', '#dc2626', '#a16207', '#0e7490', '#9333ea']
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}
