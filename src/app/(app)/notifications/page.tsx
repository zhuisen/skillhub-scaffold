'use client'

import { useState, useCallback } from 'react'
import useSWR from 'swr'
import { Card, PageHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { EmptyState, Skeleton } from '@/components/ui/feedback'
import { Icon, type IconName } from '@/components/icons'
import { authFetcher, authHeaders } from '@/lib/client'
import { fmt } from '@/lib/format'
import type { Notification, NotificationType } from '@/types'

type Filter = 'all' | 'unread' | 'task' | 'mention'

interface NotificationsResponse {
  notifications: Notification[]
  total: number
  limit: number
  offset: number
}

const ICON_MAP: Record<NotificationType, { icon: IconName; color: string }> = {
  task_assigned: { icon: 'send', color: 'var(--info)' },
  task_completed: { icon: 'check-circle', color: 'var(--success)' },
  task_failed: { icon: 'x-circle', color: 'var(--danger)' },
  mention: { icon: 'at', color: 'var(--accent-teal)' },
  system: { icon: 'info', color: 'var(--text-muted)' },
  quota: { icon: 'alert-triangle', color: 'var(--warning)' },
}

function linkHref(n: Notification): string {
  if (n.linkType === 'task' && n.linkId) return `/tasks/${n.linkId}`
  if (n.linkType === 'skill' && n.linkId) return `/skill/${n.linkId}`
  return '#'
}

export default function NotificationsPage() {
  const [filter, setFilter] = useState<Filter>('all')

  const url = filter === 'unread' ? '/api/notifications?unread=1' : '/api/notifications'
  const { data, isLoading, mutate } = useSWR<NotificationsResponse>(url, authFetcher)

  const { data: allData } = useSWR<NotificationsResponse>(
    filter === 'unread' ? '/api/notifications' : null,
    authFetcher,
  )

  const items = data?.notifications ?? []
  const allItems = allData?.notifications ?? items
  const unreadCount = allItems.filter(n => !n.read).length

  const filtered = filter === 'task'
    ? items.filter(n => n.type === 'task_completed')
    : items

  const markRead = useCallback(async (id: number) => {
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ id }),
    })
    void mutate()
  }, [mutate])

  const markAllRead = useCallback(async () => {
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ markAllRead: true }),
    })
    void mutate()
  }, [mutate])

  const [actioning, setActioning] = useState<number | null>(null)
  const shareAction = useCallback(async (n: Notification, action: 'accept' | 'decline') => {
    if (!n.linkId || actioning) return
    setActioning(n.id)
    try {
      const res = await fetch(`/api/library/shares/${n.linkId}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ action }),
      })
      const d = await res.json().catch(() => ({}))
      if (res.ok && action === 'accept') alert(`已接受：${d.added} 条并入「${d.groupName}」（去重跳过 ${d.skipped}）`)
      else if (res.ok) alert('已拒绝该分享')
      else alert(d.error || '操作失败')
      void mutate()
    } finally { setActioning(null) }
  }, [mutate, actioning])

  return (
    <div>
      <PageHeader
        title="通知"
        subtitle="任务状态、@提及、配额预警等"
        actions={
          <>
            <Button variant="secondary" icon="check" onClick={markAllRead}>全部标为已读</Button>
            <Button variant="secondary" icon="settings" disabled>通知设置</Button>
          </>
        }
        tabs={[
          { label: '全部', active: filter === 'all', onClick: () => setFilter('all'), badge: allItems.length },
          { label: '未读', active: filter === 'unread', onClick: () => setFilter('unread'), badge: unreadCount },
          { label: '任务', active: filter === 'task', onClick: () => setFilter('task') },
          { label: '@提及', active: filter === 'mention', onClick: () => setFilter('mention') },
        ]}
      />

      {isLoading ? (
        <Card padded={false}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} style={{ padding: '14px 20px', display: 'flex', gap: 14, alignItems: 'center', borderBottom: i === 4 ? 'none' : '1px solid var(--border-subtle)' }}>
              <Skeleton width={32} height={32} rounded="50%" />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Skeleton width="60%" />
                <Skeleton width="80%" />
              </div>
            </div>
          ))}
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState icon="bell" title="暂无通知" subtitle={filter === 'unread' ? '所有通知都已读' : '还没有任何通知'} />
        </Card>
      ) : (
        <Card padded={false}>
          {filtered.map((n, i) => {
            const cfg = n.linkType === 'library_share' ? { icon: 'send' as IconName, color: 'var(--info)' } : (ICON_MAP[n.type] ?? ICON_MAP.system)
            const border = i === filtered.length - 1 ? 'none' : '1px solid var(--border-subtle)'

            // 隔空投递：不做跳转链接，内联接受/拒绝按钮
            if (n.linkType === 'library_share') {
              return (
                <div key={n.id} style={{ display: 'flex', gap: 14, padding: '14px 20px', borderBottom: border, background: n.read ? 'transparent' : 'color-mix(in oklch, var(--primary-soft) 30%, transparent)' }}>
                  <div style={{ width: 32, height: 32, flexShrink: 0, borderRadius: '50%', background: `color-mix(in oklch, ${cfg.color} 12%, transparent)`, color: cfg.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={cfg.icon} size={15} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: n.read ? 400 : 500, color: 'var(--text)' }}>{n.title}</div>
                    {n.detail && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{n.detail}</div>}
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      <Button variant="primary" size="sm" icon="check" onClick={() => shareAction(n, 'accept')} disabled={actioning === n.id}>接受</Button>
                      <Button variant="secondary" size="sm" icon="x" onClick={() => shareAction(n, 'decline')} disabled={actioning === n.id}>拒绝</Button>
                      <span style={{ fontSize: 11, color: 'var(--text-subtle)', alignSelf: 'center' }}>{fmt(n.createdAt)}</span>
                    </div>
                  </div>
                  {!n.read && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--primary)', marginTop: 8, flexShrink: 0 }} />}
                </div>
              )
            }
            return (
              <a
                key={n.id}
                href={linkHref(n)}
                onClick={() => { if (!n.read) void markRead(n.id) }}
                style={{
                  display: 'flex',
                  gap: 14,
                  padding: '14px 20px',
                  borderBottom: i === filtered.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                  background: n.read ? 'transparent' : 'color-mix(in oklch, var(--primary-soft) 30%, transparent)',
                  textDecoration: 'none',
                  color: 'inherit',
                  transition: 'background 120ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-3)' }}
                onMouseLeave={(e) => { e.currentTarget.style.background = n.read ? 'transparent' : 'color-mix(in oklch, var(--primary-soft) 30%, transparent)' }}
              >
                <div style={{
                  width: 32, height: 32, flexShrink: 0,
                  borderRadius: '50%',
                  background: `color-mix(in oklch, ${cfg.color} 12%, transparent)`,
                  color: cfg.color,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <Icon name={cfg.icon} size={15} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: n.read ? 400 : 500, color: 'var(--text)' }}>{n.title}</div>
                  {n.detail && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{n.detail}</div>}
                  <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 6 }}>{fmt(n.createdAt)}</div>
                </div>
                {!n.read && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--primary)', marginTop: 8, flexShrink: 0 }} />}
              </a>
            )
          })}
        </Card>
      )}
    </div>
  )
}
