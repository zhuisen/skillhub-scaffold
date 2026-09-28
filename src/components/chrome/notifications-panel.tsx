'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Drawer } from '@/components/ui/overlay'
import { EmptyState, Skeleton } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/icons'
import { authFetcher, authHeaders } from '@/lib/client'
import { fmt } from '@/lib/format'
import type { Notification, NotificationType } from '@/types'

interface Props {
  open: boolean
  onClose: () => void
}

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

export function NotificationsPanel({ open, onClose }: Props) {
  const router = useRouter()
  const { data, isLoading, mutate } = useSWR<NotificationsResponse>(
    open ? '/api/notifications' : null,
    authFetcher,
  )

  const items = data?.notifications ?? []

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

  const handleClick = useCallback((n: Notification) => {
    if (!n.read) void markRead(n.id)
    const href = linkHref(n)
    if (href !== '#') router.push(href)
    onClose()
  }, [markRead, router, onClose])

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="通知中心"
      width={400}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={markAllRead}>全部标为已读</Button>
          <Button size="sm" variant="secondary" disabled>设置</Button>
        </>
      }
    >
      {isLoading ? (
        <div>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} style={{ padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'center', borderBottom: '1px solid var(--border-subtle)' }}>
              <Skeleton width={30} height={30} rounded="50%" />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                <Skeleton width="55%" />
                <Skeleton width="75%" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon="bell" title="暂无通知" subtitle="任务状态变更、@提及、配额预警等都会出现在这里" />
      ) : (
        <div>
          {items.map((n) => {
            const cfg = ICON_MAP[n.type] ?? ICON_MAP.system
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => handleClick(n)}
                style={{
                  display: 'flex',
                  gap: 10,
                  padding: '12px 16px',
                  width: '100%',
                  textAlign: 'left',
                  borderBottom: '1px solid var(--border-subtle)',
                  background: n.read ? 'transparent' : 'color-mix(in oklch, var(--primary-soft) 30%, transparent)',
                  color: 'inherit',
                  border: 'none',
                  borderBottomWidth: 1,
                  borderBottomStyle: 'solid',
                  borderBottomColor: 'var(--border-subtle)',
                  cursor: 'pointer',
                  transition: 'background 120ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-3)' }}
                onMouseLeave={(e) => { e.currentTarget.style.background = n.read ? 'transparent' : 'color-mix(in oklch, var(--primary-soft) 30%, transparent)' }}
              >
                <div style={{
                  width: 30, height: 30, flexShrink: 0,
                  borderRadius: '50%',
                  background: `color-mix(in oklch, ${cfg.color} 12%, transparent)`,
                  color: cfg.color,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <Icon name={cfg.icon} size={14} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: n.read ? 400 : 500, color: 'var(--text)' }}>
                    {n.title}
                    {!n.read && <span style={{ display: 'inline-block', width: 6, height: 6, marginLeft: 6, background: 'var(--primary)', borderRadius: '50%' }} />}
                  </div>
                  {n.detail && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.5 }}>{n.detail}</div>}
                  <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>{fmt(n.createdAt)}</div>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </Drawer>
  )
}
