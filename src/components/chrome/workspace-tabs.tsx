'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Icon, type IconName } from '@/components/icons'
import { Dropdown } from '@/components/ui/overlay'
import { readLocalUiPrefs, saveUiPrefs } from '@/lib/ui-prefs-client'

interface WorkspaceTab {
  path: string
  label: string
}

const ROUTE_META: Array<{ match: (p: string) => boolean; label: (p: string) => string; icon?: IconName; emoji?: string }> = [
  { match: (p) => p === '/dashboard', label: () => 'Dashboard', icon: 'home' },
  { match: (p) => p === '/workbench', label: () => '记录工作台', icon: 'layers' },
  { match: (p) => p === '/skills', label: () => 'Skills', icon: 'grid' },
  { match: (p) => p.startsWith('/skill/'), label: (p) => decodeURIComponent(p.slice(7)), icon: 'zap' },
  { match: (p) => p === '/sops', label: () => 'SOPs', icon: 'workflow' },
  { match: (p) => p === '/tasks', label: () => '任务', icon: 'list-checks' },
  { match: (p) => p.startsWith('/tasks/'), label: (p) => `任务 ${p.slice(7, 17)}`, icon: 'activity' },
  { match: (p) => p === '/explorer', label: () => 'API 数据浏览器', icon: 'database' },
  { match: (p) => p === '/notifications', label: () => '通知', icon: 'bell' },
  { match: (p) => p === '/profile', label: () => '个人资料', icon: 'user' },
  { match: (p) => p === '/settings', label: () => '系统设置', icon: 'settings' },
  { match: (p) => p === '/admin/users', label: () => '用户管理', icon: 'users' },
  { match: (p) => p === '/admin/skills', label: () => 'Skill 权限', icon: 'key' },
  { match: (p) => p === '/admin/queue', label: () => '任务队列', icon: 'cpu' },
  { match: (p) => p === '/admin/audit', label: () => '审计日志', icon: 'archive' },
]

function metaOf(path: string): { label: string; icon?: IconName; emoji?: string } {
  const hit = ROUTE_META.find((r) => r.match(path))
  return hit ? { label: hit.label(path), icon: hit.icon, emoji: hit.emoji } : { label: path, icon: 'file' }
}

const HOME_PATH = '/dashboard'
const DEFAULT_TABS: WorkspaceTab[] = [
  { path: '/dashboard', label: 'Dashboard' },
  { path: '/workbench', label: '记录工作台' },
  { path: '/tasks', label: '任务' },
  { path: '/explorer', label: 'API 数据浏览器' },
]

const MAX_VISIBLE = 7

export function WorkspaceTabs() {
  const pathname = usePathname()
  const router = useRouter()
  const [tabs, setTabs] = useState<WorkspaceTab[]>(DEFAULT_TABS)

  useEffect(() => {
    const saved = readLocalUiPrefs().tabs
    if (Array.isArray(saved) && saved.length > 0) {
      const hasHome = saved.some((t) => t.path === HOME_PATH)
      const list = saved.map((t) => ({ path: t.path, label: metaOf(t.path).label }))
      setTabs(hasHome ? list : [{ path: HOME_PATH, label: 'Dashboard' }, ...list])
    }
  }, [])

  useEffect(() => {
    if (!pathname || pathname === '/') return
    setTabs((prev) => {
      if (prev.some((t) => t.path === pathname)) return prev
      const next = [...prev, { path: pathname, label: metaOf(pathname).label }].slice(-14)
      saveUiPrefs({ tabs: next })
      return next
    })
  }, [pathname])

  const closeTab = (path: string) => {
    if (path === HOME_PATH) return
    setTabs((prev) => {
      const next = prev.filter((t) => t.path !== path)
      const safe = next.length > 0 ? next : [{ path: HOME_PATH, label: 'Dashboard' }]
      saveUiPrefs({ tabs: safe })
      if (pathname === path) router.push(safe[safe.length - 1].path)
      return safe
    })
  }

  const { visible, overflow } = useMemo(() => {
    if (tabs.length <= MAX_VISIBLE) return { visible: tabs, overflow: [] as WorkspaceTab[] }
    const activeIdx = tabs.findIndex((t) => t.path === pathname)
    if (activeIdx >= MAX_VISIBLE) {
      const head = tabs.slice(0, MAX_VISIBLE - 1)
      const active = tabs[activeIdx]
      const rest = tabs.filter((_, i) => i >= MAX_VISIBLE - 1 && i !== activeIdx)
      return { visible: [...head, active], overflow: rest }
    }
    return { visible: tabs.slice(0, MAX_VISIBLE), overflow: tabs.slice(MAX_VISIBLE) }
  }, [tabs, pathname])

  return (
    <div className="app-topbar-tabs" role="tablist" aria-label="已打开的版块">
      {visible.map((tab) => {
        const active = pathname === tab.path
        const m = metaOf(tab.path)
        const canClose = tab.path !== HOME_PATH
        return (
          <div
            key={tab.path}
            role="tab"
            aria-selected={active}
            className={`app-tab${active ? ' is-on' : ''}`}
            onMouseDown={(e) => {
              if (e.button === 1 && canClose) {
                e.preventDefault()
                closeTab(tab.path)
              }
            }}
          >
            <Link href={tab.path} className="app-tab-label">
              {m.emoji ? (
                <span className="app-tab-emoji">{m.emoji}</span>
              ) : m.icon ? (
                <span className="app-tab-ico"><Icon name={m.icon} size={13} /></span>
              ) : null}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{tab.label}</span>
            </Link>
            {canClose && (
              <button
                type="button"
                className="app-tab-x"
                aria-label={`关闭 ${tab.label}`}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  closeTab(tab.path)
                }}
              >
                <Icon name="x" size={11} />
              </button>
            )}
          </div>
        )
      })}
      {overflow.length > 0 && (
        <Dropdown
          align="left"
          search="筛选标签"
          trigger={
            <button type="button" className="app-tab-more">
              <span>更多 {overflow.length}</span>
              <Icon name="chevron-down" size={12} />
            </button>
          }
          items={overflow.map((t) => ({
            label: t.label,
            icon: metaOf(t.path).icon,
            filterText: `${t.label} ${t.path}`,
            onClick: () => router.push(t.path),
          }))}
        />
      )}
    </div>
  )
}
