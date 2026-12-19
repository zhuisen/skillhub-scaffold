'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { Icon } from '@/components/icons'
import { Avatar } from '@/components/ui/avatar'
import { Button, IconButton } from '@/components/ui/button'
import { Dropdown } from '@/components/ui/overlay'
import { WorkspaceTabs } from '@/components/chrome/workspace-tabs'
import { useAuthStore } from '@/stores/auth-store'
import { useTheme } from '@/components/theme-provider'
import { authFetcher } from '@/lib/client'
import type { DataSourceStatus } from '@/types'

const MIN_SPIN_MS = 450

interface TopbarProps {
  onCommand: () => void
  onNotifications: () => void
  onMobileMenu?: () => void
}

export function Topbar({ onCommand, onNotifications, onMobileMenu }: TopbarProps) {
  const router = useRouter()
  const { user, switchRole } = useAuthStore()
  const { theme, toggle: toggleTheme } = useTheme()
  const { mutate } = useSWRConfig()
  const [refreshing, setRefreshing] = useState(false)
  const busy = useRef(false)

  const { data: notif } = useSWR<{ unreadCount: number }>('/api/notifications', authFetcher, { revalidateOnFocus: false })
  const { data: ds } = useSWR<DataSourceStatus>('/api/data-source/status', authFetcher, { revalidateOnFocus: false })

  const refresh = useCallback(() => {
    if (busy.current) return
    busy.current = true
    setRefreshing(true)
    const started = performance.now()
    void (async () => {
      try {
        await mutate(() => true)
      } catch {
        /* per-page error handling */
      } finally {
        const rest = MIN_SPIN_MS - (performance.now() - started)
        if (rest > 0) await new Promise((r) => setTimeout(r, rest))
        busy.current = false
        setRefreshing(false)
      }
    })()
  }, [mutate])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault()
        refresh()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [refresh])

  const liveConnected = Boolean(ds?.mode === 'skillhub-api' && ds?.configured)
  const unread = notif?.unreadCount ?? 0

  return (
    <div
      className="app-topbar"
      style={{
        height: 'var(--topbar-h)',
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        borderBottom: '1px solid var(--border)',
        background: 'color-mix(in oklch, var(--surface) 80%, transparent)',
        backdropFilter: 'saturate(140%) blur(8px)',
        position: 'sticky',
        top: 0,
        zIndex: 30,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
        {onMobileMenu && (
          <button
            type="button"
            onClick={onMobileMenu}
            className="app-mobile-hamburger"
            aria-label="打开导航菜单"
            style={{
              width: 36,
              height: 32,
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-muted)',
              flexShrink: 0,
            }}
          >
            <Icon name="menu" size={16} />
          </button>
        )}
        <WorkspaceTabs />
      </div>

      <div className="app-topbar-right" style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}>
        <button
          onClick={onCommand}
          type="button"
          className="app-topbar-search"
          aria-label="搜索命令面板"
          style={{
            width: 'clamp(168px, 18vw, 260px)',
            height: 32,
            marginRight: 2,
            padding: '0 10px',
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            color: 'var(--text-subtle)',
            fontSize: 12.5,
          }}
        >
          <Icon name="search" size={14} />
          <span style={{ flex: 1, minWidth: 0, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            搜索 Skill / 任务 / 记录…
          </span>
          <span
            className="mono app-topbar-kbd"
            style={{
              fontSize: 10.5,
              padding: '2px 5px',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 3,
              color: 'var(--text-muted)',
              whiteSpace: 'nowrap',
              flex: 'none',
            }}
          >
            ⌘ K
          </span>
        </button>

        <Button variant="secondary" size="sm" aria-label="刷新（R）" aria-busy={refreshing} onClick={refresh}>
          <Icon name="refresh" size={14} className={refreshing ? 'spin' : undefined} />
          <span className="app-topbar-label">刷新</span>
        </Button>

        <div className="app-topbar-theme" style={{ width: 1, height: 18, background: 'var(--border)', margin: '0 4px' }} />

        <span className="app-topbar-theme" style={{ display: 'inline-flex' }}>
          <IconButton icon={theme === 'dark' ? 'sun' : 'moon'} tooltip="切换主题" onClick={toggleTheme} />
        </span>

        <button
          onClick={onNotifications}
          type="button"
          aria-label="通知"
          style={{
            width: 32,
            height: 32,
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-muted)',
            borderRadius: 'var(--radius-sm)',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-3)' }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
        >
          <Icon name="bell" size={16} />
          {unread > 0 && (
            <span
              style={{
                position: 'absolute',
                top: 5,
                right: 6,
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: 'var(--danger)',
              }}
            />
          )}
        </button>

        <Dropdown
          align="right"
          trigger={
            <button
              type="button"
              aria-label="工作台菜单"
              style={{ width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-sm)' }}
            >
              <Avatar user={user} size={26} />
            </button>
          }
          items={[
            { label: `${user?.name?.trim() || user?.username} · ${liveConnected ? 'Live API' : 'Mock'}`, icon: 'user', disabled: true },
            { divider: true },
            { label: '个人资料与同步设备', icon: 'user', onClick: () => router.push('/profile') },
            { label: '系统设置', icon: 'settings', onClick: () => router.push('/settings') },
            { label: 'API 数据浏览器', icon: 'database', onClick: () => router.push('/explorer') },
            { divider: true },
            { label: '切为管理员视图', icon: 'crown', onClick: () => { void switchRole('admin') } },
            { label: '切为成员视图', icon: 'user', onClick: () => { void switchRole('member') } },
          ]}
        />
      </div>
    </div>
  )
}
