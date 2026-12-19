'use client'

import { useCallback, useMemo, useState } from 'react'
import useSWR from 'swr'
import { Card, PageHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge, type BadgeColor } from '@/components/ui/badge'
import { Input, Select } from '@/components/ui/forms'
import { EmptyState, Skeleton } from '@/components/ui/feedback'
import { Avatar } from '@/components/ui/avatar'
import { type IconName } from '@/components/icons'
import { authFetcher } from '@/lib/client'
import { fullFmt } from '@/lib/format'
import type { AuditLog } from '@/types'

/* ── action badge config ─────────────────────────────── */

const ACTION_CFG: Record<string, { icon: IconName; color: BadgeColor }> = {
  'task.create': { icon: 'plus', color: 'info' },
  'task.cancel': { icon: 'x', color: 'warning' },
  'task.delete': { icon: 'trash', color: 'danger' },
  'task.retry': { icon: 'refresh', color: 'info' },
  'user.create': { icon: 'user-plus', color: 'success' },
  'user.role_change': { icon: 'shield', color: 'warning' },
  'user.toggle': { icon: 'lock', color: 'warning' },
  'device_token.create': { icon: 'key', color: 'teal' },
  'device_token.revoke': { icon: 'trash', color: 'danger' },
  'auth.login': { icon: 'log-in', color: 'neutral' },
}

const ACTION_FALLBACK = { icon: 'circle' as IconName, color: 'neutral' as BadgeColor }

/* ── time range helpers ──────────────────────────────── */

const TIME_RANGES = [
  { value: '24h', label: '最近 24 小时' },
  { value: '7d', label: '最近 7 天' },
  { value: '30d', label: '最近 30 天' },
  { value: 'all', label: '全部时间' },
]

function buildUrl(params: { q: string; action: string; range: string; offset: number; limit: number }): string {
  const sp = new URLSearchParams()
  sp.set('limit', String(params.limit))
  sp.set('offset', String(params.offset))
  if (params.q) sp.set('q', params.q)
  if (params.action) sp.set('action', params.action)
  if (params.range !== 'all') sp.set('range', params.range)
  return `/api/admin/audit?${sp.toString()}`
}

/* ── table helpers ───────────────────────────────────── */

function Th({ children, style }: { children?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <th style={{
      fontSize: 11, fontWeight: 600,
      color: 'var(--text-muted)',
      textTransform: 'uppercase', letterSpacing: '0.04em',
      textAlign: 'left', padding: '10px 12px',
      ...style,
    }}>{children}</th>
  )
}

function Td({ children, style }: { children?: React.ReactNode; style?: React.CSSProperties }) {
  return <td style={{ padding: '12px', verticalAlign: 'middle', ...style }}>{children}</td>
}

/* ── page ────────────────────────────────────────────── */

const PAGE_SIZE = 50

export default function AuditPage() {
  const [q, setQ] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [range, setRange] = useState('7d')
  const [page, setPage] = useState(0)

  const url = useMemo(
    () => buildUrl({ q, action: actionFilter, range, offset: page * PAGE_SIZE, limit: PAGE_SIZE }),
    [q, actionFilter, range, page],
  )

  const { data, isLoading, error } = useSWR<{ logs: AuditLog[]; total: number; limit: number; offset: number }>(
    url,
    authFetcher,
    { revalidateOnFocus: false },
  )

  const logs = data?.logs ?? []
  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  /* client-side search (searches actorUsername, action, detail, ip) */
  const filtered = useMemo(() => {
    if (!q) return logs
    const lq = q.toLowerCase()
    return logs.filter(a =>
      (a.action ?? '').toLowerCase().includes(lq) ||
      (a.detail ?? '').toLowerCase().includes(lq) ||
      (a.actorUsername ?? '').toLowerCase().includes(lq) ||
      (a.ip ?? '').includes(lq),
    )
  }, [logs, q])

  /* CSV export */
  const handleExport = useCallback(() => {
    const header = '时间,操作人,动作,详情,IP,结果\n'
    const rows = filtered.map(a => [
      fullFmt(a.createdAt),
      a.actorUsername ?? '-',
      a.action,
      (a.detail ?? '').replace(/,/g, '，'),
      a.ip ?? '-',
      a.success ? '成功' : '失败',
    ].join(',')).join('\n')
    const blob = new Blob(['﻿' + header + rows], { type: 'text/csv;charset=utf-8' })
    const u = URL.createObjectURL(blob)
    const el = document.createElement('a')
    el.href = u; el.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`
    el.click(); URL.revokeObjectURL(u)
  }, [filtered])

  return (
    <div>
      <PageHeader
        title="审计日志"
        subtitle="所有用户操作的完整记录，支持按用户、动作、时间范围筛选"
        actions={
          <>
            <Button variant="secondary" icon="filter" onClick={() => { setActionFilter(''); setRange('7d'); setPage(0) }}>高级筛选</Button>
            <Button variant="secondary" icon="download" onClick={handleExport}>导出 CSV</Button>
          </>
        }
      />

      {/* search + filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <Input
            icon="search"
            placeholder="搜索动作 / 详情 / 操作人..."
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(0) }}
          />
        </div>
        <div style={{ width: 160 }}>
          <Select
            value={range}
            onChange={(e) => { setRange(e.target.value); setPage(0) }}
            options={TIME_RANGES}
          />
        </div>
      </div>

      {/* table */}
      <Card padded={false}>
        {isLoading ? (
          <div style={{ padding: 20 }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} style={{ display: 'flex', gap: 16, padding: '10px 0' }}>
                <Skeleton width={100} /><Skeleton width={80} /><Skeleton width={90} /><Skeleton width={200} /><Skeleton width={80} /><Skeleton width={50} />
              </div>
            ))}
          </div>
        ) : error ? (
          <EmptyState icon="alert-circle" title="加载失败" subtitle={error.message} />
        ) : filtered.length === 0 ? (
          <EmptyState icon="archive" title="暂无日志" subtitle="当前筛选条件下没有记录" />
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--surface-2)' }}>
                <Th style={{ paddingLeft: 18, width: 140 }}>时间</Th>
                <Th style={{ width: 160 }}>操作人</Th>
                <Th style={{ width: 140 }}>动作</Th>
                <Th>详情</Th>
                <Th style={{ width: 120 }}>IP</Th>
                <Th style={{ width: 80 }}>结果</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => {
                const cfg = ACTION_CFG[a.action] ?? ACTION_FALLBACK
                return (
                  <tr
                    key={a.id}
                    style={{ borderTop: '1px solid var(--border-subtle)' }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2)' }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
                  >
                    <Td style={{ paddingLeft: 18 }}>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {fullFmt(a.createdAt)}
                      </span>
                    </Td>
                    <Td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Avatar user={{ username: a.actorUsername ?? '?' }} size={20} />
                        <span style={{ fontSize: 12 }}>{a.actorUsername ?? '-'}</span>
                      </div>
                    </Td>
                    <Td>
                      <Badge color={cfg.color} size="sm" icon={cfg.icon}>
                        {a.action}
                      </Badge>
                    </Td>
                    <Td>
                      <span style={{ fontSize: 12.5 }}>{a.detail ?? (a.target ? a.target : '-')}</span>
                    </Td>
                    <Td>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{a.ip ?? '-'}</span>
                    </Td>
                    <Td>
                      {a.success
                        ? <Badge color="success" size="sm">成功</Badge>
                        : <Badge color="danger" size="sm">失败</Badge>}
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>

      {/* pagination */}
      {total > PAGE_SIZE && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>
          <span>共 {total} 条记录</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Button
              variant="ghost"
              size="sm"
              icon="chevron-left"
              disabled={page === 0}
              onClick={() => setPage(p => Math.max(0, p - 1))}
            />
            <span>{page + 1} / {totalPages}</span>
            <Button
              variant="ghost"
              size="sm"
              icon="chevron-right"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage(p => p + 1)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
