'use client'

import { useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { Icon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/card'
import { DateRangeInput } from '@/components/ui/date-range-picker'
import { toast } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/forms'
import { LoadingLines, SkeletonTbody } from '@/components/ui/loading'
import { MultiFilterButton, multiFilterItems } from '@/components/ui/multi-filter'
import { NumUnit } from '@/components/ui/num-unit'
import { Drawer, Dropdown, Modal } from '@/components/ui/overlay'
import { StickyHScroll } from '@/components/ui/sticky-hscroll'
import { authFetcher } from '@/lib/client'
import { copyText } from '@/lib/copy-text'
import type { WorkbenchRecord } from '@/app/api/workbench/records/route'
import s from './workbench.module.css'

interface RecordsResponse {
  items: WorkbenchRecord[]
  total: number
  page: number
  size: number
  source: 'skillhub-api' | 'mock'
  readOnly: boolean
  stats: {
    byStatus: Record<string, number>
    byPriority: Record<string, number>
    total: number
  }
}

interface DetailResponse {
  detail: Record<string, unknown> | null
  comments: Array<Record<string, unknown>>
  source: string
}

const STATUS_META: Record<string, { color: string; bg: string; fg: string }> = {
  '未开发': { color: 'var(--neutral)', bg: 'var(--neutral-soft)', fg: 'var(--text-muted)' },
  '开发中': { color: 'var(--warning)', bg: 'var(--warning-soft)', fg: 'var(--warning-ink)' },
  '开发完毕': { color: 'var(--success)', bg: 'var(--success-soft)', fg: 'var(--success-ink)' },
  '淘汰': { color: 'var(--danger)', bg: 'var(--danger-soft)', fg: 'var(--danger-ink)' },
}

const PRIO_META: Record<string, { bg: string; fg: string; dot: string }> = {
  '优先推进': { bg: 'var(--cap-gold)', fg: 'var(--cap-gold-ink)', dot: 'var(--cap-gold-dot)' },
  '保持观察': { bg: 'var(--cap-peach)', fg: 'var(--cap-peach-ink)', dot: 'var(--cap-peach-dot)' },
  '已完成开发': { bg: 'var(--cap-sky)', fg: 'var(--cap-sky-ink)', dot: 'var(--cap-sky-dot)' },
  '暂缓处理': { bg: 'var(--cap-grey)', fg: 'var(--cap-grey-ink)', dot: 'var(--cap-grey-dot)' },
  '合并讨论': { bg: 'var(--cap-violet)', fg: 'var(--cap-violet-ink)', dot: 'var(--cap-violet-dot)' },
  '确认淘汰': { bg: 'var(--cap-pink)', fg: 'var(--cap-pink-ink)', dot: 'var(--cap-pink-dot)' },
}

function statusStyle(st: string) {
  return STATUS_META[st] ?? { color: 'var(--info)', bg: 'var(--info-soft)', fg: 'var(--info-ink)' }
}

function prioStyle(p: string) {
  return PRIO_META[p] ?? { bg: 'var(--cap-lavender)', fg: 'var(--cap-lavender-ink)', dot: 'var(--cap-lavender-dot)' }
}

function fmtShortTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(5, 16)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

export default function WorkbenchPage() {
  const [tab, setTab] = useState<'list' | 'json' | 'about'>('list')
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table')
  const [showMetrics, setShowMetrics] = useState(true)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState<10 | 20 | 50>(20)
  const [statusFilter, setStatusFilter] = useState('')
  const [prioFilter, setPrioFilter] = useState('')
  const [onlyCommented, setOnlyCommented] = useState(false)
  const [range, setRange] = useState({ from: '', to: '' })
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<WorkbenchRecord | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [draft, setDraft] = useState({ name: '', brand: '', priority: '优先推进', status: '未开发', projectType: '' })
  const [saving, setSaving] = useState(false)
  const tableRef = useRef<HTMLDivElement>(null)

  const qs = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), size: String(size) })
    if (statusFilter) p.set('status', statusFilter)
    if (prioFilter) p.set('prio', prioFilter)
    if (range.from) p.set('from', range.from)
    if (range.to) p.set('to', range.to)
    if (search.trim()) p.set('q', search.trim())
    return p.toString()
  }, [page, size, statusFilter, prioFilter, range, search])

  const { data, isLoading, mutate } = useSWR<RecordsResponse>(`/api/workbench/records?${qs}`, authFetcher, {
    keepPreviousData: true,
    revalidateOnFocus: false,
  })

  const { data: detailData, isLoading: detailLoading } = useSWR<DetailResponse>(
    selected ? `/api/workbench/records/${selected.id}` : null,
    authFetcher,
    { revalidateOnFocus: false },
  )

  const items = useMemo(() => {
    const rows = data?.items ?? []
    return onlyCommented ? rows.filter((r) => r.commentCount > 0) : rows
  }, [data, onlyCommented])

  const total = data?.total ?? 0
  const stats = data?.stats ?? { byStatus: {}, byPriority: {}, total: 0 }
  const isLive = data?.source === 'skillhub-api'

  const statusOrder = ['未开发', '开发中', '开发完毕', '淘汰']
  const statusTotal = Math.max(1, Object.values(stats.byStatus).reduce((a, b) => a + b, 0))
  const prioEntries = Object.entries(stats.byPriority).sort((a, b) => b[1] - a[1])
  const prioTop4 = prioEntries.slice(0, 4)
  const prioRest = prioEntries.slice(4)

  const commentedCount = (data?.items ?? []).filter((r) => r.commentCount > 0).length
  const totalPages = Math.max(1, Math.ceil(total / size))

  function exportCsv() {
    if (items.length === 0) return
    const headers = ['no', 'name', 'brands', 'status', 'priority', 'projectType', 'commentCount', 'createdAt']
    const lines = [
      headers.join(','),
      ...items.map((r) =>
        [
          r.no,
          `"${r.name.replace(/"/g, '""')}"`,
          `"${r.brands.join('; ').replace(/"/g, '""')}"`,
          r.status,
          r.priority,
          r.projectType ?? '',
          r.commentCount,
          r.createdAt,
        ].join(','),
      ),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `workbench-records-p${page}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast('已导出当前页 CSV')
  }

  async function submitLocalDraft() {
    if (!draft.name.trim()) return toast('请填写名称', 'error')
    setSaving(true)
    try {
      const res = await fetch('/api/workbench/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      if (!res.ok) throw new Error('创建失败')
      toast('已在本地沙盒创建示例记录（不影响线上 SkillHub）')
      setDraft({ name: '', brand: '', priority: '优先推进', status: '未开发', projectType: '' })
      setNewOpen(false)
      void mutate()
    } catch {
      toast('创建失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={s.root}>
      {/* Header Card (exact SkillHub v3.9.80 titleInCrumb + superscript count + pushRight tabs) */}
      <div className={`${s.card} ${s.ph}`}>
        <PageHeader
          titleInCrumb
          breadcrumb={[{ label: 'SOPs', href: '/sops' }, { label: '记录工作台' }]}
          title="记录工作台"
          actions={
            <>
              <Badge color={isLive ? 'success' : 'neutral'} dot>
                {isLive ? 'SkillHub Open API · 只读实时数据' : '离线 Mock 示例数据'}
              </Badge>
              <Button size="sm" variant="secondary" icon="info" onClick={() => setInfoOpen(true)}>说明</Button>
              <Button size="sm" variant="secondary" icon="download" onClick={exportCsv}>导出</Button>
              <Button size="sm" variant="primary" icon="plus" onClick={() => setNewOpen(true)}>本地新建</Button>
            </>
          }
          tabs={[
            { label: '记录库', icon: 'list', count: total, active: tab === 'list', onClick: () => setTab('list') },
            { label: '原始 JSON', icon: 'code', active: tab === 'json', onClick: () => setTab('json') },
            { label: '接入说明', icon: 'file-text', pushRight: true, active: tab === 'about', onClick: () => setTab('about') },
          ]}
        />
      </div>

      {/* Summary KPI Band (exact SkillHub v3.9.80 segmented bar + right-hand priority breakdown) */}
      {tab === 'list' && showMetrics && (
        <div className={s.card}>
          <div className={s.sumWrap}>
            <div className={s.sumLeft}>
              <div className={s.sumHead}>
                开发状态 <span>共 <NumUnit text={`${stats.total} 条`} /></span>
                {statusFilter && (
                  <button
                    type="button"
                    onClick={() => { setStatusFilter(''); setPage(1) }}
                    style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--primary)', fontWeight: 600 }}
                  >
                    清除状态筛选
                  </button>
                )}
              </div>
              <div className={s.segBar} aria-label="状态占比进度条">
                {statusOrder.map((st) => {
                  const n = stats.byStatus[st] ?? 0
                  const pct = (n / statusTotal) * 100
                  return pct > 0 ? (
                    <i key={st} style={{ width: `${pct}%`, background: statusStyle(st).color }} />
                  ) : null
                })}
              </div>
              <div className={s.stGrid}>
                {statusOrder.map((st) => {
                  const n = stats.byStatus[st] ?? 0
                  const pct = Math.round((n / statusTotal) * 100)
                  const meta = statusStyle(st)
                  const on = statusFilter === st
                  return (
                    <button
                      key={st}
                      type="button"
                      className={`${s.stCell}${on ? ` ${s.stCellOn}` : ''}`}
                      onClick={() => { setStatusFilter(on ? '' : st); setPage(1) }}
                    >
                      <div className={s.stLbl}>
                        <span className={s.dot} style={{ background: meta.color }} />
                        <span>{st}</span>
                        <small>{pct}%</small>
                      </div>
                      <div className={s.stVal}>
                        <span className={s.stNum}>{n}</span>
                        <span className={s.stDelta}>{isLive ? 'API 实时' : 'Mock'}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className={s.sumRight}>
              <div className={s.sumHead}>
                优先级
                {prioFilter && (
                  <button
                    type="button"
                    onClick={() => { setPrioFilter(''); setPage(1) }}
                    style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--primary)', fontWeight: 600 }}
                  >
                    清除
                  </button>
                )}
              </div>
              <div className={s.prioGrid}>
                {prioTop4.map(([prio, count]) => {
                  const pm = prioStyle(prio)
                  const on = prioFilter === prio
                  const pct = Math.max(8, Math.round((count / statusTotal) * 100))
                  return (
                    <button
                      key={prio}
                      type="button"
                      className={`${s.prioRow}${on ? ` ${s.prioRowOn}` : ''}`}
                      onClick={() => { setPrioFilter(on ? '' : prio); setPage(1) }}
                    >
                      <span className={s.dot} style={{ background: pm.dot }} />
                      <span className={s.prioLbl}>{prio}</span>
                      <span className={s.prioNum}>{count}</span>
                      <span className={s.prioBar}><i style={{ width: `${pct}%`, background: pm.dot }} /></span>
                    </button>
                  )
                })}
              </div>
              {prioRest.length > 0 && (
                <div className={s.prioFoot}>
                  还有 {prioRest.length} 个：{prioRest.map(([k]) => k).join('、')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'about' ? (
        <div className={s.card} style={{ padding: 20 }}>
          <div className="prose" style={{ fontSize: 13, lineHeight: 1.75 }}>
            <h3>复现线上 SkillHub v3.9.80 工作台（零后端依赖、密钥仅本机）</h3>
            <p>本页面直接复刻了线上 SkillHub v3.9.80 的顶栏胶囊标签、可拖拽侧栏、分段状态指标卡、多选筛选条、双月日期范围器、高密度列表与详情抽屉。</p>
            <ul>
              <li><strong>数据来源</strong>：当本机 `.env.local` 配置了你的个人 SkillHub Open API 密钥且勾选了对应只读接口权限时，服务端 `/api/workbench/records` 自动拉取真实只读数据；未配置或无权限时自动回退离线 Mock 示例。</li>
              <li><strong>写保护</strong>：页面上的「本地新建」仅写入本机内存沙盒，永不修改线上生产数据。</li>
              <li><strong>同事扩展</strong>：可直接复制 `src/app/(app)/workbench/` 与 `src/app/api/workbench/` 作为模板，接上你自己的新后端逻辑或算法服务，同时保留全套 SkillHub v3.9.80 UI 体验。</li>
            </ul>
          </div>
        </div>
      ) : tab === 'json' ? (
        <div className={s.card} style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>当前查询返回（前 {items.length} 条）</span>
            <Button
              size="sm"
              variant="ghost"
              icon="copy"
              onClick={() => {
                void copyText(JSON.stringify(data ?? {}, null, 2))
                toast('已复制 JSON')
              }}
            >
              复制 JSON
            </Button>
          </div>
          <pre className="mono" style={{ margin: 0, padding: 14, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 12, maxHeight: 540, overflow: 'auto' }}>
            {JSON.stringify(data ?? {}, null, 2)}
          </pre>
        </div>
      ) : (
        <div className={s.list}>
          {/* Filter Bar */}
          <div className={s.frow}>
            <Dropdown
              align="left"
              search="筛选状态"
              trigger={
                <MultiFilterButton
                  on={Boolean(statusFilter)}
                  label={statusFilter || '全部状态'}
                  ariaLabel="按状态筛选"
                />
              }
              items={multiFilterItems({
                value: statusFilter ? [statusFilter] : [],
                options: statusOrder.map((st) => ({
                  value: st,
                  label: st,
                  filterText: st,
                  shortcut: stats.byStatus[st] ?? 0,
                })),
                allLabel: '全部状态',
                onChange: (next) => { setStatusFilter(next[next.length - 1] ?? ''); setPage(1) },
              })}
            />

            <Dropdown
              align="left"
              search="筛选优先级"
              trigger={
                <MultiFilterButton
                  on={Boolean(prioFilter)}
                  label={prioFilter || '全部优先级'}
                  ariaLabel="按优先级筛选"
                />
              }
              items={multiFilterItems({
                value: prioFilter ? [prioFilter] : [],
                options: prioEntries.map(([k, n]) => ({
                  value: k,
                  label: k,
                  filterText: k,
                  shortcut: n,
                })),
                allLabel: '全部优先级',
                onChange: (next) => { setPrioFilter(next[next.length - 1] ?? ''); setPage(1) },
              })}
            />

            <button
              type="button"
              className={`${s.fchip}${prioFilter === '优先推进' ? ` ${s.fchipOn}` : ''}`}
              onClick={() => { setPrioFilter(prioFilter === '优先推进' ? '' : '优先推进'); setPage(1) }}
            >
              优先推进 <span className={s.c}>{stats.byPriority['优先推进'] ?? 0}</span>
            </button>

            <button
              type="button"
              className={`${s.fchip}${onlyCommented ? ` ${s.fchipOn}` : ''}`}
              onClick={() => setOnlyCommented((v) => !v)}
            >
              有留言 <span className={s.c}>{commentedCount}</span>
            </button>

            <span className={s.fl}>提交时间</span>
            <DateRangeInput
              from={range.from}
              to={range.to}
              onChange={(r) => { setRange(r); setPage(1) }}
              height={30}
            />

            <div style={{ width: 220, minWidth: 160 }}>
              <Input
                icon="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1) }}
                placeholder="产品 / 品牌 / 关键词"
              />
            </div>

            <div className={s.fsum}>
              <span><NumUnit text={`${total} 条`} /></span>
              <button
                type="button"
                className={`${s.fchip}${showMetrics ? ` ${s.fchipOn}` : ''}`}
                onClick={() => setShowMetrics((v) => !v)}
              >
                指标卡
              </button>
              <div className={s.viewGrp}>
                <button type="button" className={viewMode === 'table' ? s.on : undefined} onClick={() => setViewMode('table')}>
                  列表
                </button>
                <button type="button" className={viewMode === 'kanban' ? s.on : undefined} onClick={() => setViewMode('kanban')}>
                  进度板
                </button>
              </div>
            </div>
          </div>

          {viewMode === 'kanban' ? (
            <div className={s.kanban}>
              {statusOrder.map((st) => {
                const colItems = items.filter((r) => r.status === st)
                const meta = statusStyle(st)
                return (
                  <div key={st} className={s.kCol}>
                    <div className={s.kHead}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className={s.dot} style={{ background: meta.color }} />
                        {st}
                      </span>
                      <span className="mono" style={{ color: 'var(--text-subtle)' }}>{colItems.length}</span>
                    </div>
                    {colItems.map((r) => {
                      const pm = prioStyle(r.priority)
                      return (
                        <div key={r.id} className={s.kCard} onClick={() => setSelected(r)}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <span className="mono" style={{ fontSize: 11, color: 'var(--text-subtle)' }}>#{r.no}</span>
                            <span className={s.capPill} style={{ background: pm.bg, color: pm.fg }}>{r.priority}</span>
                          </div>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{r.name}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{r.brands.join(', ') || '—'}</div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                            <span className={s.tmC}>{fmtShortTime(r.createdAt)}</span>
                            <span className={`${s.mbdg}${r.commentCount === 0 ? ` ${s.mbdgZero}` : ''}`}>
                              <Icon name="message-square" size={11} /> {r.commentCount}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                    {colItems.length === 0 && (
                      <div style={{ padding: '24px 0', textAlign: 'center', fontSize: 12, color: 'var(--text-subtle)' }}>暂无记录</div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <>
              <div ref={tableRef} className={s.tbox}>
                <table className={s.t}>
                  <thead>
                    <tr>
                      <th>序号</th>
                      <th>产品名 / 品牌</th>
                      <th>关键词</th>
                      <th>项目类型</th>
                      <th>提交人</th>
                      <th>开发人</th>
                      <th>开发状态</th>
                      <th>优先级</th>
                      <th>提交时间</th>
                    </tr>
                  </thead>
                  {isLoading && !data ? (
                    <SkeletonTbody rows={8} rowHeight={50} />
                  ) : items.length === 0 ? (
                    <tbody>
                      <tr>
                        <td colSpan={9} style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--text-subtle)' }}>
                          当前筛选条件下没有匹配记录
                        </td>
                      </tr>
                    </tbody>
                  ) : (
                    <tbody>
                      {items.map((r) => {
                        const sm = statusStyle(r.status)
                        const pm = prioStyle(r.priority)
                        const initial = (r.name.trim()[0] || '#').toUpperCase()
                        return (
                          <tr
                            key={r.id}
                            className={`row${selected?.id === r.id ? ' sel' : ''}`}
                            onClick={() => setSelected(r)}
                          >
                            <td className={s.cId}>#{r.no}</td>
                            <td>
                              <div className={s.nameCell}>
                                <span className={s.tile}>{initial}</span>
                                <div className={s.pn}>
                                  <div className={s.pnTop}>
                                    <b>{r.name}</b>
                                    <span className={`${s.mbdg}${r.commentCount === 0 ? ` ${s.mbdgZero}` : ''}`}>
                                      <Icon name="message-square" size={10} /> {r.commentCount}
                                    </span>
                                  </div>
                                  <small>{r.brands.length > 0 ? r.brands.join(', ') : '—'}</small>
                                </div>
                              </div>
                            </td>
                            <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: 12 }}>
                              {r.words.length > 0 ? r.words.slice(0, 3).join(' · ') : <span className={s.na}>—</span>}
                            </td>
                            <td>
                              {r.projectType ? (
                                <Badge size="sm" color="neutral">{r.projectType}</Badge>
                              ) : (
                                <span className={s.na}>未选项目类型</span>
                              )}
                            </td>
                            <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{r.submitterLabel}</td>
                            <td style={{ fontSize: 12.5, color: r.developerLabel === '待分配' ? 'var(--text-subtle)' : 'var(--text)', whiteSpace: 'nowrap' }}>
                              {r.developerLabel}
                            </td>
                            <td>
                              <span className={s.bd} style={{ background: sm.bg, color: sm.fg }}>
                                <span className={s.dot} style={{ background: sm.color }} />
                                {r.status}
                              </span>
                            </td>
                            <td>
                              <span className={s.capPill} style={{ background: pm.bg, color: pm.fg }}>
                                {r.priority}
                              </span>
                            </td>
                            <td className={s.tmC}>{fmtShortTime(r.createdAt)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  )}
                </table>
              </div>
              <StickyHScroll target={tableRef} />

              <div className={s.foot}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  第 <span className="mono">{page}</span> / <span className="mono">{totalPages}</span> 页 · 共 <NumUnit text={`${total} 条`} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 108 }}>
                    <Select
                      value={String(size)}
                      options={[
                        { value: '10', label: '10 条/页' },
                        { value: '20', label: '20 条/页' },
                        { value: '50', label: '50 条/页' },
                      ]}
                      onChange={(e) => { setSize(Number(e.target.value) as 10 | 20 | 50); setPage(1) }}
                    />
                  </div>
                  <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    上一页
                  </Button>
                  <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                    下一页
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Record Detail Slide-Over Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `#${selected.no} · ${selected.name}` : '记录详情'}
        width={540}
      >
        {selected && (
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span className={s.bd} style={{ background: statusStyle(selected.status).bg, color: statusStyle(selected.status).fg }}>
                <span className={s.dot} style={{ background: statusStyle(selected.status).color }} />
                {selected.status}
              </span>
              <span className={s.capPill} style={{ background: prioStyle(selected.priority).bg, color: prioStyle(selected.priority).fg }}>
                {selected.priority}
              </span>
              <Badge size="sm" color="neutral">只读镜像</Badge>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, padding: 12, background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
              <div><div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>品牌</div><div style={{ fontSize: 13, marginTop: 2 }}>{selected.brands.join(', ') || '—'}</div></div>
              <div><div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>项目类型</div><div style={{ fontSize: 13, marginTop: 2 }}>{selected.projectType || '未选'}</div></div>
              <div><div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>提交时间</div><div className="mono" style={{ fontSize: 12, marginTop: 2 }}>{fmtShortTime(selected.createdAt)}</div></div>
              <div><div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>状态更新</div><div className="mono" style={{ fontSize: 12, marginTop: 2 }}>{fmtShortTime(selected.statusSince)}</div></div>
            </div>

            {selected.words.length > 0 && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>关键词</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {selected.words.map((w, i) => <Badge key={i} size="sm" color="info">{w}</Badge>)}
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>留言记录 ({selected.commentCount})</div>
              {detailLoading ? (
                <LoadingLines rows={2} pad={6} />
              ) : (detailData?.comments?.length ?? 0) > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {detailData!.comments.map((c, idx) => (
                    <div key={idx} style={{ padding: 10, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--surface-2)', fontSize: 12.5 }}>
                      <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginBottom: 4 }}>
                        {String(c.author_name ?? c.user_name ?? '成员')} · {fmtShortTime(String(c.created_at ?? ''))}
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{String(c.body ?? c.content ?? '')}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
                  {selected.commentCount > 0 ? '当前 API 密钥未勾选「查询留言」权限，或接口暂无正文返回。' : '暂无留言'}
                </div>
              )}
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>原始字段</div>
              <pre className="mono" style={{ margin: 0, padding: 10, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 11.5, overflow: 'auto', maxHeight: 280 }}>
                {JSON.stringify(detailData?.detail ?? selected.raw, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Drawer>

      {/* Local Sandbox New Record Modal */}
      <Modal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="本地沙盒新建示例记录"
        subtitle="仅写入本机内存用于验证 UI 交互，绝不向线上 SkillHub 发送写请求"
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setNewOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" loading={saving} onClick={() => { void submitLocalDraft() }}>创建到本地沙盒</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Input label="名称" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="例如：Demo Formula X" />
          <Input label="品牌" value={draft.brand} onChange={(e) => setDraft({ ...draft, brand: e.target.value })} placeholder="可选" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Select
              label="状态"
              value={draft.status}
              options={statusOrder.map((st) => ({ value: st, label: st }))}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
            />
            <Select
              label="优先级"
              value={draft.priority}
              options={Object.keys(PRIO_META).map((p) => ({ value: p, label: p }))}
              onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
            />
          </div>
          <Input label="项目类型" value={draft.projectType} onChange={(e) => setDraft({ ...draft, projectType: e.target.value })} placeholder="可选" />
        </div>
      </Modal>

      <Modal open={infoOpen} onClose={() => setInfoOpen(false)} title="工作台数据与安全说明" width={520}>
        <div style={{ fontSize: 13, lineHeight: 1.7, color: 'var(--text-muted)' }}>
          <p style={{ marginBottom: 8 }}>本工作台复现了 SkillHub v3.9.80 的高密度列表、指标汇总带、筛选工具条与抽屉交互，底层通过本机服务端只读代理连接 SkillHub Open API。</p>
          <p style={{ marginBottom: 8 }}>所有写操作均限制在本地内存沙盒内，个人 API 密钥永不进入前端代码或 Git 仓库。</p>
        </div>
      </Modal>
    </div>
  )
}
