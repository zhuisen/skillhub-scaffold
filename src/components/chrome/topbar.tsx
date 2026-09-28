'use client'

import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Icon } from '@/components/icons'
import { Avatar } from '@/components/ui/avatar'
import { Button, IconButton } from '@/components/ui/button'
import { Dropdown } from '@/components/ui/overlay'
import { useAuthStore } from '@/stores/auth-store'
import { useTheme } from '@/components/theme-provider'
import { authFetcher } from '@/lib/client'
import { getSkillMeta, isHiddenAsComingSoon } from '@/lib/ui-constants'
import type { SkillDefinition } from '@/types'

interface TopbarProps {
  onCommand: () => void
  onNotifications: () => void
  /* v2.4.0 — fired by the hamburger button (visible only ≤768px). */
  onMobileMenu?: () => void
}

export function Topbar({ onCommand, onNotifications, onMobileMenu }: TopbarProps) {
  const router = useRouter()
  const { user, logout } = useAuthStore()
  const { theme, toggle: toggleTheme } = useTheme()

  const { data: skillsData } = useSWR<{ skills: SkillDefinition[] }>('/api/skills', authFetcher, { revalidateOnFocus: false })
  const skills = skillsData?.skills ?? []

  const newTaskItems = [
    ...skills
      .filter(s => s.type === 'async' && !isHiddenAsComingSoon(s.name))
      .slice(0, 6)
      .map(s => ({
        label: s.displayName,
        icon: getSkillMeta(s.name).icon,
        onClick: () => router.push(`/skill/${s.name}`),
      })),
    { divider: true as const },
    { label: '查看全部 Skills', icon: 'grid' as const, onClick: () => router.push('/skills') },
  ]

  return (
    <div className="app-topbar" style={{
      height: 'var(--topbar-h)',
      padding: '0 24px',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      gap: 8,
      borderBottom: '1px solid var(--border)',
      background: 'color-mix(in oklch, var(--surface) 80%, transparent)',
      backdropFilter: 'saturate(140%) blur(8px)',
      position: 'sticky', top: 0, zIndex: 30,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
        {onMobileMenu && (
          <button
            type="button"
            onClick={onMobileMenu}
            className="app-mobile-hamburger"
            aria-label="打开导航菜单"
            style={{
              width: 36, height: 32,
              alignItems: 'center', justifyContent: 'center',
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
        <button
          onClick={onCommand}
          type="button"
          className="app-topbar-search"
          style={{
            width: 320, maxWidth: '40vw', height: 32,
            padding: '0 10px',
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            display: 'flex', alignItems: 'center', gap: 8,
            color: 'var(--text-subtle)', fontSize: 12.5,
          }}
        >
          <Icon name="search" size={14} />
          <span style={{ flex: 1, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>搜索 Skill / 任务...</span>
          <span className="mono" style={{ fontSize: 10.5, padding: '2px 5px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 3, color: 'var(--text-muted)' }}>⌘ K</span>
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <Dropdown
          align="right"
          trigger={<Button icon="plus" variant="primary" size="sm">新建任务</Button>}
          items={newTaskItems}
        />
        <div style={{ width: 1, height: 18, background: 'var(--border)', margin: '0 6px' }} />
        <IconButton icon={theme === 'dark' ? 'sun' : 'moon'} tooltip="切换主题" onClick={toggleTheme} />
        <button
          onClick={onNotifications}
          type="button"
          style={{
            width: 32, height: 32, position: 'relative',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--text-muted)',
            borderRadius: 'var(--radius-sm)',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-3)' }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
        >
          <Icon name="bell" size={16} />
        </button>
        {/* ⚠ 此头像下拉被 finance-collab (skillhub-finance/finance-collab/src/App.jsx) 复刻，改动需两边手动对齐 */}
        <Dropdown
          align="right"
          trigger={
            <button
              type="button"
              style={{ width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-sm)' }}
            >
              <Avatar
                user={{
                  username: user?.username,
                  name: user?.name?.trim() || undefined,
                  avatarUrl: user?.avatarUrl,
                }}
                size={26}
              />
            </button>
          }
          items={[
            { label: user?.name?.trim() || user?.username || '未登录', icon: 'user', disabled: true },
            { divider: true },
            { label: '个人资料', icon: 'user', onClick: () => router.push('/profile') },
            { divider: true },
            { label: '文档', icon: 'file-text', onClick: () => window.open('https://github.com/zhuisen/skillhub-scaffold#readme', '_blank', 'noopener') },
            { label: '反馈', icon: 'message-square', onClick: () => window.open('https://github.com/zhuisen/skillhub-scaffold/issues', '_blank', 'noopener') },
            { divider: true },
            { label: '退出登录', icon: 'log-out', onClick: logout, danger: true },
          ]}
        />
      </div>
    </div>
  )
}
