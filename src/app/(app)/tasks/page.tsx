'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import useSWR from 'swr'
import { useTaskStream } from '@/components/task/use-task-stream'
import { Card, PageHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/forms'
import { SkillFilterDropdown, OwnerFilterDropdown, DateFilterDropdown, sgtDayToUtcBound, type DateRangeValue } from '@/components/task/task-filter-controls'
import { EmptyState } from '@/components/ui/feedback'
import { Pagination } from '@/components/ui/pagination'
import { TaskTable, type TaskWithUser } from '@/components/task/task-table'
import { authFetcher, authHeaders } from '@/lib/client'
import { STATUS_LABELS } from '@/lib/ui-constants'
import { useAuthStore } from '@/stores/auth-store'
import type { SkillDefinition, TaskStatus } from '@/types'

type ViewFilter = 'all' | 'mine' | 'team'
type StatusFilter = 'all' | TaskStatus

interface UserRow {
  id: number
  username: string
  name?: string | null
  avatarUrl?: string | null
  taskCount?: number
}

interface FilterState {
  view: ViewFilter
  status: StatusFilter
  skill: string
  owner: string
  q: string
  dateRange: DateRangeValue
}

const STATUS_PILLS: Array<{ id: StatusFilter; label: string; color: 'primary' | 'info' | 'success' | 'warning' | 'danger' | 'neutral' }> = [
  { id: 'all', label: '全部', color: 'neutral' },
  { id: 'processing', label: STATUS_LABELS.processing, color: 'info' },
  { id: 'queued', label: STATUS_LABELS.queued, color: 'neutral' },
  { id: 'completed', label: STATUS_LABELS.completed, color: 'success' },
  { id: 'failed', label: STATUS_LABELS.failed, color: 'danger' },
]

/* 2026-07-30 — 支持 URL 参数初始化（dashboard 日历点某天 → /tasks?dateFrom=D&dateTo=D&view=all|mine）。
   ★必须走 useSearchParams：client-side 导航时页面挂载瞬间 window.location.search 还是
   旧路由的值（懒初始化读它 = 参数永远为空，只有硬刷新才生效——实测翻车）。
   非 admin 的 view=all 由 API 侧强制缩窄为自己的任务，这里照收不炸。 */
function filterFromParams(sp: { get(name: string): string | null }): FilterState {
  const base: FilterState = {
    view: 'mine', status: 'all', skill: 'all', owner: 'all', q: '',
    dateRange: { from: null, to: null },
  }
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
  const from = sp.get('dateFrom'); const to = sp.get('dateTo')
  if (from && DAY_RE.test(from)) {
    base.dateRange = { from, to: to && DAY_RE.test(to) ? to : from }
  }
  const view = sp.get('view')
  if (view === 'all' || view === 'mine' || view === 'team') base.view = view as ViewFilter
  return base
}

export default function TasksPage() {
  /* useSearchParams 在 build 期要求 Suspense 边界（CSR bailout），否则 next build 报错 */
  return (
    <Suspense fallback={null}>
      <TasksPageInner />
    </Suspense>
  )
}

function TasksPageInner() {
  const router = useRouter()
  const { isAdmin } = useAuthStore()

  const searchParams = useSearchParams()
  const [filter, setFilter] = useState<FilterState>(() => filterFromParams(searchParams))
  /* 同段路由再次带参导航（tasks→tasks 换日期）不会重挂载 → 参数变了就重新应用；
     用户在页内手动改筛选不改 URL，此 effect 不会触发、不清用户手改的状态 */
  const paramsKey = searchParams.toString()
  useEffect(() => {
    if (paramsKey) setFilter(filterFromParams(new URLSearchParams(paramsKey)))
  }, [paramsKey])
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // v2.6.32 — server-side 分页 + filter
  const [page, setPage] = useState(1)        // 1-indexed
  const [pageSize, setPageSize] = useState(20)
  // 过滤变化时跳回第 1 页（避免 offset 超 total 触发空页）
  useEffect(() => {
    setPage(1)
  }, [filter.view, filter.status, filter.skill, filter.owner, filter.q, filter.dateRange.from, filter.dateRange.to])

  /* v2.6.1 — smart poll: 有 queued/processing 任务时 2s 急刷，全 idle 时 30s。
     v2.6.8 — SSE 列表页接入：worker 推 task event 直接 mutate(tasksKey)，SSE 健康时
     把 fallback poll 拉到 30s 即可（事件驱动覆盖了实时性）。
     v2.6.32 — tasksKey 含分页 + filter param，每次切页 / 切过滤都重新拉服务端；
     SSE 也按这个 key mutate。 */
  const tasksKey = useMemo(() => {
    const sp = new URLSearchParams()
    sp.set('limit', String(pageSize))
    sp.set('offset', String((page - 1) * pageSize))
    if (filter.view !== 'all') sp.set('view', filter.view)
    if (filter.status !== 'all') sp.set('status', filter.status)
    if (filter.skill !== 'all') sp.set('skill', filter.skill)
    if (filter.owner !== 'all') sp.set('owner', filter.owner)
    if (filter.q) sp.set('q', filter.q)
    if (filter.dateRange.from) {
      // SGT 日区间 → naive-UTC 边界（createdAt 存 naive-UTC）；上界取结束日 +1 天 00:00（左闭右开）
      sp.set('dateFrom', sgtDayToUtcBound(filter.dateRange.from))
      sp.set('dateTo', sgtDayToUtcBound(filter.dateRange.to ?? filter.dateRange.from, 1))
    }
    sp.set('fields', 'summary')   // list-summary（性能第二批①）——参数▾等深读走详情接口
    return `/api/tasks?${sp.toString()}`
  }, [page, pageSize, filter])

  const { data, mutate } = useSWR<{
    tasks: TaskWithUser[]
    total: number
    statusCounts: { all: number; queued: number; processing: number; completed: number; failed: number; cancelled?: number }
    viewCounts: { all: number; mine: number; team: number } | null
  }>(tasksKey, authFetcher, {
    refreshInterval: (latest) => {
      const list = latest?.tasks ?? []
      const hasActive = list.some(t => t.status === 'queued' || t.status === 'processing')
      return hasActive ? 2_000 : 30_000
    },
    dedupingInterval: 500,
    keepPreviousData: true,  // 切页时保留上页数据避免闪空
  })
  useTaskStream({ mutateKeys: [tasksKey], mutateDebounceMs: 1_500 })
  const { data: skillsData } = useSWR<{ skills: SkillDefinition[] }>('/api/skills', authFetcher, { revalidateOnFocus: false })
  // v2.13.0 — 提交者数据源修正：原 /api/users 是 404（不存在）→ 下拉永远空。
  // 改用 /api/admin/users（返回数组，含 name 称谓 / avatarUrl / taskCount）。
  const { data: usersData } = useSWR<UserRow[]>(isAdmin ? '/api/admin/users' : null, authFetcher, { revalidateOnFocus: false })

  const tasks = data?.tasks ?? []
  const total = data?.total ?? 0
  const skills = skillsData?.skills ?? []
  const allUsers = usersData ?? []
  // 提交者筛选只列真正提交过任务的用户（taskCount>0）
  const owners = allUsers.filter((u) => (u.taskCount ?? 0) > 0)

  /* v2.6.33 — counts 走 server `statusCounts`（应用除 status 外所有 filter
     的 GROUP BY status 真实结果）。不再用 tasks.filter(...).length 那种
     "当前页内有几个 status=X" 的伪计数。切状态 pill 后其他 pill 仍显真实
     全局数量。
     v2.6.118 — viewCounts: admin 的 tab badge 数据源。比 counts.all 多一层
     "忽略当前 view 后的 all/mine 计数"，所以 tab badge 与当前 tab 无关，
     永远显示"点这个 tab 会看到几条"，符合 tab badge 的直觉。 */
  const counts = data?.statusCounts ?? { all: 0, queued: 0, processing: 0, completed: 0, failed: 0 }
  const viewCounts = data?.viewCounts ?? null

  // Server 已 filter，前端不再二次过滤
  const filtered = tasks

  const clearFilter = () => setFilter({ ...filter, status: 'all', skill: 'all', owner: 'all', q: '', dateRange: { from: null, to: null } })

  const handleAction = async (taskId: string, action: 'retry' | 'retry-failed' | 'cancel' | 'delete' | 'download') => {
    try {
      if (action === 'download') {
        /* 2026-08-07 下载链路优化:直链交给浏览器下载管理(原生进度/暂停/续传,
           配合服务端 Range),不再经 fetch→Blob 内存缓冲。 */
        const a = document.createElement('a')
        a.href = `/api/tasks/${taskId}/download`
        document.body.appendChild(a)
        a.click()
        a.remove()
        return
      }
      const method = action === 'delete' ? 'DELETE' : 'POST'
      /* retry-failed 走专用 endpoint（v1.5.0 加的），同 task_id rerun 失败 ASIN 子集 */
      const endpoint = action === 'delete' ? `/api/tasks/${taskId}` : `/api/tasks/${taskId}/${action}`
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
      })
      if (!res.ok && action === 'retry-failed') {
        const body = await res.json().catch(() => ({})) as { error?: string }
        alert(body.error ?? `重跑失败请求失败 (${res.status})`)
        return
      }
      mutate()
    } catch {
      /* swallow */
    }
  }

  const handleBulk = async (action: 'cancel' | 'delete' | 'retry' | 'download') => {
    if (selected.size === 0) return
    if (action === 'retry' || action === 'download') {
      console.warn(`[tasks] bulk ${action}: coming soon`)
      return
    }
    const ids = [...selected]
    await Promise.all(ids.map(id => {
      const method = action === 'delete' ? 'DELETE' : 'POST'
      const endpoint = action === 'delete' ? `/api/tasks/${id}` : `/api/tasks/${id}/${action}`
      return fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
      })
    }))
    setSelected(new Set())
    mutate()
  }

  const viewTabs = isAdmin
    ? [
        { label: '全部任务', icon: 'list-checks' as const, badge: viewCounts?.all, active: filter.view === 'all', onClick: () => setFilter({ ...filter, view: 'all' as ViewFilter }) },
        { label: '我的任务', icon: 'user' as const, badge: viewCounts?.mine, active: filter.view === 'mine', onClick: () => setFilter({ ...filter, view: 'mine' as ViewFilter }) },
        { label: '团队任务', icon: 'users' as const, badge: viewCounts?.team, active: filter.view === 'team', onClick: () => setFilter({ ...filter, view: 'team' as ViewFilter }) },
      ]
    : [
        { label: '我的任务', icon: 'user' as const, badge: counts.all, active: true, onClick: () => setFilter({ ...filter, view: 'mine' as ViewFilter }) },
      ]

  return (
    /* v2.6.33 — /tasks 改"只表格滚动"布局。整页根容器固定为可视区高度
       (100vh - topbar 52 - main padding 24+48 = 124px)；header / filters / pills
       / bulk-actions 都 fixed-height 占顶部，剩余空间让 Card 填满；
       TaskTable 区域 overflow-y:auto 内部滚动；Pagination 固定 Card 底。
       结果：滚动只在表格区，header / filters / 分页器 都保持视野内。*/
    <div style={{
      height: 'calc(100vh - var(--topbar-h) - 72px)',
      display: 'flex',
      flexDirection: 'column',
      minHeight: 0,
    }}>
      <PageHeader
        title="任务"
        subtitle="所有 Skill 任务的执行记录、状态与产物"
        actions={
          <>
            <Button variant="secondary" icon="download" disabled>导出 CSV</Button>
            <Button variant="primary" icon="plus" onClick={() => router.push('/skills')}>新建任务</Button>
          </>
        }
        tabs={viewTabs}
      />

      {/* Status pills */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {STATUS_PILLS.map(s => {
          const count =
            s.id === 'all' ? counts.all
            : s.id === 'queued' ? counts.queued
            : s.id === 'processing' ? counts.processing
            : s.id === 'completed' ? counts.completed
            : s.id === 'failed' ? counts.failed
            : 0
          const active = filter.status === s.id
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setFilter({ ...filter, status: s.id })}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 10px',
                fontSize: 12,
                border: `1px solid ${active ? 'var(--primary)' : 'var(--border)'}`,
                background: active ? 'var(--primary-soft)' : 'var(--surface)',
                color: active ? 'var(--primary)' : 'var(--text)',
                borderRadius: 999,
                fontWeight: active ? 500 : 400,
                cursor: 'pointer',
                transition: 'all 120ms',
              }}
            >
              {s.label}
              <span
                className="mono"
                style={{
                  fontSize: 10.5,
                  padding: '1px 5px',
                  borderRadius: 999,
                  /* 写死白色半透明在深色模式是亮灰块，配浅灰字对比归零（用户报障：
                     排队中选中态计数被灰底吞掉）——选中态改主题变量：surface 底 + primary 字 */
                  background: active ? 'var(--surface)' : 'var(--surface-3)',
                  color: active ? 'var(--primary)' : 'var(--text-muted)',
                }}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Filter row */}
      <div className="filter-row-mobile-stack" style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <Input
            icon="search"
            placeholder="搜索任务标题或 ID..."
            value={filter.q}
            onChange={(e) => setFilter({ ...filter, q: e.target.value })}
          />
        </div>
        <div style={{ width: 168 }}>
          <DateFilterDropdown
            value={filter.dateRange}
            onChange={(dr) => setFilter({ ...filter, dateRange: dr })}
          />
        </div>
        <div style={{ width: 180 }}>
          <SkillFilterDropdown
            value={filter.skill}
            onChange={(v) => setFilter({ ...filter, skill: v })}
            skills={skills}
          />
        </div>
        {isAdmin && (
          <div style={{ width: 180 }}>
            <OwnerFilterDropdown
              value={filter.owner}
              onChange={(v) => setFilter({ ...filter, owner: v })}
              owners={owners}
            />
          </div>
        )}
        <Button variant="ghost" icon="x" onClick={clearFilter}>清除筛选</Button>
      </div>

      {/* Bulk actions bar */}
      {selected.size > 0 && (
        <div
          style={{
            background: 'var(--primary-soft)',
            border: '1px solid var(--primary)',
            borderRadius: 'var(--radius-sm)',
            padding: '8px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            fontSize: 13,
          }}
        >
          <span>
            <b className="mono">{selected.size}</b> 项已选中
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button size="sm" variant="ghost" icon="x" onClick={() => handleBulk('cancel')}>取消</Button>
            <Button size="sm" variant="ghost" icon="refresh" onClick={() => handleBulk('retry')}>重试</Button>
            <Button size="sm" variant="ghost" icon="download" onClick={() => handleBulk('download')}>下载产物</Button>
            <Button size="sm" variant="danger-soft" icon="trash" onClick={() => handleBulk('delete')}>删除</Button>
          </div>
        </div>
      )}

      {/* v2.6.33 — Card 走 flex:1 + overflow:hidden 占满剩余空间，
         table 内部独立滚动，Pagination 固定底部 */}
      <Card
        padded={false}
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          minHeight: 0,
        }}
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="没有匹配的任务"
            subtitle="试试清除筛选条件，或新建一个任务"
            action={<Button variant="primary" icon="plus" onClick={() => router.push('/skills')}>新建任务</Button>}
          />
        ) : (
          <>
            {/* 表格滚动容器 — 这里才出滚动条，page 其他位置都锁定 */}
            <div style={{
              flex: 1,
              overflowY: 'auto',
              overflowX: 'auto',
              minHeight: 0,
            }}>
              <TaskTable
                tasks={filtered}
                selected={selected}
                onSelectChange={setSelected}
                skills={skills}
                onAction={handleAction}
              />
            </div>
            {/* v2.6.32 — server-side 分页：限 200/页，跨页保留 selection 行为不变
               v2.6.33 — 固定底部不滚动 */}
            <div style={{ borderTop: '1px solid var(--border)', flexShrink: 0 }}>
              <Pagination
                total={total}
                page={page}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={(sz) => {
                  setPageSize(sz)
                  setPage(1)  // 切 pageSize 后 offset 大概率超 total，回到第 1 页
                }}
              />
            </div>
          </>
        )}
      </Card>
    </div>
  )
}
