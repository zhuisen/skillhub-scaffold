'use client'

import { Fragment, use, useCallback, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { marked } from 'marked'

import type { Task, OutputFile, ChainEntry, SkillDefinition } from '@/types'
import { authFetcher, authHeaders } from '@/lib/client'
import { fmt, fullFmt, formatBytes, formatDuration } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { Button, IconButton } from '@/components/ui/button'
import { Card, PageHeader } from '@/components/ui/card'
import { Modal } from '@/components/ui/overlay'
import { Badge, StatusPill } from '@/components/ui/badge'
import { Avatar } from '@/components/ui/avatar'
import { EmptyState, Skeleton } from '@/components/ui/feedback'
import { Icon, type IconName } from '@/components/icons'
import { getTaskEmoji } from '@/lib/ui-constants'
import { getSop, getSopBySkill, sopHasWizardTaskView } from '@/lib/sops-registry'
import { SOP_LOG_STEPS } from '@/lib/sop-log-steps'

import { ChainTimeline } from '@/components/task/chain-timeline'
import { ProgressSteps } from '@/components/task/progress-steps'
import { SopStepRail } from '@/components/task/sop-step-rail'
import { useTaskStream } from '@/components/task/use-task-stream'
import { EditableTaskName } from '@/components/task/editable-task-name'
import { ReanalyzeModal } from '@/components/task/reanalyze-modal'
/* 富概览组件（按 skill 条件渲染的图表）一律走 `next/dynamic` 按需加载，
 * 别静态 import —— 否则每个任务详情首包都会带上所有图表库。
 * `ssr: false`：这些组件都是客户端按 taskId 自取数，服务端渲染没意义。
 *
 *   const overviewLoading = () => <Skeleton width="100%" height={180} />
 *   const MyOverview = nextDynamic(
 *     () => import('@/components/task/my-overview').then((m) => m.MyOverview),
 *     { ssr: false, loading: overviewLoading },
 *   )
 *
 * 做了富概览记得同步登记 `src/components/skill/skill-overview-preview.tsx` 的 OVERVIEW_MAP，
 * 「查看文档」弹窗才有效果示例。 */
import { RunLogViewer } from '@/components/task/run-log-viewer'

/* 支持「分析链」（一个任务可以从另一个任务派生，形成版本链）的 skill。
   登记后任务详情页会拉 `/api/tasks/<id>/chain` 显示链路时间线。 */
const CHAIN_SKILLS = new Set<string>([])

/* 「调参重析」时**复用源任务已下载的数据**（而不是重新下载）的 skill。
   登记后重析横幅会明说「复用已下载数据，不重新下载」。 */
const REANALYZE_REUSES_DOWNLOADS = new Set<string>([])

interface ReportData {
  report?: string
  narrative?: string
  drill?: string
}

interface TaskSummaryData {
  total: number
  succeeded: number
  failed: number
  succeededAsins: string[]
  failedAsins: { asin: string; error: string }[]
  hasFailures: boolean
  itemLabel?: string
  marketProductExport?: {
    downloadedFiles?: number
    rawAsinRows?: number
    uniqueAsins?: number
    dedupedAsins?: number
    mergedFile?: string | null
    zipFile?: string | null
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
    succeeded?: {
      keyword: string
      pages_actual?: number
      pages_requested?: number
      rows?: number
      uniqueKeywords?: number
      abaRankMin?: number | null
      abaRankMax?: number | null
      retryCount?: number
      file?: string
      cookieId?: number | null
    }[]
    failed?: { keyword: string; error: string }[]
  }
}

type TabKey = 'overview' | 'logs' | 'artifacts' | 'params'
type ReportTabKey = 'report' | 'narrative' | 'drill'

const FILE_PALETTE: Record<string, { color: string; icon: IconName }> = {
  xlsx: { color: '#10B981', icon: 'file-spreadsheet' },
  xlsm: { color: '#10B981', icon: 'file-spreadsheet' },
  csv: { color: '#10B981', icon: 'file-spreadsheet' },
  tsv: { color: '#10B981', icon: 'file-spreadsheet' },
  json: { color: '#F59E0B', icon: 'file-code' },
  md: { color: '#3B82F6', icon: 'file-text' },
  txt: { color: '#3B82F6', icon: 'file-text' },
  pdf: { color: '#EF4444', icon: 'file-text' },
  png: { color: '#8B5CF6', icon: 'image' },
  jpg: { color: '#8B5CF6', icon: 'image' },
  jpeg: { color: '#8B5CF6', icon: 'image' },
  webp: { color: '#8B5CF6', icon: 'image' },
  zip: { color: '#64748B', icon: 'archive' },
}

/* ── 下载反馈 store ────────────────────────────────────────────────────
   2026-08-07 下载链路优化:产物下载改浏览器直链托管(a[href] + 服务端 Range
   断点续传),页内不再有字节级进度——store 只保留「已交给浏览器」短暂脉冲,
   按下载 URL 索引。模块级 store + useSyncExternalStore:头部按钮、报告页
   按钮、两处产物卡片列表显示同一份状态,走 props 要穿 4 层组件。 */
interface DownloadUiState {
  status: 'done'
}

const downloadStore = {
  states: {} as Record<string, DownloadUiState>,
  listeners: new Set<() => void>(),
  set(url: string, st: DownloadUiState | null) {
    const next = { ...downloadStore.states }
    if (st === null) delete next[url]
    else next[url] = st
    downloadStore.states = next
    downloadStore.listeners.forEach((l) => l())
  },
  subscribe(l: () => void) {
    downloadStore.listeners.add(l)
    return () => { downloadStore.listeners.delete(l) }
  },
}

function useDownloadState(url: string): DownloadUiState | undefined {
  return useSyncExternalStore(
    downloadStore.subscribe,
    () => downloadStore.states[url],
    () => undefined,
  )
}

function fileMeta(filename: string) {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  return FILE_PALETTE[ext] ?? { color: 'var(--text-muted)', icon: 'file' as IconName }
}

function fileLabel(filename: string): string {
  /* 多个 zip 共存时
     需要差异化标签让客户在产物面板上一眼分清「完整包」vs「单独的销量/价格包」。 */
  if (filename === '打包下载.zip' || filename.startsWith('季节性看板-')) return '完整打包（销量+价格+看板）'
  if (filename === '销量打包下载.zip') return '销量打包（仅 sales xlsx）'
  if (filename === '价格打包下载.zip') return '价格打包（仅 keepa xlsx）'
  if (filename.includes('-merged') && filename.endsWith('.xlsx')) return '合并去重总表'
  if (filename.endsWith('_月度销量合并.xlsx')) return '合并销量宽表'
  if (filename.endsWith('_月度价格合并.xlsx')) return '合并价格宽表'
  const lower = filename.toLowerCase()
  if (lower.endsWith('.xlsx') && (lower.includes('ziti_combine') || lower.includes('combine'))) return '销量价格合并宽表'
  if (lower.endsWith('.zip')) return '打包下载'
  if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm') || lower.endsWith('.csv') || lower.endsWith('.tsv')) return 'Excel 数据'
  if (lower.endsWith('.md')) return '分析报告'
  if (lower.endsWith('.json')) return 'JSON 数据'
  return filename
}

interface RowProps {
  k: ReactNode
  v: ReactNode
}

function Row({ k, v }: RowProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
      <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{k}</span>
      <span style={{ fontSize: 12.5, color: 'var(--text)', textAlign: 'right', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{v}</span>
    </div>
  )
}

export default function TaskDetailPage({ params }: { params: Promise<{ taskId: string }> }) {
  const { taskId } = use(params)
  const router = useRouter()
  const { user, isAdmin } = useAuthStore()

  /* ---------- data fetching ---------- */
  /* v2.2.3 — adaptive polling 让用户提交任务后立刻有响应：
       queued     → 1s（worker 拾起前；通常 < 2s 就 flip 到 processing）
       processing → 1s（v2.6.0 提速：worker 端写入有 500ms throttle，PG 顶得住）
       terminal   → 0（停止 poll）
     v2.6.0：之前 5s 在长任务里给客户"卡死"错觉；改 1s 配合 worker 端 ProgressReporter
     的 500ms throttle 总体写频率没增加多少，但 UI 感知大幅提升。
     v2.6.1：dedupingInterval 默认 2000ms 会把 refreshInterval=1000 退化成 2s 真实间隔。
     调到 500ms 让 1s poll 真正生效。
     v2.6.7：SSE 上线后这是 fallback。SSE 健康时 poll 退到 5s（事件触发已即时）；
     SSE 永久降级 → 回 1s poll。 */
  const taskKey = `/api/tasks/${taskId}`
  const sseTaskIdRef = useRef<string | null>(null)
  const { connected: sseConnected, permanentlyDowngraded: sseDowngraded } = useTaskStream({
    enabled: true,
    onEvent: (e) => {
      if (e.taskId === taskId && sseTaskIdRef.current !== e.ts) {
        sseTaskIdRef.current = e.ts
      }
    },
    mutateKeys: [taskKey],
    /* 第二批④ — 1s 防抖合并 progress 风暴（最高 200ms 一发）；trailing 保证
     * 窗口尾必刷，terminal 事件最多延迟 1s，1s/5s 轮询兜底仍在。 */
    mutateDebounceMs: 1_000,
    /* v2.6.14 — 详情页只关心当前 taskId 的事件，其他任务事件不触发 mutate
     * 避免无谓 refetch（per-user 通道会含同用户所有任务的事件）。*/
    shouldMutate: (e) => e.taskId === taskId,
  })

  const { data: task, mutate } = useSWR<Task>(
    taskKey,
    authFetcher,
    {
      refreshInterval: (latest: Task | undefined) => {
        if (!latest) return 1_000
        if (latest.status === 'queued') return 1_000
        if (latest.status === 'processing') {
          // SSE healthy → relax to 5s (events drive UI in real time)
          // SSE downgraded or never connected → keep 1s as before
          return sseConnected && !sseDowngraded ? 5_000 : 1_000
        }
        return 0
      },
      dedupingInterval: 500,
    },
  )

  const { data: filesData } = useSWR<{
    files: OutputFile[]
    summary?: TaskSummaryData | null
  }>(
    task?.status === 'completed' ? `/api/tasks/${taskId}/outputs` : null,
    authFetcher,
  )

  const { data: reportData } = useSWR<ReportData>(
    task?.status === 'completed' ? `/api/tasks/${taskId}/report` : null,
    authFetcher,
  )

  const { data: chainData } = useSWR<{ chain: ChainEntry[]; currentVersion: number }>(
    CHAIN_SKILLS.has(task?.skill ?? '') ? `/api/tasks/${taskId}/chain` : null,
    authFetcher,
  )

  const { data: skillsData } = useSWR<{ skills: SkillDefinition[] }>(
    '/api/skills',
    authFetcher,
    { revalidateOnFocus: false },
  )

  /* ---------- local state ---------- */
  const [tab, setTab] = useState<TabKey>('overview')
  const [activeReportTab, setActiveReportTab] = useState<ReportTabKey>('report')
  const [reanalyzeOpen, setReanalyzeOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  /* ---------- derived ---------- */
  const skill = useMemo(() => skillsData?.skills.find((s) => s.name === task?.skill), [skillsData, task?.skill])
  /* SOP 的 skill 不在 skills-registry 里 → 回落到 SopDef 拿显示名和面包屑目标（→ /sop/...）。
     普通 derived const 即可：getSopBySkill 是 O(1) Map 查表、返回模块级稳定引用，
     手动 memo 没有收益。

     SOP 派生出来的**前置子任务**（本身是独立 skill，但由某个 SOP 流程创建）也要把面包屑
     指回 SOP 向导，让用户一键回去填新单。判据 = inputParams 里带 `sop_flow` 标记；
     没有标记的独立任务仍回 /skill/ 表单。 */
  const sopFlow = (task?.inputParams as Record<string, unknown> | undefined)?.sop_flow
  const subTaskSop = typeof sopFlow === 'string' && sopFlow ? getSop(sopFlow) : undefined
  const sopDef = (task?.skill ? getSopBySkill(task.skill) : undefined) ?? subTaskSop
  const skillDisplay = skill?.displayName ?? sopDef?.displayName ?? task?.skill ?? ''

  const files = filesData?.files ?? []

  const reportTabs = useMemo(() => {
    if (!reportData) return []
    return ([
      reportData.report ? { key: 'report' as const, label: '分析报告' } : null,
      reportData.narrative ? { key: 'narrative' as const, label: '商业叙述' } : null,
      reportData.drill ? { key: 'drill' as const, label: '钻取报告' } : null,
    ].filter(Boolean) as { key: ReportTabKey; label: string }[])
  }, [reportData])

  /* ---------- handlers ---------- */
  /* 2026-08-07 下载链路优化:fetch→Blob 内存缓冲改浏览器直链托管——原生下载
     管理(进度/暂停/续传,配合服务端 Range),刷新/关页不再作废下载,页面内存
     占用归零。此前 fetch 路径无超时无 abort,连接挂死会把按钮永久锁在
     「下载中」;直链把这类网络问题全部交还浏览器处理。 */
  const handleDownload = useCallback((url: string) => {
    const a = document.createElement('a')
    a.href = url
    document.body.appendChild(a)
    a.click()
    a.remove()
    downloadStore.set(url, { status: 'done' })
    setTimeout(() => {
      if (downloadStore.states[url]?.status === 'done') downloadStore.set(url, null)
    }, 2500)
  }, [])

  /* 主 zip(头部「下载产物」+ 报告页「下载全部」共用同一 URL/状态) */
  const mainZipDownload = useDownloadState(`/api/tasks/${taskId}/download`)

  const handleAction = useCallback(async (action: 'cancel' | 'retry' | 'delete') => {
    const method = action === 'delete' ? 'DELETE' : 'POST'
    const url = action === 'delete' ? `/api/tasks/${taskId}` : `/api/tasks/${taskId}/${action}`
    const res = await fetch(url, { method, headers: authHeaders() })
    if (!res.ok) return
    if (action === 'delete') {
      router.push('/tasks')
    } else {
      mutate()
    }
  }, [taskId, mutate, router])


  const handleCopyParams = useCallback(async () => {
    if (!task?.inputParams) return
    const cleaned = Object.fromEntries(
      Object.entries(task.inputParams).filter(([k]) => !k.startsWith('_')),
    )
    try {
      await navigator.clipboard.writeText(JSON.stringify(cleaned, null, 2))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable */ }
  }, [task])

  /* ---------- loading ---------- */
  if (!task) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Skeleton height={32} width={320} />
        <Skeleton height={140} />
        <Skeleton height={240} />
      </div>
    )
  }

  /* ---------- header ---------- */
  const isProcessingOrQueued = task.status === 'queued' || task.status === 'processing'

  /* v1.8.0 — task GET now JOINs users.{username,name}. Prefer 称谓 first;
     fall back to joined username; for legacy rows or when joined fields are
     missing, use the current viewer's own name/username if it's their task,
     else `用户#<id>`. */
  const joinedName = task.name?.trim()
  const joinedUsername = task.username ?? null
  const isSelf = task.userId === user?.id
  const ownerLabel =
    joinedName ||
    joinedUsername ||
    (isSelf ? (user?.name?.trim() || user?.username) : null) ||
    `用户#${task.userId}`
  const ownerAvatar = {
    username: joinedUsername ?? (isSelf ? user?.username : `u${task.userId}`),
    name: joinedName || (isSelf ? user?.name?.trim() : undefined) || undefined,
  }

  const headerActions: ReactNode[] = []
  if (isProcessingOrQueued) {
    headerActions.push(
      <Button key="cancel" variant="danger-soft" icon="x" onClick={() => handleAction('cancel')}>取消任务</Button>,
    )
  }
  if (task.status === 'failed' || task.status === 'cancelled') {
    headerActions.push(
      <Button key="retry" variant="primary" icon="refresh" onClick={() => handleAction('retry')}>重试</Button>,
    )
  }
  if (task.status === 'completed') {
    headerActions.push(
      <Button
        key="download"
        variant="primary"
        icon="download"
        onClick={() => handleDownload(`/api/tasks/${taskId}/download`)}
      >
        {mainZipDownload?.status === 'done' ? '已交给浏览器下载 ✓' : '下载产物'}
      </Button>,
    )
    headerActions.push(
      <Button key="copy" variant="secondary" icon="copy" onClick={handleCopyParams}>
        {copied ? '已复制' : '复制配置'}
      </Button>,
    )
    /* per-skill 的头部动作按钮加在这里（例：调参重析 / 二次校验）：

         if (task.skill === 'my_skill') {
           headerActions.push(
             <Button key="reanalyze" variant="soft" icon="sparkles" onClick={() => setReanalyzeOpen(true)}>
               调参重析
             </Button>,
           )
         }
     */
  }
  if (!isProcessingOrQueued) {
    headerActions.push(
      <Button key="delete" variant="ghost" icon="trash" onClick={() => handleAction('delete')}>删除</Button>,
    )
  }

  /* ---------- right rail rows ---------- */
  const rightInfo: { k: ReactNode; v: ReactNode }[] = []
  rightInfo.push({
    k: 'Skill',
    v: <Link href={`/skill/${task.skill}`} style={{ color: 'var(--primary)' }}>{skillDisplay}</Link>,
  })
  rightInfo.push({
    k: '任务 ID',
    v: <span className="mono" style={{ fontSize: 11 }}>{task.id}</span>,
  })
  rightInfo.push({
    k: '提交者',
    v: (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Avatar user={ownerAvatar} size={18} />
        <span style={{ fontSize: 12.5 }}>{ownerLabel}</span>
      </span>
    ),
  })
  const worker = (task.progress as { worker?: string } | null)?.worker
  rightInfo.push({
    k: '执行节点',
    v: <span className="mono" style={{ fontSize: 11 }}>{worker ?? '—'}</span>,
  })
  rightInfo.push({
    k: '提交时间',
    v: <span style={{ fontSize: 11.5 }}>{fullFmt(task.createdAt)}</span>,
  })
  rightInfo.push({
    k: '开始时间',
    v: <span style={{ fontSize: 11.5, color: task.startedAt ? 'var(--text)' : 'var(--text-subtle)' }}>{task.startedAt ? fullFmt(task.startedAt) : '未开始'}</span>,
  })
  rightInfo.push({
    k: '结束时间',
    v: <span style={{ fontSize: 11.5, color: task.finishedAt ? 'var(--text)' : 'var(--text-subtle)' }}>{task.finishedAt ? fullFmt(task.finishedAt) : '未完成'}</span>,
  })
  if (task.startedAt && task.finishedAt) {
    const seconds = (new Date(task.finishedAt).getTime() - new Date(task.startedAt).getTime()) / 1000
    rightInfo.push({ k: '耗时', v: <span className="mono">{formatDuration(seconds)}</span> })
  }

  /* ---------- events ---------- */
  const events: { time: string; label: string; icon: IconName; color: string }[] = []
  events.push({ time: task.createdAt, label: '任务创建', icon: 'plus', color: 'var(--primary)' })
  if (task.startedAt) events.push({ time: task.startedAt, label: '开始执行', icon: 'play', color: 'var(--info)' })
  if (task.finishedAt) {
    events.push({
      time: task.finishedAt,
      label: task.status === 'completed' ? '执行成功' : task.status === 'failed' ? '执行失败' : task.status === 'cancelled' ? '任务取消' : '执行结束',
      icon: task.status === 'completed' ? 'check' : task.status === 'failed' ? 'x' : 'stop',
      color: task.status === 'completed' ? 'var(--success)' : task.status === 'failed' ? 'var(--danger)' : 'var(--text-muted)',
    })
  }

  /* ---------- input files ---------- */
  const inputFilesEntries: { name: string; label?: string }[] = []
  if (task.inputFiles && typeof task.inputFiles === 'object') {
    for (const [key, val] of Object.entries(task.inputFiles)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === 'string') inputFilesEntries.push({ name: item, label: key })
          else if (item && typeof item === 'object' && 'name' in item) inputFilesEntries.push({ name: String((item as { name: unknown }).name), label: key })
        }
      } else if (typeof val === 'string') {
        inputFilesEntries.push({ name: val, label: key })
      } else if (val && typeof val === 'object' && 'name' in val) {
        inputFilesEntries.push({ name: String((val as { name: unknown }).name), label: key })
      }
    }
  }

  /* ---------- reanalyze reason banner ---------- */
  const reanalyzeReason = task.inputParams?._reanalyze_reason as string | undefined
  const reanalyzeFrom = task.inputParams?._reanalyze_from as string | undefined
  /* dev-only 免下载回放：本任务复用了某历史任务的已下载数据（未重新下载）。
     replay_task 仅在 SKILL_REPLAY_ENABLED=1 的本地环境下的 dev 下拉里才可能被设置，
     生产环境永不出现 → 出现即说明确实走了回放，据此在概览顶部标注。 */
  const replayFrom = ((task.inputParams?.replay_task as string | undefined) ?? '').trim() || undefined

  /* ---------- subtitle ---------- */
  const headerSubtitle = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <span className="mono" style={{ fontSize: 12 }}>{task.id}</span>
      <span style={{ color: 'var(--text-subtle)' }}>·</span>
      <span style={{ fontSize: 12 }}>由 {ownerLabel} 提交于 {fullFmt(task.createdAt)}</span>
    </span>
  )

  /* Surface partial-failure state inline with the status pill so concierge can
   * see at-a-glance that a 'completed' task didn't finish 100%. Source of truth
   * is the persisted progress.itemFailed (set by worker on completion); falls
   * back to filesData.summary when summary.json is reachable. */
  const itemTotal = task.progress?.itemTotal
  const itemFailed = task.progress?.itemFailed ?? 0
  const itemLabel = task.progress?.itemLabel ?? '项'
  const summaryFailed = filesData?.summary?.hasFailures ? filesData.summary.failed : 0
  const summaryTotal = filesData?.summary?.total
  const partialFailed = task.status === 'completed' ? Math.max(itemFailed, summaryFailed) : 0
  const partialTotal = task.status === 'completed' ? (summaryTotal ?? itemTotal ?? 0) : 0
  const isPartial = task.status === 'completed' && partialFailed > 0 && partialTotal > 0
  const partialOk = isPartial ? partialTotal - partialFailed : 0

  /* 顶部最大字样改成"任务名"，skill 名移到 breadcrumb 末尾。
     任务名优先级：title > skill displayName（默认名）> id（最后 fallback）。
     之所以 skill displayName 优先于 id：title 留空时用户希望看到的是
     "MJ销量下载" 这种业务名，而不是 "202605090022" 一串数字。 */
  const taskName = task.title?.trim() || skillDisplay || task.id
  /* v2.3.1 — inline editable title. Click name → input; Enter saves, Esc cancels.
     PATCH /api/tasks/<id> persists; mutate() re-fetches so the same name shows
     up everywhere (history table, task list, breadcrumb). */
  const headerTitle = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 24, lineHeight: 1, flexShrink: 0 }}>{getTaskEmoji(task.skill)}</span>
      <EditableTaskName
        taskId={taskId}
        currentName={taskName}
        currentTitle={task.title ?? null}
        skillDisplay={skillDisplay}
        onSaved={() => mutate()}
      />
      <StatusPill status={task.status} />
      {isPartial && (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          padding: '4px 8px',
          fontSize: 11.5, fontWeight: 600,
          color: 'var(--warning)',
          background: 'var(--warning-soft)',
          border: '1px solid color-mix(in oklch, var(--warning) 35%, transparent)',
          borderRadius: 'var(--radius-xs)',
          lineHeight: 1,
        }}>
          <Icon name="alert-triangle" size={12} />
          部分完成 {partialOk}/{partialTotal} {itemLabel}
        </span>
      )}
    </span>
  )

  return (
    <div>
      <PageHeader
        breadcrumb={sopDef ? [
          /* SOP 任务全链（2026-07-30 用户定稿）：SOPs > SOP名(文字) > SOP名(pill·回新 SOP)
             > 任务id(pill·回向导任务视图，仅有向导内视图的 SOP) > 详情日志(当前页)。
             每段可点回对应版块。 */
          { label: 'SOPs', href: '/sops' },
          { label: sopDef.displayName },
          { label: sopDef.displayName, href: `/sop/${sopDef.name}` },
          ...(sopHasWizardTaskView(sopDef.name)
            /* 趋势子任务向导不支持按主任务位加载 → id 段降级纯文字 */
            ? [{ label: task.id, href: `/sop/${sopDef.name}?task=${task.id}` }, { label: '详情日志' }]
            : [{ label: task.id }]),
        ] : [
          /* 普通 skill 任务同构：Skills > skill名(文字) > skill名(pill·回表单) > 任务id(当前) */
          { label: 'Skills', href: '/skills' },
          { label: skillDisplay },
          { label: skillDisplay, href: `/skill/${task.skill}` },
          { label: task.id },
        ]}
        title={headerTitle}
        subtitle={headerSubtitle}
        actions={<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{headerActions}</div>}
      />

      <div className="grid-side-mobile-stack" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 280px', gap: 20 }}>
        {/* LEFT */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          {/* SOP 专属横向步骤 rail（仅 SOP 任务渲染，非 SOP 任务零回归） */}
          {sopDef && <SopStepRail task={task} />}

          {chainData && chainData.chain.length > 0 && (
            <ChainTimeline taskId={taskId} chain={chainData.chain} currentVersion={chainData.currentVersion} />
          )}

          {replayFrom && (
            <Card padded style={{ background: 'var(--surface-2)', borderColor: 'var(--border)' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
                <span style={{ flexShrink: 0 }}>🧪</span>
                <span style={{ color: 'var(--text-muted)' }}>免下载回放（本地测试）· 复用历史任务</span>
                <Link href={`/tasks/${replayFrom}`} className="mono" style={{ color: 'var(--primary)' }}>
                  {replayFrom}
                </Link>
                <span style={{ color: 'var(--text-subtle)', marginLeft: 'auto' }}>
                  的已下载数据，未重新下载
                </span>
              </div>
            </Card>
          )}

          {reanalyzeReason && (
            <Card padded style={{ background: 'color-mix(in oklch, var(--warning-soft) 60%, var(--surface))', borderColor: 'var(--warning)' }}>
              <div style={{ display: 'flex', gap: 12 }}>
                <Icon name="info" size={18} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 2 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ fontSize: 13, fontWeight: 600, color: 'var(--warning)' }}>重新分析原因</h3>
                  <p style={{ marginTop: 6, fontSize: 13, color: 'var(--text)', lineHeight: 1.6 }}>{reanalyzeReason}</p>
                  {reanalyzeFrom && (
                    <p style={{ marginTop: 8, fontSize: 11.5, color: 'var(--text-muted)' }}>
                      来源任务:{' '}
                      <Link href={`/tasks/${reanalyzeFrom}`} className="mono" style={{ color: 'var(--primary)' }}>
                        {reanalyzeFrom}
                      </Link>
                    </p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {!reanalyzeReason && reanalyzeFrom && (
            <Card padded style={{ background: 'var(--surface-2)', borderColor: 'var(--border)' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
                <Icon name="sparkles" size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <span style={{ color: 'var(--text-muted)' }}>调参重析自源任务:</span>
                <Link href={`/tasks/${reanalyzeFrom}`} className="mono" style={{ color: 'var(--primary)' }}>
                  {reanalyzeFrom}
                </Link>
                <span style={{ color: 'var(--text-subtle)', marginLeft: 'auto' }}>
                  {REANALYZE_REUSES_DOWNLOADS.has(task.skill)
                    ? '复用其下载数据，仅重跑分析阶段'
                    : '复用其上传文件，仅改参数重跑'}
                </span>
              </div>
            </Card>
          )}

          {/* v2.2.3 — queued 也渲染 ProgressSteps：用 worker 拾起前的占位卡片让用户
             立刻看到反馈，不用等 5s poll。ProgressSteps 内部会根据 status 自己 render
             "排队中" 状态（dot 待激活，进度条 0%）。 */}
          {(task.status === 'processing' || task.status === 'queued') && <ProgressSteps task={task} />}

          {task.status === 'failed' && task.error && (
            <Card padded style={{ borderColor: 'var(--danger)', background: 'color-mix(in oklch, var(--danger-soft) 40%, var(--surface))' }}>
              <div style={{ display: 'flex', gap: 12 }}>
                <Icon name="alert-triangle" size={18} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 2 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)' }}>任务执行失败</h3>
                  <pre className="mono" style={{
                    marginTop: 10, padding: 12,
                    background: 'var(--surface-3)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 11.5, lineHeight: 1.6,
                    maxHeight: 220, overflow: 'auto',
                    color: 'var(--text-muted)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                  }}>{task.error}</pre>
                </div>
              </div>
            </Card>
          )}

          {/* Tabs card */}
          <Card padded={false}>
            <TabBar
              tab={tab}
              onChange={setTab}
              counts={{ artifacts: files.length }}
              isAdmin={isAdmin}
            />
            <div style={{ padding: 18 }}>
              {tab === 'overview' && (
                <OverviewTab
                  task={task}
                  skill={skill}
                                  files={files}
                  taskId={taskId}
                  summary={filesData?.summary ?? null}
                  onDownload={handleDownload}
                  onRetryStarted={() => mutate()}
                />
              )}
              {tab === 'logs' && (
                isAdmin ? (
                  <RunLogViewer
                    taskId={taskId}
                    isLive={task.status === 'queued' || task.status === 'processing'}
                    logSteps={SOP_LOG_STEPS[task.skill]}
                  />
                ) : (
                  <div style={{
                    padding: '40px 20px', textAlign: 'center',
                    color: 'var(--text-muted)', fontSize: 13,
                  }}>
                    <div style={{ fontSize: 28, marginBottom: 12 }}>🔒</div>
                    运行日志仅管理员可查看
                  </div>
                )
              )}
              {tab === 'artifacts' && (
                <ArtifactsTab
                  files={files}
                  taskId={taskId}
                  status={task.status}
                  onDownload={handleDownload}
                  summary={filesData?.summary ?? null}
                  task={task}
                  skill={skill}
                                  onRetryStarted={() => mutate()}
                />
              )}
              {tab === 'params' && (
                <ParamsTab inputParams={task.inputParams} />
              )}
            </div>
          </Card>

          {/* Report viewer (separate so it's prominent) */}
          {reportTabs.length > 0 && (
            <Card padded>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h3 style={{ fontSize: 14, fontWeight: 600 }}>分析报告</h3>
                <Button
                  size="sm"
                  variant="secondary"
                  icon="download"
                  onClick={() => handleDownload(`/api/tasks/${taskId}/download`)}
                >
                  {mainZipDownload?.status === 'done' ? '已交给浏览器下载 ✓' : '下载全部 (ZIP)'}
                </Button>
              </div>
              <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: 12 }}>
                {reportTabs.map((t) => {
                  const active = activeReportTab === t.key
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setActiveReportTab(t.key)}
                      style={{
                        padding: '8px 14px', fontSize: 13, fontWeight: 500,
                        color: active ? 'var(--primary)' : 'var(--text-muted)',
                        borderBottom: `2px solid ${active ? 'var(--primary)' : 'transparent'}`,
                        marginBottom: -1,
                        background: 'transparent',
                      }}
                    >
                      {t.label}
                    </button>
                  )
                })}
              </div>
              <MarkdownReport md={reportData?.[activeReportTab] ?? ''} />
            </Card>
          )}

        </div>

        {/* RIGHT */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <Card padded>
            <h4 style={SECTION_LABEL}>任务信息</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rightInfo.map((row, i) => <Row key={i} k={row.k} v={row.v} />)}
            </div>
          </Card>

          {inputFilesEntries.length > 0 && (
            <Card padded>
              <h4 style={SECTION_LABEL}>输入文件</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {inputFilesEntries.map((entry, i) => {
                  const meta = fileMeta(entry.name)
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: 8,
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-sm)',
                    }}>
                      <div style={{
                        width: 32, height: 32, flexShrink: 0,
                        borderRadius: 'var(--radius-xs)',
                        background: `color-mix(in oklch, ${meta.color} 14%, transparent)`,
                        color: meta.color,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>
                        <Icon name={meta.icon} size={14} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.name}</div>
                        {entry.label && <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{entry.label}</div>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>
          )}

          <Card padded>
            <h4 style={SECTION_LABEL}>事件时间线</h4>
            <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{
                position: 'absolute', left: 6, top: 6, bottom: 6,
                width: 1, background: 'var(--border-strong)',
              }} />
              {events.map((ev, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, position: 'relative' }}>
                  <span style={{
                    width: 13, height: 13, marginTop: 4,
                    borderRadius: '50%',
                    background: 'var(--surface)',
                    border: `2px solid ${ev.color}`,
                    flexShrink: 0,
                    position: 'relative', zIndex: 1,
                  }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5 }}>{ev.label}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>{fullFmt(ev.time)}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{fmt(ev.time)}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Reanalyze modal */}
      <ReanalyzeModal
        open={reanalyzeOpen}
        onClose={() => setReanalyzeOpen(false)}
        task={task}
        chain={chainData?.chain}
        currentVersion={chainData?.currentVersion}
      />
    </div>
  )
}

const SECTION_LABEL: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  marginBottom: 12,
}

interface TabBarProps {
  tab: TabKey
  onChange: (next: TabKey) => void
  counts: { artifacts: number }
  isAdmin: boolean
}

function TabBar({ tab, onChange, counts, isAdmin }: TabBarProps) {
  // 运行日志 tab 仅管理员可见（v2.6.31）。非管理员看到的 tab list 直接不含 logs。
  const tabs: { id: TabKey; label: string; icon: IconName; count?: number }[] = [
    { id: 'overview', label: '概览', icon: 'info' },
    ...(isAdmin ? [{ id: 'logs' as TabKey, label: '运行日志', icon: 'terminal' as IconName }] : []),
    { id: 'artifacts', label: '产物', icon: 'package', count: counts.artifacts },
    { id: 'params', label: '参数', icon: 'sliders' },
  ]
  return (
    <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
      {tabs.map((t) => {
        const active = tab === t.id
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            style={{
              padding: '10px 14px', fontSize: 13, fontWeight: 500,
              color: active ? 'var(--primary)' : 'var(--text-muted)',
              borderBottom: `2px solid ${active ? 'var(--primary)' : 'transparent'}`,
              marginBottom: -1,
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: 'transparent',
            }}
          >
            <Icon name={t.icon} size={13} />
            {t.label}
            {t.count != null && t.count > 0 && (
              <Badge color={active ? 'primary' : 'neutral'} size="sm">{t.count}</Badge>
            )}
          </button>
        )
      })}
    </div>
  )
}

interface OverviewTabProps {
  task: Task
  skill?: SkillDefinition
  files: OutputFile[]
  taskId: string
  summary?: TaskSummaryData | null
  onDownload: (url: string) => void
  onRetryStarted?: () => void
}

/* v2.9.x — 概览展示下载产物：所有有产物的 completed 任务都展示（不再维护 whitelist，
 * 新增 skill 自动覆盖）。客户反馈想直接在概览看产物，不必切到「产物」tab。
 * 排除：纯前端 / 无下载产物的 skill。 */
const NO_ARTIFACT_SKILLS = new Set<string>([
  // 例：'my_frontend_only_skill',   // 纯前端计算，无下载产物
])

/* v2.6.2 — 一键复制参数卡。客户场景：从历史任务里拷 ASIN 列表跑新任务，不
   管同 skill 还是别的 skill。鼠标 hover 显示 copy 按钮；点击后 copied 提示。
   asins 这种长列表卡用 line-clamp 多行展示而不是 ellipsis 单行 — 更友好。 */
function ParamCard({ paramKey, value }: { paramKey: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const isList = paramKey === 'asins' || paramKey === 'keywords' || paramKey === 'asin_file' || /\n|,/.test(value)
  /* 列表参数标计数：asins → B0 正则去重；keywords → 行/逗号去重。客户要在概览一眼看到「多少个 ASIN」。 */
  const countLabel = (() => {
    if (paramKey === 'asins') {
      const n = new Set((value.match(/B0[A-Z0-9]{8}/gi) ?? []).map((s) => s.toUpperCase())).size
      return n > 0 ? `${n} 个 ASIN` : null
    }
    if (paramKey === 'keywords') {
      const n = new Set(value.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)).size
      return n > 0 ? `${n} 个 关键词` : null
    }
    return null
  })()
  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable */ }
  }
  return (
    <div
      onClick={handleCopy}
      title={`点击复制 ${paramKey}`}
      style={{
        position: 'relative',
        padding: '8px 10px',
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-sm)',
        fontSize: 12,
        cursor: 'pointer',
        transition: 'all 120ms',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--primary)' }}
      onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-muted)', marginBottom: 2, gap: 8 }}>
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {paramKey}
          {countLabel && <span style={{ marginLeft: 6, color: 'var(--primary)', fontWeight: 600 }}>· {countLabel}</span>}
        </span>
        <Icon name={copied ? 'check' : 'copy'} size={11} style={{ color: copied ? 'var(--success)' : 'var(--text-subtle)', flexShrink: 0 }} />
      </div>
      <div
        className="mono"
        style={{
          color: 'var(--text)', fontWeight: 500,
          wordBreak: isList ? 'break-all' : undefined,
          whiteSpace: isList ? 'normal' : 'nowrap',
          overflow: 'hidden',
          textOverflow: isList ? undefined : 'ellipsis',
          display: isList ? '-webkit-box' : undefined,
          WebkitLineClamp: isList ? 4 : undefined,
          WebkitBoxOrient: isList ? 'vertical' : undefined,
          lineHeight: 1.5,
        }}
      >
        {value}
      </div>
      {copied && (
        <div style={{
          position: 'absolute', top: -10, right: 8,
          fontSize: 10.5, fontWeight: 500,
          padding: '2px 6px', borderRadius: 'var(--radius-xs)',
          background: 'var(--success)', color: '#fff',
        }}>
          已复制
        </div>
      )}
    </div>
  )
}

function OverviewTab({
  task, skill,
  files, taskId, summary, onDownload, onRetryStarted,
}: OverviewTabProps) {
  const description = skill?.description ?? '暂无说明'
  const residual = task.progress?.residual_pct
  /* 评论分析-softime(v2) 概览卡片：worker 从脚本 _summary_v2.json 写进 progress.v2_summary。 */
  const v2Summary = (task.progress as { v2_summary?: Record<string, number | string> } | null)?.v2_summary

  // Parameter summary (exclude internal params starting with _)
  const paramSummary = useMemo(() => {
    if (!task.inputParams) return []
    return Object.entries(task.inputParams)
      .filter(([k]) => !k.startsWith('_'))
      .slice(0, 6)
      .map(([k, v]) => ({
        key: k,
        value: typeof v === 'string' ? v : JSON.stringify(v),
      }))
  }, [task.inputParams])

  /* 完成后把自检 summary 顶到概览最上方，与失败项汇总横幅同一套 UX。 */
  const showArtifactSummary = task.status === 'completed' && !NO_ARTIFACT_SKILLS.has(task.skill)
  return (
    <div>
      {v2Summary && (
        <div style={{ marginBottom: 18 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>结果摘要</h3>
          <div className="grid-auto-mobile-tight" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
            {([
              ['评论数', v2Summary.reviews], ['涉及 ASIN', v2Summary.asins],
              ['痛点', v2Summary.pains], ['高危痛点', v2Summary.high_pains],
              ['优点', v2Summary.advantages], ['互斥点', v2Summary.contradictions],
            ] as [string, unknown][]).filter(([, v]) => typeof v === 'number').map(([label, v]) => (
              <div key={label} style={{ padding: 12, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{label}</div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}>{v as number}</div>
              </div>
            ))}
          </div>
          {(v2Summary.top_pain || v2Summary.top_advantage) && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8, lineHeight: 1.6 }}>
              {v2Summary.top_pain ? <div>最突出痛点：<span style={{ color: 'var(--text)' }}>{v2Summary.top_pain}</span></div> : null}
              {v2Summary.top_advantage ? <div>最突出优点：<span style={{ color: 'var(--text)' }}>{v2Summary.top_advantage}</span></div> : null}
            </div>
          )}
        </div>
      )}
      {showArtifactSummary && (
        <div style={{ marginBottom: 16 }}>
          <ArtifactsSummary
            files={files}
            taskId={taskId}
            summary={summary ?? null}
            task={task}
            skill={skill}
            onDownload={onDownload}
            onRetryStarted={onRetryStarted}
          />
        </div>
      )}
      <RetryHistory progress={task.progress} />

      {/* v2.6.44.8 — 关键参数提到最上面（任务说明之前），客户能 1 秒定位关键输入 */}
      {paramSummary.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>关键参数</h3>
          <div className="grid-auto-mobile-tight" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8 }}>
            {paramSummary.map(({ key, value }) => (
              <ParamCard key={key} paramKey={key} value={value} />
            ))}
          </div>
        </div>
      )}

      <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>任务说明</h3>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6 }}>{description}</p>

      {residual && Object.keys(residual).length > 0 && (() => {
        const labels: Record<string, string> = { bad: '差评', mid: '中评', good: '好评' }
        const threshold = Number((task.inputParams as Record<string, unknown> | null)?.refine_threshold ?? 5)
        const overs = Object.entries(residual).filter(([, p]) => Number(p) > threshold)
        return (
          <div style={{ marginTop: 18 }}>
            <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
              残留率 <span style={{ fontWeight: 400, color: 'var(--text-subtle)', fontSize: 11 }}>（目标 ≤ {threshold}%）</span>
            </h3>
            {overs.length > 0 && (
              <div style={{
                display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 8,
                padding: '8px 12px', borderRadius: 'var(--radius-sm)',
                background: 'var(--warning-soft)', border: '1px solid var(--warning)',
                fontSize: 12, color: 'var(--text)', lineHeight: 1.6,
              }}>
                <span style={{ flexShrink: 0 }}>⚠️</span>
                <span>
                  {overs.map(([b]) => labels[b] || b).join('、')} 残差未达标（目标 ≤{threshold}%）——
                  已尽力优化（ML + DeepSeek 循环封顶）仍偏高，多为泛泛内容难归入具体主题；
                  <b>非分析失败</b>，报告可用，但该段「其他」占比偏多，解读时留意。
                </span>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8 }}>
              {Object.entries(residual).map(([band, pct]) => {
                const over = Number(pct) > threshold
                return (
                  <div key={band} style={{
                    padding: 12,
                    background: over ? 'var(--danger-soft)' : 'var(--surface-2)',
                    border: `1px solid ${over ? 'var(--danger)' : 'var(--border)'}`,
                    borderRadius: 'var(--radius-sm)',
                  }}>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{labels[band] || band}</div>
                    <div className="mono" style={{ fontSize: 18, fontWeight: 600, marginTop: 4, color: over ? 'var(--danger)' : 'var(--text)' }}>
                      {Number(pct).toFixed(1)}%{over && <span style={{ fontSize: 10.5, marginLeft: 5, fontWeight: 600 }}>⚠️未达标</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}
    </div>
  )
}

/* 报告 markdown 渲染 + 每个表格「一键复制 markdown」（用户定稿 2026-07-14）。
   把 markdown 切成「表格块 / 文本块」，表格块用 React 控件包一个复制按钮（复制源
   markdown，保留占比 / 全文），文本块照常 marked→HTML。表格在外层 .prose 内故沿用表样式。 */
function splitMarkdownBlocks(md: string): { type: 'table' | 'text'; md: string }[] {
  const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l)
  const blocks: { type: 'table' | 'text'; md: string }[] = []
  let buf: string[] = []
  let inTable = false
  const flush = (type: 'table' | 'text') => { if (buf.length) { blocks.push({ type, md: buf.join('\n') }); buf = [] } }
  for (const l of md.split('\n')) {
    const row = isRow(l)
    if (row && !inTable) { flush('text'); inTable = true; buf.push(l) }
    else if (!row && inTable) { flush('table'); inTable = false; buf.push(l) }
    else buf.push(l)
  }
  flush(inTable ? 'table' : 'text')
  // 「表格块」需 ≥2 行（表头 + 分隔行），否则当普通文本
  return blocks.map((b) =>
    b.type === 'table' && b.md.split('\n').filter(isRow).length >= 2 ? b : { type: 'text', md: b.md })
}

/* 「细分主题（占比%）」列在不同报告表格里的列位置不固定（v3.8 合并表 6 列时是第5列，
   其它表格结构里可能没有这一列），nth-child 位置选择器不可靠，改按表头文字精确匹配该列，
   返回 1-based nth-child 索引；未命中该表头则返回 null（不注入任何覆盖样式）。 */
/* 细分主题列宽（px）——用户可调的单一来源（2026-07-15）。table-layout:fixed 后此值权威生效
   （旧 auto 布局把 145 当摆设才显得宽）；一行一个细分主题，短名不换行。 */
const SUBTHEME_COL_W = 135

function findColumnIndex(md: string, headerText: string): number | null {
  const headerLine = md.split('\n').find((l) => l.trim().startsWith('|'))
  if (!headerLine) return null
  const cells = headerLine.split('|').map((s) => s.trim()).filter(Boolean)
  const idx = cells.findIndex((c) => c.includes(headerText))
  return idx >= 0 ? idx + 1 : null
}

function CopyableTable({ md }: { md: string }) {
  const [copied, setCopied] = useState(false)
  const html = useMemo(() => marked.parse(md) as string, [md])
  const rawId = useId()
  const scopeId = `tbl-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`
  const subthemeCol = useMemo(() => findColumnIndex(md, '细分主题'), [md])
  const repCol = useMemo(() => findColumnIndex(md, '代表评论'), [md])
  // 前四列定位（findColumnIndex 用 includes+findIndex → 取首个匹配：'主题'命中 col2 而非
  // '细分主题'col5，'占比'命中 col4 '占比%' 而非细分主题表头里的占比）。
  const themeCol = useMemo(() => findColumnIndex(md, '主题'), [md])
  const mentionCol = useMemo(() => findColumnIndex(md, '提及数'), [md])
  // 占比%（合并表）或 触达率%（策展/fallback 表）——两种 TOP 表都定位到那一窄数字列。
  const pctCol = useMemo(() => findColumnIndex(md, '占比') ?? findColumnIndex(md, '触达率'), [md])
  // 主题列「自动识别挑宽」（用户定稿 2026-07-15：固定 92px 对 6 字主题贴边）：扫该列各行内容，
  // 按视觉宽度（CJK≈1、ASCII≈0.55）取最长者 × 13.5px + 左右 padding(24) + 呼吸位(8)，clamp[78,132]。
  // 代表评论列不定宽，会自动补偿剩余宽度，故加宽主题不会溢出。
  const themeColW = useMemo(() => {
    if (!themeCol) return 92
    let maxVis = 0
    for (const l of md.split('\n')) {
      if (!l.trim().startsWith('|') || /^\s*\|[\s:|-]+\|?\s*$/.test(l)) continue
      const cells = l.split('|').map((s) => s.trim()).filter(Boolean)
      const v = cells[themeCol - 1] || ''
      if (v === '主题') continue // 跳过表头
      let vis = 0
      for (const ch of v) vis += /[　-〿一-鿿＀-￯]/.test(ch) ? 1 : 0.55
      if (vis > maxVis) maxVis = vis
    }
    return Math.min(132, Math.max(78, Math.round(maxVis * 13.5 + 32)))
  }, [md, themeCol])
  const [modal, setModal] = useState<{ theme: string; quotes: string[] } | null>(null)
  const [modalCopied, setModalCopied] = useState(false)

  /* 左击代表评论格 → 弹窗看完整 top5（表格里只显示首条单行省略号，不就地展开撑高行）。
     事件委托（避免 dangerouslySetInnerHTML 里逐格挂 React handler）；选中文本时不弹。 */
  const onCellClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!window.getSelection()?.isCollapsed) return
    const rev = (e.target as HTMLElement).closest('.rev')
    if (!rev) return
    const quotes = [...rev.querySelectorAll('.ri')].map((el) => (el.textContent || '').trim()).filter(Boolean)
    const row = rev.closest('tr')
    const cells = row ? [...row.querySelectorAll('td')] : []
    const theme = cells[1]?.textContent?.trim() || '代表评论'
    if (quotes.length) { setModalCopied(false); setModal({ theme, quotes }) }
  }

  /* 弹窗里「复制全部代表评论」：编号 + 每条一行。 */
  const copyAllQuotes = () => {
    if (!modal) return
    const text = modal.quotes.map((q, i) => `${i + 1}. ${q}`).join('\n')
    void navigator.clipboard.writeText(text).then(() => { setModalCopied(true); window.setTimeout(() => setModalCopied(false), 1500) })
  }

  /* 复制表格：把 <span class="ri"> 之间还原成 ' / '、剥掉 .rev/.ri wrapper，
     <br>（细分主题换行）换成 ' · '，输出干净 markdown（top5 全在、无 HTML 标签）。 */
  const copyMd = () => {
    const clean = md
      .replace(/<div class="rev"[^>]*><span class="ri">/g, '')
      .replace(/<\/span><span class="ri">/g, ' / ')
      .replace(/<\/span><\/div>/g, '')
      .replace(/<br\s*\/?>/g, ' · ')
    void navigator.clipboard.writeText(clean).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) })
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '6px 0 2px' }}>
        <button type="button" onClick={copyMd}
          style={{
            fontSize: 11.5, padding: '2px 9px', borderRadius: 'var(--radius-xs)',
            border: '1px solid var(--border-strong)', background: 'var(--surface)',
            color: copied ? 'var(--success)' : 'var(--text-muted)', cursor: 'pointer',
          }}>
          {copied ? '✓ 已复制' : '📋 复制表格'}
        </button>
      </div>
      {/* ★三方评审校准（2026-07-15）：全表 table-layout:fixed（globals.css）后，逐列定宽在此
          scoped 注入且**权威生效**（不再是 auto 布局下的建议值）。按表头文字定位列（位置在不同表里
          不固定）。代表评论列**不定宽** → fixed 布局下自动吃掉剩余宽度；.rev 单行省略号 + 弹窗看 top5。 */}
      {/* 合并占比表（6列，有 细分主题）与 策展/触达率 fallback 表（5列，无 细分主题）都套此逐列定宽：
          守卫改为「有 代表评论 + 主题」= TOP 表通用；细分主题列宽仅在该列存在时注入。 */}
      {repCol && themeCol && (
        <style>{[
          // # 序号列：极窄居中
          `#${scopeId} th:nth-child(1), #${scopeId} td:nth-child(1) { width: 40px; text-align: center; padding-left: 6px; padding-right: 6px; }`,
          // 主题列：按内容自动挑宽（themeColW）+ 左对齐；word-break:keep-all 防「逐字竖排」，词间可折 2 行
          themeCol && `#${scopeId} th:nth-child(${themeCol}), #${scopeId} td:nth-child(${themeCol}) { width: ${themeColW}px; white-space: normal; word-break: keep-all; text-align: left; }`,
          // 提及数 / 占比%或触达率%：窄数字列，nowrap 居中
          mentionCol && `#${scopeId} th:nth-child(${mentionCol}), #${scopeId} td:nth-child(${mentionCol}) { width: 62px; white-space: nowrap; text-align: center; }`,
          pctCol && `#${scopeId} th:nth-child(${pctCol}), #${scopeId} td:nth-child(${pctCol}) { width: 62px; white-space: nowrap; text-align: center; }`,
          // 细分主题：定宽一行一个（仅合并表有此列；SUBTHEME_COL_W 单一来源，嫌宽/窄改那一处）
          subthemeCol && `#${scopeId} th:nth-child(${subthemeCol}), #${scopeId} td:nth-child(${subthemeCol}) { white-space: normal; word-break: break-word; width: ${SUBTHEME_COL_W}px; font-size: 11.5px; padding-left: 8px; padding-right: 8px; }`,
        ].filter(Boolean).join('\n')}</style>
      )}
      {/* fixed+width:100% 后表格贴合容器不溢出；overflowX 仅对非主题宽表兜底。 */}
      <div id={scopeId} style={{ overflowX: 'auto' }} onClick={onCellClick} dangerouslySetInnerHTML={{ __html: html }} />
      <Modal open={!!modal} onClose={() => setModal(null)}
        title={`代表评论 · ${modal?.theme ?? ''}`}
        subtitle={`共 ${modal?.quotes.length ?? 0} 条代表性评论（top5）`} width={640}
        footer={
          <button type="button" onClick={copyAllQuotes}
            style={{
              fontSize: 12.5, padding: '6px 14px', borderRadius: 'var(--radius-sm)',
              border: `1px solid ${modalCopied ? 'var(--success)' : 'var(--primary)'}`,
              background: modalCopied ? 'var(--success-soft)' : 'var(--primary-soft)',
              color: modalCopied ? 'var(--success)' : 'var(--primary)', fontWeight: 600, cursor: 'pointer',
            }}>
            {modalCopied ? '✓ 已复制全部' : '📋 复制全部代表评论'}
          </button>
        }>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '62vh', overflowY: 'auto' }}>
          {modal?.quotes.map((q, i) => (
            <div key={i} style={{
              fontSize: 13, lineHeight: 1.75, color: 'var(--text)',
              paddingBottom: i < (modal.quotes.length - 1) ? 12 : 0,
              borderBottom: i < (modal.quotes.length - 1) ? '1px solid var(--border-subtle)' : 'none',
            }}>
              <span style={{ color: 'var(--primary)', fontWeight: 700, marginRight: 8 }}>{i + 1}.</span>{q}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}

function MarkdownReport({ md }: { md: string }) {
  const blocks = useMemo(() => splitMarkdownBlocks(md), [md])
  return (
    <div className="prose" style={{ maxWidth: 'none' }}>
      {blocks.map((b, i) => b.type === 'table'
        ? <CopyableTable key={i} md={b.md} />
        : <div key={i} dangerouslySetInnerHTML={{ __html: marked.parse(b.md) as string }} />)}
    </div>
  )
}

interface ArtifactsTabProps {
  files: OutputFile[]
  taskId: string
  status: Task['status']
  onDownload: (url: string) => void
  summary?: TaskSummaryData | null
  task: Task
  skill?: SkillDefinition
  onRetryStarted?: () => void
}

/* 产物卡片(ArtifactsTab / ArtifactsSummary 共用)。2026-08-07 下载改浏览器
   直链托管:进度/暂停/续传都在浏览器下载栏,卡片只保留「已交给浏览器」脉冲。 */
function ArtifactCard({ taskId, file, onDownload }: {
  taskId: string
  file: OutputFile
  onDownload: (url: string) => void
}) {
  const url = `/api/tasks/${taskId}/download/${file.filename}`
  const dl = useDownloadState(url)
  const meta = fileMeta(file.filename)
  const done = dl?.status === 'done'
  return (
    <div
      onClick={() => onDownload(url)}
      style={{
        position: 'relative', overflow: 'hidden',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: 12,
        display: 'flex', alignItems: 'center', gap: 10,
        cursor: 'pointer',
        transition: 'all 120ms',
        background: 'var(--surface)',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = 'var(--primary)'
        e.currentTarget.style.boxShadow = 'var(--shadow-sm)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = 'var(--border)'
        e.currentTarget.style.boxShadow = 'none'
      }}
    >
      <div style={{
        width: 32, height: 32, flexShrink: 0,
        borderRadius: 'var(--radius-xs)',
        background: `color-mix(in oklch, ${meta.color} 14%, transparent)`,
        color: meta.color,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <Icon name={meta.icon} size={15} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {fileLabel(file.filename)}
        </div>
        <div className="mono" style={{
          fontSize: 10.5,
          color: done ? 'var(--success)' : 'var(--text-subtle)',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>
          {done ? '已交给浏览器下载 ✓' : `${file.filename} · ${formatBytes(file.size)}`}
        </div>
      </div>
      {done
        ? <span style={{ color: 'var(--success)', flexShrink: 0 }}><Icon name="check" size={16} /></span>
        : (
          <IconButton
            icon="download"
            size={26}
            onClick={(e) => {
              e.stopPropagation()
              onDownload(url)
            }}
          />
        )}
    </div>
  )
}

function ArtifactsTab({ files, taskId, status, onDownload, summary, task, skill, onRetryStarted }: ArtifactsTabProps) {
  const showSummaryBanner = !!summary
  const artifactFiles = files

  if (artifactFiles.length === 0 && !showSummaryBanner) {
    return (
      <EmptyState
        icon="package"
        title={status === 'completed' ? '暂无产物文件' : '任务尚未生成产物'}
        subtitle={status === 'completed' ? '该任务没有可下载的输出文件' : '任务完成后产物文件将显示在此处'}
      />
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {showSummaryBanner && <SummaryBanner summary={summary} task={task} skill={skill} onRetryStarted={onRetryStarted} />}
      {artifactFiles.length > 0 && (
      <div className="grid-auto-mobile-tight" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
        {artifactFiles.map((file) => (
          <ArtifactCard key={file.filename} taskId={taskId} file={file} onDownload={onDownload} />
        ))}
      </div>
      )}
    </div>
  )
}

/* ── Shared sub-components for the Artifacts panel ──────────────────── */

interface SummaryBannerProps {
  summary: NonNullable<ArtifactsTabProps['summary']>
  task: Task
  skill?: SkillDefinition
  onRetryStarted?: () => void
}

/**
 * Header banner shown above the file grid for batch downloaders. Renders the
 * succeeded/failed counts, the failed-ASIN table, and the retry-failed action.
 *
 * Lives outside ArtifactsTab so OverviewTab can reuse it (the customer ask:
 * surface artifacts + retry on the overview, not buried inside the artifacts
 * tab). Both call sites pass identical props.
 */
function SummaryBanner({ summary, task, skill, onRetryStarted }: SummaryBannerProps) {
  const [retrying, setRetrying] = useState(false)
  const itemLabel = summary.itemLabel ?? 'ASIN'
  const marketExport = summary.marketProductExport
  const keywordExport = summary.keywordResearchExport

  /* 2026-08-07 — 直链交给浏览器下载管理(配合服务端 Range 断点续传)。 */
  function handleSummaryDownload(filename: string) {
    const a = document.createElement('a')
    a.href = `/api/tasks/${task.id}/download/${encodeURIComponent(filename)}`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  async function handleRetryFailed() {
    if (!summary.failedAsins.length || !skill) return
    if (task.status !== 'completed' && task.status !== 'failed') {
      alert('任务正在运行中，请稍后重试')
      return
    }
    setRetrying(true)
    try {
      /* Customer ask (2026-05-09): rerun failed ASINs IN PLACE — same task_id,
       * artifacts merged into the existing per-task subdir, title gets a
       * '(重跑失败 N 个)' suffix. The retry-failed endpoint handles that
       * server-side; UI just pokes it and refetches. */
      const res = await fetch(`/api/tasks/${task.id}/retry-failed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
      })
      if (!res.ok) {
        const err = await res.json().catch(() => null) as { error?: string } | null
        throw new Error(err?.error ?? `重跑失败 (${res.status})`)
      }
      onRetryStarted?.()
    } catch (e) {
      alert(e instanceof Error ? e.message : '重跑失败')
    } finally {
      setRetrying(false)
    }
  }

  return (
    <div style={{
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius)',
      padding: 14,
      background: summary.hasFailures ? 'var(--warning-soft)' : 'var(--success-soft)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>
          {summary.hasFailures ? '部分完成' : '全部完成'}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
          <span style={{ color: 'var(--success)', fontWeight: 600 }}>{summary.succeeded}</span>
          {' / '}
          <span>{summary.total}</span>
          {' 成功 · '}
          <span style={{ color: summary.failed > 0 ? 'var(--danger)' : 'var(--text-subtle)', fontWeight: summary.failed > 0 ? 600 : 400 }}>
            {summary.failed}
          </span>
          {' 失败'}
        </div>
      </div>
      {summary.hasFailures && (
        <>
          <div style={{ marginTop: 6, marginBottom: 8, fontSize: 11.5, color: 'var(--text-muted)' }}>
            失败 {itemLabel} 列表（含错误原因）：
          </div>
          <div style={{
            maxHeight: 220, overflow: 'auto',
            border: '1px solid var(--border)', borderRadius: 'var(--radius-xs)',
            background: 'var(--surface)',
            padding: 4,
            marginBottom: 10,
          }}>
            <table style={{ width: '100%', fontSize: 11.5, borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid var(--border)', width: 130 }}>{itemLabel}</th>
                  <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid var(--border)' }}>错误</th>
                </tr>
              </thead>
              <tbody>
                {summary.failedAsins.map((f) => (
                  <tr key={f.asin}>
                    <td className="mono" style={{ padding: '3px 8px', borderBottom: '1px solid var(--border)' }}>{f.asin}</td>
                    <td style={{ padding: '3px 8px', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>{f.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={handleRetryFailed}
              disabled={retrying}
              style={{
                background: 'var(--primary)',
                color: 'white',
                border: 'none',
                padding: '6px 14px',
                fontSize: 12,
                borderRadius: 'var(--radius-sm)',
                cursor: retrying ? 'wait' : 'pointer',
                fontWeight: 500,
              }}
            >
              {retrying ? '提交中…' : `重新爬这 ${summary.failedAsins.length} 个失败 ${itemLabel}`}
            </button>
            <button
              type="button"
              onClick={() => {
                const text = summary.failedAsins.map((f) => f.asin).join('\n')
                navigator.clipboard?.writeText(text)
              }}
              style={{
                background: 'transparent',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                padding: '6px 14px',
                fontSize: 12,
                borderRadius: 'var(--radius-sm)',
                cursor: 'pointer',
              }}
            >
              复制失败 {itemLabel}
            </button>
          </div>
        </>
      )}
      {marketExport && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: 8,
          marginTop: 12,
          paddingTop: 12,
          borderTop: '1px solid var(--border)',
        }}>
          <MetricChip label="下载文件" value={marketExport.downloadedFiles ?? summary.succeeded} />
          <MetricChip label="原始 ASIN 行" value={marketExport.rawAsinRows ?? 0} />
          <MetricChip label="最终 ASIN" value={marketExport.uniqueAsins ?? 0} accent="var(--success)" />
          <MetricChip label="去重 ASIN" value={marketExport.dedupedAsins ?? 0} accent="var(--warning)" />
          {marketExport.mergedFile && <MetricChip label="合并表" value={marketExport.mergedFile} />}
          {marketExport.zipFile && <MetricChip label="完整包" value={marketExport.zipFile} />}
        </div>
      )}
      {keywordExport && (
        <div style={{
          marginTop: 12,
          paddingTop: 12,
          borderTop: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
            gap: 8,
          }}>
            <MetricChip label="目标词数" value={keywordExport.keyword_count_target ?? 0} />
            <MetricChip label="实际去重词" value={keywordExport.total_unique_keywords ?? 0} accent="var(--success)" />
            <MetricChip label="页数" value={`${keywordExport.pages_actual ?? 0}/${(keywordExport.pages_per_subtask ?? 0) * Math.max(1, summary.total)}`} />
            <MetricChip label="ABA 排名" value={formatRange(keywordExport.aba_rank_min, keywordExport.aba_rank_max)} />
            <MetricChip label="重试次数" value={keywordExport.total_retry_count ?? 0} accent={(keywordExport.total_retry_count ?? 0) > 0 ? 'var(--warning)' : undefined} />
            {keywordExport.mergedFile && <MetricChip label="合并表" value={keywordExport.mergedFile} />}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {keywordExport.mergedFile && (
              <Button
                size="sm"
                variant="primary"
                icon="file-spreadsheet"
                onClick={() => handleSummaryDownload(keywordExport.mergedFile!)}
              >
                下载合并 xlsx
              </Button>
            )}
            {keywordExport.zipFile && (
              <Button
                size="sm"
                variant="secondary"
                icon="archive"
                onClick={() => handleSummaryDownload(keywordExport.zipFile!)}
              >
                下载完整 zip
              </Button>
            )}
          </div>
          {!!keywordExport.succeeded?.length && (
            <div style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              overflow: 'hidden',
              background: 'var(--surface)',
            }}>
              <table style={{ width: '100%', fontSize: 11.5, borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={summaryTh}>月份/类目</th>
                    <th style={summaryTh}>词数</th>
                    <th style={summaryTh}>页数</th>
                    <th style={summaryTh}>ABA</th>
                    <th style={summaryTh}>重试</th>
                  </tr>
                </thead>
                <tbody>
                  {keywordExport.succeeded.slice(0, 12).map((row) => (
                    <tr key={row.keyword}>
                      <td className="mono" style={summaryTd}>{row.keyword}</td>
                      <td className="mono" style={summaryTd}>{formatNumber(row.uniqueKeywords ?? row.rows ?? 0)}</td>
                      <td className="mono" style={summaryTd}>{row.pages_actual ?? 0}/{row.pages_requested ?? keywordExport.pages_per_subtask ?? 0}</td>
                      <td className="mono" style={summaryTd}>{formatRange(row.abaRankMin, row.abaRankMax)}</td>
                      <td className="mono" style={summaryTd}>{row.retryCount ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {keywordExport.succeeded.length > 12 && (
                <div style={{ padding: '6px 8px', fontSize: 11, color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}>
                  仅展示前 12 个子任务，完整明细见 zip 内 manifest。
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const summaryTh: CSSProperties = {
  textAlign: 'left',
  padding: '6px 8px',
  borderBottom: '1px solid var(--border)',
  color: 'var(--text-muted)',
  fontWeight: 600,
}

const summaryTd: CSSProperties = {
  padding: '5px 8px',
  borderBottom: '1px solid var(--border)',
  color: 'var(--text)',
}

function formatNumber(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '0'
}

function formatRange(min?: number | null, max?: number | null): string {
  if (typeof min !== 'number' || typeof max !== 'number') return '-'
  return `${formatNumber(min)}-${formatNumber(max)}`
}

function MetricChip({ label, value, accent }: { label: string; value: number | string; accent?: string }) {
  const display = typeof value === 'number' ? value.toLocaleString('en-US') : value
  return (
    <div style={{
      padding: '8px 10px',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius-sm)',
      background: 'var(--surface)',
      minWidth: 0,
    }}>
      <div style={{ fontSize: 10.5, color: 'var(--text-subtle)', marginBottom: 2 }}>{label}</div>
      <div className={typeof value === 'number' ? 'mono' : undefined} style={{
        fontSize: 13,
        fontWeight: 700,
        color: accent ?? 'var(--text)',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}>
        {display}
      </div>
    </div>
  )
}

interface ArtifactsSummaryProps {
  files: OutputFile[]
  taskId: string
  summary: NonNullable<ArtifactsTabProps['summary']> | null
  task: Task
  skill?: SkillDefinition
  onDownload: (url: string) => void
  onRetryStarted?: () => void
}

/**
 * Compact at-a-glance artifacts panel placed at the top of OverviewTab for
 * 批量下载类 skill。版式镜像
 * ArtifactsTab so concierge sees download links + failure summary without
 * having to switch tabs.
 *
 * The full ArtifactsTab is kept as-is — duplicate is intentional: customers
 * said two views of the same data are fine and removing the tab would break
 * deep links that customers have bookmarked.
 */
/* 结构化概览（2026-08-01 用户定稿=方案C 漏斗+四态分布条）：worker 在 _summary.json 写
   `_overview` { banner, funnel[], nodes[], segments[] } → 渲染 SOP 步骤面板风格的
   绿条 banner + 漏斗节点 + 分布条；存在时替代通用 KPI 卡。tone=语义色令牌。 */
interface OverviewNode { label: string; value: number; hot?: boolean; tone?: string }
interface OverviewSpec {
  banner?: string
  funnel?: OverviewNode[]
  nodes?: OverviewNode[]
  segments?: OverviewNode[]
}

const OVERVIEW_TONES: Record<string, { bg: string; fg: string }> = {
  amber: { bg: '#FFF2CC', fg: '#BF8F00' },
  green: { bg: '#E2EFDA', fg: '#375623' },
  grey: { bg: '#EDEDED', fg: '#808080' },
  sand: { bg: '#F5F0E6', fg: '#9A8A60' },
  blue: { bg: '#DDEBF7', fg: '#2E75B6' },
  info: { bg: 'var(--info-soft)', fg: 'var(--info)' },
}

function readOverviewSpec(summary: TaskSummaryData | null): OverviewSpec | null {
  const raw = summary && (summary as unknown as Record<string, unknown>)._overview
  if (!raw || typeof raw !== 'object') return null
  return raw as OverviewSpec
}

function SummaryOverviewPanel({ spec, task, skill }: { spec: OverviewSpec; task: Task; skill: SkillDefinition | undefined }) {
  const funnel = (spec.funnel ?? []).filter((n) => n && typeof n.value === 'number')
  const nodes = (spec.nodes ?? []).filter((n) => n && typeof n.value === 'number')
  const segments = (spec.segments ?? []).filter((n) => n && typeof n.value === 'number' && n.value > 0)
  const segTotal = segments.reduce((s, n) => s + n.value, 0)
  const nodeBox = (n: OverviewNode, hot: boolean) => (
    <div key={n.label} style={{
      padding: '8px 14px', borderRadius: 'var(--radius-sm)', textAlign: 'center',
      background: hot ? 'var(--primary-soft)' : 'var(--surface-2)',
      border: `1px solid ${hot ? 'var(--primary)' : 'var(--border)'}`,
    }}>
      <div className="mono" style={{
        fontSize: 17, fontWeight: 700,
        color: hot ? 'var(--primary)' : (n.tone && OVERVIEW_TONES[n.tone] ? OVERVIEW_TONES[n.tone].fg : 'var(--text)'),
      }}>{n.value.toLocaleString('zh-CN')}</div>
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>{n.label}</div>
    </div>
  )
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px',
        background: 'linear-gradient(135deg, color-mix(in oklch, var(--success) 10%, var(--surface)), color-mix(in oklch, var(--success) 4%, var(--surface)))',
        borderBottom: '1px solid var(--border)',
      }}>
        <div style={{
          width: 32, height: 32, borderRadius: '50%', background: 'var(--success)', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          <Icon name="check" size={16} />
        </div>
        <div style={{ minWidth: 0 }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>{skill?.displayName ?? getSopBySkill(task.skill)?.displayName ?? task.skill}</span>
          <span style={{
            display: 'inline-block', marginLeft: 8, padding: '2px 10px', borderRadius: 99,
            background: 'var(--success-soft)', color: 'var(--success)', fontSize: 11.5, fontWeight: 600,
          }}>已完成</span>
          {spec.banner && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{spec.banner}</div>}
        </div>
        {task.finishedAt && (
          <span className="mono" style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-subtle)', flexShrink: 0 }}>
            {fullFmt(task.finishedAt)}
          </span>
        )}
      </div>
      <div style={{ padding: '14px 16px' }}>
        {(funnel.length > 0 || nodes.length > 0) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {funnel.map((n, i) => (
              <Fragment key={n.label}>
                {i > 0 && <span style={{ color: 'var(--text-subtle)', fontSize: 15 }}>→</span>}
                {nodeBox(n, !!n.hot)}
              </Fragment>
            ))}
            {funnel.length > 0 && nodes.length > 0 && <span style={{ width: 14 }} />}
            {nodes.map((n) => nodeBox(n, false))}
          </div>
        )}
        {segTotal > 0 && (
          <>
            <div style={{
              display: 'flex', height: 22, borderRadius: 99, overflow: 'hidden',
              border: '1px solid var(--border)', margin: '12px 0 6px',
            }}>
              {segments.map((n) => {
                const tone = OVERVIEW_TONES[n.tone ?? 'grey'] ?? OVERVIEW_TONES.grey
                const wide = n.value / segTotal > 0.12
                return (
                  <div key={n.label} style={{
                    flex: n.value, background: tone.bg, color: tone.fg,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', minWidth: 0,
                  }}>{wide ? `${n.label} ${n.value.toLocaleString('zh-CN')}` : ''}</div>
                )
              })}
            </div>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-muted)' }}>
              {segments.map((n) => {
                const tone = OVERVIEW_TONES[n.tone ?? 'grey'] ?? OVERVIEW_TONES.grey
                return (
                  <span key={n.label}>
                    <i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, marginRight: 4, background: tone.bg, border: `1px solid ${tone.fg}` }} />
                    {n.label} <span className="mono" style={{ fontWeight: 600 }}>{n.value.toLocaleString('zh-CN')}</span>
                  </span>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* 概览 KPI 卡（2026-08-01 用户定稿）：worker 在 _summary.json 里写「中文键: 标量」即自动成卡
   （如 同行市场挖掘 的 产品总数/品牌数/增量剔除 ASIN）。中文键 = 人读标签的新约定；
   老结构化 schema（total/failedAsins 英文键）仍走 SummaryBanner，互不干扰。 */
function pickHumanKpis(summary: TaskSummaryData | null): Array<[string, string]> {
  if (!summary) return []
  const out: Array<[string, string]> = []
  for (const [k, v] of Object.entries(summary as unknown as Record<string, unknown>)) {
    if (k.startsWith('_') || !/[^\x00-\x7F]/.test(k)) continue   // 只收含非 ASCII（中文）的人读键
    if (typeof v === 'number') out.push([k, v.toLocaleString('zh-CN')])
    else if (typeof v === 'string' && v && v.length <= 24) out.push([k, v])
  }
  return out.slice(0, 12)
}

function ArtifactsSummary({ files, taskId, summary, task, skill, onDownload, onRetryStarted }: ArtifactsSummaryProps) {
  if (files.length === 0 && !summary) return null
  const overviewSpec = readOverviewSpec(summary)
  const humanKpis = overviewSpec ? [] : pickHumanKpis(summary)
  /* 老结构化 summary 才有 banner 语义（成功/失败计数 + 失败重跑）；自由 KPI summary 塞进去
     会渲染出 undefined/undefined（实测），按标记字段判别。 */
  const isLegacySummary = !!summary
    && typeof (summary as unknown as Record<string, unknown>).total === 'number'
    && Array.isArray((summary as unknown as Record<string, unknown>).failedAsins)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {overviewSpec && <SummaryOverviewPanel spec={overviewSpec} task={task} skill={skill} />}
      {humanKpis.length > 0 && (
        <div>
          <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>任务统计</h3>
          {/* KPI 卡体例 = 季节性补货概览 KpiRow 同款（skillhub 概览统计定稿样式）：
              surface-2 卡 · label 10.5 muted 带字距 · mono 18/700 数值 */}
          <div className="grid-auto-mobile-tight" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
            {humanKpis.map(([k, v]) => (
              <div key={k} style={{
                padding: '10px 12px', background: 'var(--surface-2)',
                border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
              }}>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', letterSpacing: '0.03em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k}</div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 700, marginTop: 3, color: 'var(--text)', whiteSpace: 'nowrap' }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {summary && isLegacySummary && <SummaryBanner summary={summary} task={task} skill={skill} onRetryStarted={onRetryStarted} />}
      {files.length > 0 && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ fontSize: 13, fontWeight: 600 }}>产物文件</h3>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              共 {files.length} 个文件 · 点击卡片下载
            </span>
          </div>
          <div className="grid-auto-mobile-tight" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
            {files.map((file) => (
              <ArtifactCard key={file.filename} taskId={taskId} file={file} onDownload={onDownload} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

interface ParamsTabProps {
  inputParams: Record<string, unknown> | null
}

function ParamsTab({ inputParams }: ParamsTabProps) {
  const cleaned = useMemo(() => {
    if (!inputParams) return {}
    return Object.fromEntries(Object.entries(inputParams).filter(([k]) => !k.startsWith('_')))
  }, [inputParams])

  const [copied, setCopied] = useState(false)
  const json = useMemo(() => JSON.stringify(cleaned, null, 2), [cleaned])

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable */ }
  }, [json])

  if (Object.keys(cleaned).length === 0) {
    return <EmptyState icon="sliders" title="暂无参数" subtitle="该任务未提交任何参数" />
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <h3 style={{ fontSize: 13, fontWeight: 600 }}>提交参数</h3>
        <Button size="sm" variant="ghost" icon={copied ? 'check' : 'copy'} onClick={handleCopy}>
          {copied ? '已复制' : '复制 JSON'}
        </Button>
      </div>
      <pre className="mono" style={{
        background: 'var(--surface-3)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-sm)',
        padding: 14,
        fontSize: 12, lineHeight: 1.7,
        overflow: 'auto',
        color: 'var(--text)',
      }}>{json}</pre>
    </div>
  )
}


/**
 * Top-of-artifacts banner that mirrors the failed-ASIN summary banner UX —
 * 用户进入产物 tab 时展示。
 *
 * Three states:
 *   1. No data yet  → CTA pill explaining how to trigger the check
 *   2. Loading      → 'verifying…' indicator
 *   3. Error        → red banner with server-side message
 *   4. Has data     → green summary with EXIF + 二进制 pass counts
 */
/* AI 合规标记读回核验（2026-07-31 用户定稿问题2）：任务概览必须能看到「哪些图被打了
   合规标记、是否属实」。真值源 = _verify.json 逐图 EXIF 读回（XPKeywords/Subject/Keywords
   与任务参数里的合规关键词逐字比对），不是复述提交参数——读回命中数 ≠ 勾选数会亮橙警。 */


/**
 * Render the in-place retry history (progress.retryLog) as a vertical list.
 *
 * Each entry shows when the rerun was triggered, which ASINs were targeted,
 * and once the worker finishes — how many of them recovered. Surfaced in
 * OverviewTab so the customer always sees the trail of '曾重跑失败 N 个,
 * 全部成功 / 仍 1 个失败' even after the rerun finishes (status reverts to
 * `completed` and the SummaryBanner switches back to '全部完成').
 */
function RetryHistory({ progress }: { progress: Task['progress'] }) {
  const log = progress?.retryLog
  if (!log || log.length === 0) return null
  return (
    <div style={{ marginTop: 18 }}>
      <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>重跑失败 ASIN 历史</h3>
      <div style={{
        display: 'flex', flexDirection: 'column', gap: 8,
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-sm)',
        padding: 8,
        background: 'var(--surface-2)',
      }}>
        {log.map((entry, i) => {
          const time = entry.finishedAt ?? entry.at
          const summary = entry.status === 'pending'
            ? `重跑中… 共 ${entry.asins.length} 个 ASIN`
            : entry.status === 'errored'
              ? `重跑失败：${entry.error ?? '未知错误'}`
              : (() => {
                const ok = entry.succeeded?.length ?? 0
                const fail = entry.failed?.length ?? entry.asins.length - ok
                if (fail === 0) return `重跑 ${entry.asins.length} 个 ASIN，全部成功`
                return `重跑 ${entry.asins.length} 个 ASIN，仍 ${fail} 个失败`
              })()
          const color = entry.status === 'pending'
            ? 'var(--info)'
            : entry.status === 'errored'
              ? 'var(--danger)'
              : (entry.failed?.length ?? 0) === 0 ? 'var(--success)' : 'var(--warning)'
          return (
            <div key={i} style={{
              display: 'flex', flexDirection: 'column', gap: 4,
              padding: 8,
              borderLeft: `3px solid ${color}`,
              background: 'var(--surface)',
              borderRadius: 'var(--radius-xs)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color }}>{summary}</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{fullFmt(time)}</span>
              </div>
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {entry.asins.slice(0, 12).join(', ')}
                {entry.asins.length > 12 ? ` (+${entry.asins.length - 12})` : ''}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

