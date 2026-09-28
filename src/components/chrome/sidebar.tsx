'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useCallback, useEffect } from 'react'
import { useAuthStore } from '@/stores/auth-store'
import { Icon, type IconName } from '@/components/icons'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { ROLE_LABELS, SKILL_UI_META, getSkillEmoji, isHiddenAsComingSoon, getSkillBucket, orderBucketsByUsage, orderBucketsByRole, shouldCollapseSkillsByRole, skillBucketOrder, BUCKET_META } from '@/lib/ui-constants'
import useSWR from 'swr'
import { authFetcher } from '@/lib/client'
import type { SkillDefinition } from '@/types'
import { type SopDef } from '@/lib/sops-registry'

interface NavItem {
  kind?: 'group' | 'skills' | 'sops'
  href?: string
  label: string
  icon?: IconName
  adminOnly?: boolean
  comingSoon?: boolean
}

/* v2.11.0 — 财务功能入口：独立财务协作台（外部站点，新标签打开）。 */

const NAV: NavItem[] = [
  { kind: 'group', label: '工作台' },
  { href: '/dashboard', label: 'Dashboard', icon: 'home' },
  { kind: 'sops', label: 'SOPs', icon: 'workflow' },
  { kind: 'skills', label: 'Skills', icon: 'sparkles' },
  { href: '/tasks', label: '任务', icon: 'list-checks' },
  { href: '/notifications', label: '通知', icon: 'bell' },
  { kind: 'group', label: '管理', adminOnly: true },
  { href: '/admin/users', label: '用户管理', icon: 'users', adminOnly: true },
  { href: '/admin/skills', label: 'Skill 权限', icon: 'sparkles', adminOnly: true },
  { href: '/admin/queue', label: '任务队列', icon: 'cpu', adminOnly: true },
  { href: '/admin/audit', label: '审计日志', icon: 'archive', adminOnly: true },
  { href: '/admin/settings', label: '系统设置', icon: 'settings', adminOnly: true },
]

interface SidebarProps {
  collapsed: boolean
  /* v2.4.0 — only takes effect on mobile (≤768px); ignored on desktop where
     `collapsed` controls width. Drawer behavior is CSS-driven via .app-sidebar
     selector + data-mobile-open attribute. */
  mobileOpen?: boolean
  onToggle: () => void
}

const SKILLS_EXPAND_KEY = 'sidebar.skillsExpanded'
const SOPS_EXPAND_KEY = 'sidebar.sopsExpanded'

export function Sidebar({ collapsed, mobileOpen = false, onToggle }: SidebarProps) {
  const pathname = usePathname() ?? '/'
  const { user, isAdmin, logout } = useAuthStore()
  const role = user?.role ?? 'user'
  const roleMeta = ROLE_LABELS[role as keyof typeof ROLE_LABELS]

  /* skill / SOP 列表走已按可见性过滤的 /api/skills + /api/sops（与 topbar/命令面板共享 SWR 缓存）。
     非超管看不到「仅超管」的 item —— 左侧导航栏同样隐藏。 */
  const { data: skillsData } = useSWR<{ skills: SkillDefinition[] }>('/api/skills', authFetcher, { revalidateOnFocus: false })
  const skills = skillsData?.skills ?? []
  const { data: sopsData } = useSWR<{ sops: SopDef[] }>('/api/sops', authFetcher, { revalidateOnFocus: false })
  const sops = sopsData?.sops ?? []

  /* In-place expand for the Skills group (replaces the old hover flyout).
     Persist user preference so it stays open across page navigations. */
  const [skillsExpanded, setSkillsExpanded] = useState(true)
  const [sopsExpanded, setSopsExpanded] = useState(true)
  /* 读取收藏的 skill 集合，用于 sidebar 排序（收藏置顶）。
     与 /skills 页面共享同一个 localStorage key 'skillhub.favSkills'。
     pathname 变化时 re-read，让用户在 /skills 页面 toggle 收藏后侧边栏立即跟上。 */
  const [favs, setFavs] = useState<Set<string>>(new Set())
  /* v2.6.32 — 常用排序：每个 /skill/<name> 页面访问都 +1 到
     localStorage 'skillhub.skillUseCounts'。sidebar 按这个降序排，
     未用过的 skill 排末尾、字母序兜底。pathname 变化时 re-read 让用户
     在跑完任务后再看 sidebar 已经按新热度排了。 */
  const [useCounts, setUseCounts] = useState<Record<string, number>>({})
  useEffect(() => {
    try {
      const stored = localStorage.getItem(SKILLS_EXPAND_KEY)
      if (stored !== null) setSkillsExpanded(stored === '1')
      else setSkillsExpanded(!shouldCollapseSkillsByRole(user?.staffRole))  // v2.11.3 无偏好 → 岗位默认（财务岗折叠 Skills）
    } catch { /* ignore */ }
    try {
      const stored = localStorage.getItem(SOPS_EXPAND_KEY)
      if (stored !== null) setSopsExpanded(stored === '1')
    } catch { /* ignore */ }
  }, [user?.staffRole])
  useEffect(() => {
    try {
      const raw = localStorage.getItem('skillhub.favSkills')
      if (raw) setFavs(new Set(JSON.parse(raw)))
    } catch { /* ignore */ }
    try {
      const raw = localStorage.getItem('skillhub.skillUseCounts')
      if (raw) setUseCounts(JSON.parse(raw))
    } catch { /* ignore */ }
  }, [pathname])
  const toggleSkills = useCallback(() => {
    setSkillsExpanded((prev) => {
      const next = !prev
      try { localStorage.setItem(SKILLS_EXPAND_KEY, next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
  }, [])
  const toggleSops = useCallback(() => {
    setSopsExpanded((prev) => {
      const next = !prev
      try { localStorage.setItem(SOPS_EXPAND_KEY, next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
  }, [])

  const isActive = useCallback((href?: string) => {
    if (!href) return false
    return pathname === href || pathname.startsWith(href + '/')
  }, [pathname])

  const isSkillActive = pathname.startsWith('/skill')
  const isSopActive = pathname.startsWith('/sop')
  /* design_handoff_database 导航集成：计数徽标实时取各库条目数（单请求，低频刷新） */

  return (
    <aside
      className="app-sidebar"
      data-mobile-open={mobileOpen ? 'true' : 'false'}
      style={{
        position: 'fixed',
        left: 0, top: 0, bottom: 0,
        width: collapsed ? 'var(--sidebar-w-narrow)' : 'var(--sidebar-w)',
        background: 'var(--surface)',
        borderRight: '1px solid var(--border)',
        display: 'flex', flexDirection: 'column',
        transition: 'width 200ms, transform 220ms ease',
        zIndex: 50,
        overflow: 'hidden',
      }}
    >
      <div style={{ height: 'var(--topbar-h)', padding: '0 14px', display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid var(--border)' }}>
        <Link
          href="/dashboard"
          className="app-logo-badge"
          style={{
            width: 28, height: 28,
            borderRadius: 'var(--radius-sm)',
            background: 'linear-gradient(135deg, var(--primary), color-mix(in oklch, var(--primary) 60%, var(--accent-teal)))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#fff', flexShrink: 0,
            boxShadow: '0 1px 3px color-mix(in oklch, var(--primary) 50%, transparent)',
          }}
        >
          <Icon name="layers" size={15} strokeWidth={2.2} />
        </Link>
        {!collapsed && (
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em' }}>Skill Hub</div>
            <div
              title={`Skill Hub v${process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0'}`}
              style={{
                fontSize: 10.5,
                color: 'var(--primary)',
                fontWeight: 600,
                letterSpacing: '0.02em',
                fontFeatureSettings: '"tnum"',
              }}
            >v{process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0'}</div>
          </div>
        )}
      </div>

      <nav style={{ flex: 1, padding: '10px 8px', overflowY: 'auto', overflowX: 'hidden' }}>
        {NAV.filter(n => !n.adminOnly || isAdmin).map((n, i) => {
          if (n.kind === 'group') {
            if (collapsed) return <div key={i} style={{ height: 1, background: 'var(--border)', margin: '8px 4px' }} />
            return (
              <div key={i} style={{
                fontSize: 10.5, fontWeight: 600, color: 'var(--text-subtle)',
                textTransform: 'uppercase', letterSpacing: '0.06em',
                padding: '12px 10px 4px',
              }}>{n.label}</div>
            )
          }

          if (n.kind === 'sops') {
            if (collapsed) {
              return (
                <Link
                  key="sops-btn"
                  href="/sops"
                  title="SOPs"
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '8px 0',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 13,
                    color: isSopActive ? 'var(--primary)' : 'var(--text)',
                    background: isSopActive ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: isSopActive ? 500 : 400,
                    transition: 'background 100ms',
                    textDecoration: 'none',
                  }}
                  onMouseOver={(e) => {
                    if (!isSopActive) e.currentTarget.style.background = 'var(--surface-3)'
                  }}
                  onMouseOut={(e) => {
                    if (!isSopActive) e.currentTarget.style.background = 'transparent'
                  }}
                >
                  <Icon name={n.icon!} size={15} />
                </Link>
              )
            }
            return (
              <div key="sops-section">
                <button
                  type="button"
                  onClick={toggleSops}
                  style={{
                    width: '100%',
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '7px 10px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 13,
                    color: isSopActive ? 'var(--primary)' : 'var(--text)',
                    background: isSopActive ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: isSopActive ? 500 : 400,
                    transition: 'background 100ms',
                    position: 'relative',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSopActive) e.currentTarget.style.background = 'var(--surface-3)'
                  }}
                  onMouseLeave={(e) => {
                    if (!isSopActive) e.currentTarget.style.background = 'transparent'
                  }}
                >
                  {isSopActive && (
                    <span style={{ position: 'absolute', left: 0, top: 6, bottom: 6, width: 2, background: 'var(--primary)', borderRadius: 2 }} />
                  )}
                  <Icon name={n.icon!} size={15} />
                  <span style={{ flex: 1 }}>{n.label}</span>
                  <Icon
                    name="chevron-down"
                    size={12}
                    style={{
                      color: 'var(--text-subtle)',
                      transition: 'transform 150ms',
                      transform: sopsExpanded ? 'rotate(0deg)' : 'rotate(-90deg)',
                    }}
                  />
                </button>

                {sopsExpanded && (
                  <div style={{
                    marginTop: 2,
                    marginBottom: 2,
                    paddingLeft: 12,
                    borderLeft: '1px solid var(--border)',
                    marginLeft: 18,
                  }}>
                    <Link
                      href="/sops"
                      style={{
                        display: 'flex', alignItems: 'center', gap: 6,
                        padding: '5px 10px',
                        marginBottom: 4,
                        borderRadius: 'var(--radius-sm)',
                        fontSize: 12,
                        color: 'var(--primary)',
                        background: 'var(--primary-soft)',
                        textDecoration: 'none',
                        fontWeight: 600,
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; e.currentTarget.style.color = '#fff' }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--primary-soft)'; e.currentTarget.style.color = 'var(--primary)' }}
                    >
                      <Icon name="grid" size={11} />
                      <span>全部 SOPs</span>
                    </Link>
                    {sops.map((sop) => {
                      const sopHref = `/sop/${sop.name}`
                      const active = isActive(sopHref)
                      return (
                        <Link
                          key={sop.name}
                          href={sopHref}
                          style={{
                            display: 'flex', alignItems: 'center', gap: 8,
                            padding: '5px 10px',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: 12.5,
                            color: active ? 'var(--primary)' : 'var(--text-muted)',
                            background: active ? 'var(--primary-soft)' : 'transparent',
                            fontWeight: active ? 500 : 400,
                            transition: 'background 100ms',
                            textDecoration: 'none',
                          }}
                          onMouseEnter={(e) => {
                            if (!active) e.currentTarget.style.background = 'var(--surface-3)'
                          }}
                          onMouseLeave={(e) => {
                            if (!active) e.currentTarget.style.background = 'transparent'
                          }}
                        >
                          <span style={{ fontSize: 14, lineHeight: 1 }}>{sop.emoji}</span>
                          <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {sop.displayName}
                          </span>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          }

          if (n.kind === 'skills') {
            if (collapsed) {
              /* Icon-only mode: single click navigates to /skills, no expand */
              return (
                <Link
                  key="skills-btn"
                  href="/skills"
                  title="Skills"
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    padding: '8px 0',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 13,
                    color: isSkillActive ? 'var(--primary)' : 'var(--text)',
                    background: isSkillActive ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: isSkillActive ? 500 : 400,
                    transition: 'background 100ms',
                    textDecoration: 'none',
                  }}
                  onMouseOver={(e) => {
                    if (!isSkillActive) e.currentTarget.style.background = 'var(--surface-3)'
                  }}
                  onMouseOut={(e) => {
                    if (!isSkillActive) e.currentTarget.style.background = 'transparent'
                  }}
                >
                  <Icon name={n.icon!} size={15} />
                </Link>
              )
            }

            /* Expanded sidebar: row toggles in-place expand. Skills 子项内嵌渲染。 */
            return (
              <div key="skills-section">
                <button
                  type="button"
                  onClick={toggleSkills}
                  style={{
                    width: '100%',
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '7px 10px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 13,
                    color: isSkillActive ? 'var(--primary)' : 'var(--text)',
                    background: isSkillActive ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: isSkillActive ? 500 : 400,
                    transition: 'background 100ms',
                    position: 'relative',
                    textDecoration: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSkillActive) e.currentTarget.style.background = 'var(--surface-3)'
                  }}
                  onMouseLeave={(e) => {
                    if (!isSkillActive) e.currentTarget.style.background = 'transparent'
                  }}
                >
                  {isSkillActive && (
                    <span style={{ position: 'absolute', left: 0, top: 6, bottom: 6, width: 2, background: 'var(--primary)', borderRadius: 2 }} />
                  )}
                  <Icon name={n.icon!} size={15} />
                  <span style={{ flex: 1 }}>{n.label}</span>
                  <Icon
                    name="chevron-down"
                    size={12}
                    style={{
                      color: 'var(--text-subtle)',
                      transition: 'transform 150ms',
                      transform: skillsExpanded ? 'rotate(0deg)' : 'rotate(-90deg)',
                    }}
                  />
                </button>

                {skillsExpanded && (
                  <div style={{
                    marginTop: 2,
                    marginBottom: 2,
                    paddingLeft: 12,
                    borderLeft: '1px solid var(--border)',
                    marginLeft: 18,
                  }}>
                    {/* "全部 Skills" 链接放最顶部 — 客户希望最显眼，先入眼。 */}
                    <Link
                      href="/skills"
                      style={{
                        display: 'flex', alignItems: 'center', gap: 6,
                        padding: '5px 10px',
                        marginBottom: 4,
                        borderRadius: 'var(--radius-sm)',
                        fontSize: 12,
                        color: 'var(--primary)',
                        background: 'var(--primary-soft)',
                        textDecoration: 'none',
                        fontWeight: 600,
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary)'; e.currentTarget.style.color = '#fff' }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--primary-soft)'; e.currentTarget.style.color = 'var(--primary)' }}
                    >
                      <Icon name="grid" size={11} />
                      <span>全部 Skills</span>
                    </Link>
                    {/* 运营 / 开发 两版块（字样不凸出）。版块顺序按各自 skill 累计访问量排序（用得多的上移）。
                       版块内：收藏置顶 → 访问频次 → CEO 指定顺序（skillBucketOrder）兜底。 */}
                    {(() => {
                      const visible = skills.filter(s => !isHiddenAsComingSoon(s.name))
                      const within = (arr: SkillDefinition[]): SkillDefinition[] => arr.slice().sort((a, b) => {
                        const aFav = favs.has(a.name)
                        const bFav = favs.has(b.name)
                        if (aFav !== bFav) return aFav ? -1 : 1
                        const ac = useCounts[a.name] ?? 0
                        const bc = useCounts[b.name] ?? 0
                        if (ac !== bc) return bc - ac
                        return skillBucketOrder(a.name) - skillBucketOrder(b.name)
                      })
                      const renderLink = (skill: SkillDefinition) => {
                        const meta = SKILL_UI_META[skill.name]
                        const isFav = favs.has(skill.name)
                        const skillHref = `/skill/${skill.name}`
                        const active = isActive(skillHref)
                        return (
                          <Link
                            key={skill.name}
                            href={skillHref}
                            style={{
                              display: 'flex', alignItems: 'center', gap: 8,
                              padding: '5px 10px',
                              borderRadius: 'var(--radius-sm)',
                              fontSize: 12.5,
                              color: active ? 'var(--primary)' : 'var(--text-muted)',
                              background: active ? 'var(--primary-soft)' : 'transparent',
                              fontWeight: active ? 500 : 400,
                              transition: 'background 100ms',
                              textDecoration: 'none',
                            }}
                            onMouseEnter={(e) => {
                              if (!active) e.currentTarget.style.background = 'var(--surface-3)'
                            }}
                            onMouseLeave={(e) => {
                              if (!active) e.currentTarget.style.background = 'transparent'
                            }}
                          >
                            <span style={{ fontSize: 14, lineHeight: 1 }}>{getSkillEmoji(skill.name)}</span>
                            <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {skill.displayName}
                            </span>
                            {isFav && (
                              <Icon name="star" size={9} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                            )}
                            {!isFav && meta?.featured && (
                              <Icon name="star" size={9} style={{ color: 'var(--text-subtle)', flexShrink: 0 }} />
                            )}
                          </Link>
                        )
                      }
                      /* v2.11.3 — 有岗位 → 按岗位排版块（开发岗 dev 在前 / 运营岗 ops 在前）；无岗位回落用量排。 */
                      return (user?.staffRole ? orderBucketsByRole(user.staffRole) : orderBucketsByUsage((n) => useCounts[n] ?? 0)).map((bk) => {
                        const items = within(visible.filter((s) => getSkillBucket(s.name) === bk))
                        if (items.length === 0) return null
                        return (
                          <div key={bk}>
                            <div style={{
                              display: 'flex', alignItems: 'center', gap: 6,
                              padding: '8px 10px 3px',
                            }}>
                              <span style={{ width: 6, height: 6, borderRadius: 999, background: BUCKET_META[bk].accent, flexShrink: 0 }} />
                              <span style={{
                                fontSize: 10, fontWeight: 600, letterSpacing: '0.06em', color: 'var(--text-subtle)',
                              }}>{BUCKET_META[bk].label}</span>
                            </div>
                            {items.map(renderLink)}
                          </div>
                        )
                      })
                    })()}
                  </div>
                )}
              </div>
            )
          }

          const active = isActive(n.href)
          return (
            <Link
              key={n.href}
              href={n.href!}
              title={collapsed ? n.label : undefined}
              prefetch={!n.comingSoon}
              style={{
                display: 'flex', alignItems: 'center', gap: 10,
                padding: collapsed ? '8px 0' : '7px 10px',
                justifyContent: collapsed ? 'center' : 'flex-start',
                borderRadius: 'var(--radius-sm)',
                fontSize: 13,
                color: active ? 'var(--primary)' : n.comingSoon ? 'var(--text-subtle)' : 'var(--text)',
                background: active ? 'var(--primary-soft)' : 'transparent',
                fontWeight: active ? 500 : 400,
                transition: 'background 100ms',
                position: 'relative',
                textDecoration: 'none',
              }}
              onMouseEnter={(e) => {
                if (!active) e.currentTarget.style.background = 'var(--surface-3)'
              }}
              onMouseLeave={(e) => {
                if (!active) e.currentTarget.style.background = 'transparent'
              }}
            >
              {active && !collapsed && (
                <span style={{ position: 'absolute', left: 0, top: 6, bottom: 6, width: 2, background: 'var(--primary)', borderRadius: 2 }} />
              )}
              {n.icon && <Icon name={n.icon} size={15} />}
              {!collapsed && <span style={{ flex: 1 }}>{n.label}</span>}
              {!collapsed && n.comingSoon && <Badge color="neutral" size="sm">Soon</Badge>}
            </Link>
          )
        })}
      </nav>

      {/* 底部用户块 */}
      <div style={{ borderTop: '1px solid var(--border)', padding: 8 }}>
        {!collapsed ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 6, borderRadius: 'var(--radius-sm)' }}>
            <Avatar user={{ username: user?.username }} size={28} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.username ?? '...'}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{roleMeta?.label ?? ''}</div>
            </div>
            <button
              type="button"
              title="退出登录"
              onClick={logout}
              style={{ width: 24, height: 24, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', borderRadius: 'var(--radius-xs)', cursor: 'pointer', border: 'none', background: 'transparent' }}
            >
              <Icon name="log-out" size={13} />
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <Avatar user={{ username: user?.username }} size={28} />
          </div>
        )}
        <button
          onClick={onToggle}
          type="button"
          style={{
            width: '100%', marginTop: 6,
            padding: '6px 8px', fontSize: 11,
            color: 'var(--text-subtle)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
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
    </aside>
  )
}
