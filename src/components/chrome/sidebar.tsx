'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState, type CSSProperties } from 'react'
import useSWR from 'swr'
import { Icon, type IconName } from '@/components/icons'
import { Avatar } from '@/components/ui/avatar'
import { Dropdown } from '@/components/ui/overlay'
import { SideEdge, SideLine, sideTransition, type SideResize } from '@/components/ui/side-resize'
import { useAuthStore } from '@/stores/auth-store'
import { authFetcher } from '@/lib/client'
import { getSkillEmoji } from '@/lib/ui-constants'
import type { DataSourceStatus, SkillDefinition } from '@/types'

interface SidebarProps {
  collapsed: boolean
  side: SideResize
  mobileOpen?: boolean
  onToggle: () => void
  onCloseMobile?: () => void
}

const SIDEBAR_CSS = `
.app-sidebar-in{height:100%;display:flex;flex-direction:column;flex:none}
.app-sidebar-edge{position:fixed;z-index:51}
.app-nav-sub{margin:2px 6px 6px;padding:3px;border-radius:var(--radius-sm);background:var(--surface-2);display:flex;flex-direction:column;gap:2px}
@media (max-width: 768px){.app-sidebar-in{width:100% !important}.app-sidebar-edge{display:none}}
`

interface SimpleNavItem {
  href: string
  label: string
  icon: IconName
}

const ADMIN_NAV: SimpleNavItem[] = [
  { href: '/admin/users', label: '用户管理', icon: 'users' },
  { href: '/admin/skills', label: 'Skill 权限', icon: 'key' },
  { href: '/admin/queue', label: '任务队列', icon: 'cpu' },
  { href: '/admin/audit', label: '审计日志', icon: 'archive' },
]

export function Sidebar({ collapsed, side, mobileOpen = false, onToggle, onCloseMobile }: SidebarProps) {
  const pathname = usePathname() ?? '/'
  const router = useRouter()
  const { user, isAdmin, switchRole } = useAuthStore()
  const [sopsOpen, setSopsOpen] = useState(true)
  const [skillsOpen, setSkillsOpen] = useState(false)

  const { data: ds } = useSWR<DataSourceStatus>('/api/data-source/status', authFetcher, { revalidateOnFocus: false })
  const { data: skillsData } = useSWR<{ skills: SkillDefinition[] }>('/api/skills', authFetcher, { revalidateOnFocus: false })
  const { data: wbSummary } = useSWR<{ total?: number; source?: string }>('/api/workbench/records?page=1&size=10', authFetcher, { revalidateOnFocus: false })
  const skills = skillsData?.skills ?? []

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`)
  const isSopGroupActive = pathname === '/sops' || pathname.startsWith('/workbench')
  const isSkillGroupActive = pathname === '/skills' || pathname.startsWith('/skill/')
  const liveConnected = Boolean(ds?.mode === 'skillhub-api' && ds?.configured)
  const recordTotal = wbSummary?.total ?? null

  const innerW = collapsed ? side.width : Math.max(side.width, side.spec.min)

  const itemStyle = (active: boolean): CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: collapsed ? '8px 0' : '7px 10px',
    justifyContent: collapsed ? 'center' : 'flex-start',
    borderRadius: 'var(--radius-sm)',
    fontSize: 13,
    color: active ? 'var(--primary)' : 'var(--text)',
    background: active ? 'var(--primary-soft)' : 'transparent',
    fontWeight: active ? 500 : 400,
    transition: 'background 100ms',
    position: 'relative',
    textDecoration: 'none',
    whiteSpace: 'nowrap',
  })

  const renderLink = (item: SimpleNavItem, badgeText?: string) => {
    const active = isActive(item.href)
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onCloseMobile}
        aria-label={collapsed ? item.label : undefined}
        style={itemStyle(active)}
        onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = 'var(--surface-3)' }}
        onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = 'transparent' }}
      >
        {active && !collapsed && (
          <span style={{ position: 'absolute', left: 0, top: 6, bottom: 6, width: 2, background: 'var(--primary)', borderRadius: 2 }} />
        )}
        <Icon name={item.icon} size={15} />
        {!collapsed && <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>}
        {!collapsed && badgeText && (
          <span className="mono" style={{ fontSize: 11, color: active ? 'var(--primary)' : 'var(--text-subtle)', fontVariantNumeric: 'tabular-nums' }}>
            {badgeText}
          </span>
        )}
      </Link>
    )
  }

  return (
    <>
      <style>{SIDEBAR_CSS}</style>
      <aside
        className="app-sidebar"
        data-mobile-open={mobileOpen ? 'true' : 'false'}
        data-side-w={Math.round(side.width)}
        data-side-collapsed={side.collapsed ? '' : undefined}
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          bottom: 0,
          width: side.width,
          background: 'var(--surface)',
          borderRight: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          transition: [sideTransition(side, 'width'), 'transform 220ms ease'].filter(Boolean).join(', '),
          zIndex: 50,
          overflow: 'hidden',
        }}
      >
        <div className="app-sidebar-in" style={{ width: innerW, opacity: collapsed ? 1 : side.alpha }}>
          {/* Brand Header (matches SkillHub v3.9.80 1:1) */}
          <div style={{ height: 'var(--topbar-h)', padding: '0 14px', display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
            <Link
              href="/workbench"
              onClick={onCloseMobile}
              className="app-logo-badge"
              style={{
                width: 28,
                height: 28,
                borderRadius: 'var(--radius-sm)',
                background: 'linear-gradient(135deg, var(--primary), color-mix(in oklch, var(--primary) 60%, var(--accent-teal)))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
                flexShrink: 0,
                boxShadow: '0 1px 3px color-mix(in oklch, var(--primary) 50%, transparent)',
              }}
            >
              <Icon name="layers" size={15} strokeWidth={2.2} />
            </Link>
            {!collapsed && (
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.2 }}>Skill Hub</div>
                <div
                  style={{
                    fontSize: 10.5,
                    color: 'var(--primary)',
                    fontWeight: 600,
                    letterSpacing: '0.02em',
                    fontFeatureSettings: '"tnum"',
                    lineHeight: 1.25,
                  }}
                >
                  v{process.env.NEXT_PUBLIC_APP_VERSION ?? '3.9.80'}
                </div>
              </div>
            )}
          </div>

          {/* Main Navigation */}
          <nav style={{ flex: 1, padding: '10px 8px', overflowY: 'auto', overflowX: 'hidden' }}>
            {!collapsed && (
              <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-subtle)', letterSpacing: '0.06em', padding: '4px 10px 6px' }}>
                工作台
              </div>
            )}

            {renderLink({ href: '/dashboard', label: 'Dashboard', icon: 'home' })}

            {/* SOPs collapsible group (exact v3.9.80 .app-nav-sub style) */}
            <button
              type="button"
              onClick={() => (collapsed ? router.push('/workbench') : setSopsOpen((o) => !o))}
              style={{ ...itemStyle(isSopGroupActive), width: '100%' }}
              onMouseEnter={(e) => { if (!isSopGroupActive) e.currentTarget.style.background = 'var(--surface-3)' }}
              onMouseLeave={(e) => { if (!isSopGroupActive) e.currentTarget.style.background = 'transparent' }}
            >
              <Icon name="workflow" size={15} />
              {!collapsed && (
                <>
                  <span style={{ flex: 1, textAlign: 'left' }}>SOPs</span>
                  <Icon
                    name="chevron-down"
                    size={13}
                    style={{
                      color: 'var(--text-subtle)',
                      transform: sopsOpen ? 'none' : 'rotate(-90deg)',
                      transition: 'transform 150ms',
                    }}
                  />
                </>
              )}
            </button>
            {!collapsed && sopsOpen && (
              <div className="app-nav-sub">
                <Link
                  href="/sops"
                  onClick={onCloseMobile}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12.5,
                    color: pathname === '/sops' ? 'var(--primary)' : 'var(--text-muted)',
                    background: pathname === '/sops' ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: pathname === '/sops' ? 600 : 400,
                  }}
                >
                  <Icon name="grid" size={13} />
                  <span style={{ flex: 1 }}>全部 SOPs</span>
                </Link>
                <Link
                  href="/workbench"
                  onClick={onCloseMobile}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12.5,
                    color: pathname.startsWith('/workbench') ? 'var(--primary)' : 'var(--text)',
                    background: pathname.startsWith('/workbench') ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: pathname.startsWith('/workbench') ? 600 : 400,
                    boxShadow: pathname.startsWith('/workbench') ? 'inset 0 0 0 1px var(--primary)' : undefined,
                  }}
                >
                  <Icon name="layers" size={13} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>记录工作台</span>
                  {recordTotal !== null && (
                    <span className="mono" style={{ fontSize: 11, color: pathname.startsWith('/workbench') ? 'var(--primary)' : 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                      {recordTotal}
                    </span>
                  )}
                </Link>
              </div>
            )}

            {/* Skills collapsible group */}
            <button
              type="button"
              onClick={() => (collapsed ? router.push('/skills') : setSkillsOpen((o) => !o))}
              style={{ ...itemStyle(isSkillGroupActive), width: '100%' }}
              onMouseEnter={(e) => { if (!isSkillGroupActive) e.currentTarget.style.background = 'var(--surface-3)' }}
              onMouseLeave={(e) => { if (!isSkillGroupActive) e.currentTarget.style.background = 'transparent' }}
            >
              <Icon name="grid" size={15} />
              {!collapsed && (
                <>
                  <span style={{ flex: 1, textAlign: 'left' }}>Skills</span>
                  <Icon
                    name="chevron-down"
                    size={13}
                    style={{
                      color: 'var(--text-subtle)',
                      transform: skillsOpen ? 'none' : 'rotate(-90deg)',
                      transition: 'transform 150ms',
                    }}
                  />
                </>
              )}
            </button>
            {!collapsed && skillsOpen && (
              <div className="app-nav-sub">
                <Link
                  href="/skills"
                  onClick={onCloseMobile}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12.5,
                    color: pathname === '/skills' ? 'var(--primary)' : 'var(--text-muted)',
                    background: pathname === '/skills' ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: pathname === '/skills' ? 600 : 400,
                  }}
                >
                  <Icon name="grid" size={13} />
                  <span>全部 Skills</span>
                </Link>
                {skills.slice(0, 8).map((s) => {
                  const href = `/skill/${s.name}`
                  const on = pathname === href
                  return (
                    <Link
                      key={s.name}
                      href={href}
                      onClick={onCloseMobile}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 10px',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: 12.5,
                        color: on ? 'var(--primary)' : 'var(--text)',
                        background: on ? 'var(--primary-soft)' : 'transparent',
                        fontWeight: on ? 600 : 400,
                      }}
                    >
                      <span style={{ fontSize: 13, lineHeight: 1 }}>{getSkillEmoji(s.name)}</span>
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.displayName}</span>
                    </Link>
                  )
                })}
              </div>
            )}

            {renderLink({ href: '/tasks', label: '任务', icon: 'list-checks' })}
            {renderLink({ href: '/explorer', label: 'API 数据浏览器', icon: 'database' }, liveConnected ? 'API' : 'Mock')}
            {renderLink({ href: '/notifications', label: '通知', icon: 'bell' })}

            {isAdmin && (
              <>
                {!collapsed && (
                  <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-subtle)', letterSpacing: '0.06em', padding: '14px 10px 6px' }}>
                    管理
                  </div>
                )}
                {ADMIN_NAV.map((item) => renderLink(item))}
              </>
            )}

            {!collapsed && (
              <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-subtle)', letterSpacing: '0.06em', padding: '14px 10px 6px' }}>
                我的
              </div>
            )}
            {renderLink({ href: '/settings', label: '系统设置', icon: 'settings' })}
          </nav>

          {/* Bottom User Block + Collapse Toggle (exact SkillHub v3.9.80 footer) */}
          <div style={{ borderTop: '1px solid var(--border)', padding: 8, flexShrink: 0 }}>
            <Dropdown
              align="left"
              block
              trigger={
                !collapsed ? (
                  <button
                    type="button"
                    className="nav-user"
                    aria-label="工作台身份菜单"
                    style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: 6, borderRadius: 'var(--radius-sm)', textAlign: 'left', cursor: 'pointer' }}
                  >
                    <Avatar user={user} size={28} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {user?.name?.trim() || user?.username || '本地工作台'}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {user?.role === 'admin' ? '超级管理员' : '成员'}
                      </div>
                    </div>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: liveConnected ? 'var(--success)' : 'var(--neutral)',
                        flexShrink: 0,
                      }}
                    />
                    <Icon name="chevron-up" size={13} style={{ color: 'var(--text-subtle)' }} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="nav-user"
                    aria-label="工作台身份菜单"
                    style={{ width: '100%', display: 'flex', justifyContent: 'center', padding: 4, borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}
                  >
                    <Avatar user={user} size={28} />
                  </button>
                )
              }
              items={[
                { label: liveConnected ? '已接 SkillHub API（只读）' : '离线 Mock 模式', icon: 'database', disabled: true },
                { divider: true },
                { label: '个人资料与同步设备', icon: 'user', onClick: () => router.push('/profile') },
                { label: '系统设置', icon: 'settings', onClick: () => router.push('/settings') },
                { divider: true },
                { label: '切为超级管理员视图', icon: 'crown', onClick: () => { void switchRole('admin') } },
                { label: '切为普通成员视图', icon: 'user', onClick: () => { void switchRole('member') } },
              ]}
            />
            <button
              onClick={onToggle}
              type="button"
              aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
              style={{
                width: '100%',
                marginTop: 6,
                padding: '6px 8px',
                fontSize: 11,
                color: 'var(--text-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                borderRadius: 'var(--radius-xs)',
                cursor: 'pointer',
                border: 'none',
                background: 'transparent',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-3)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
            >
              <Icon name={collapsed ? 'chevron-right' : 'chevron-left'} size={12} />
              {!collapsed && <span>收起侧边栏</span>}
            </button>
          </div>
        </div>
      </aside>
      <SideLine s={side} style={{ position: 'fixed', zIndex: 51, left: side.spec.min - 1 }} />
      <SideEdge s={side} className="app-sidebar-edge" label="拖动调整导航栏宽度，双击复位" style={{ left: side.width - 5 }} />
    </>
  )
}
