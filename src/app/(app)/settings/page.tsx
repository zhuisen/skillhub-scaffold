'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Icon, type IconName } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, PageHeader, SectionHeading } from '@/components/ui/card'
import { toast } from '@/components/ui/feedback'
import { useTheme, type ThemeMode } from '@/components/theme-provider'
import { authFetcher } from '@/lib/client'
import { optionColors } from '@/lib/option-style'
import { saveUiPrefs } from '@/lib/ui-prefs-client'
import type { DataSourceStatus } from '@/types'

type SettingsTab = 'look' | 'layout' | 'datasource'

const NAV: Array<{ id: SettingsTab; label: string; icon: IconName }> = [
  { id: 'look', label: '外观主题', icon: 'palette' },
  { id: 'layout', label: '侧栏与标签', icon: 'sidebar' },
  { id: 'datasource', label: '数据源与安全', icon: 'shield' },
]

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; icon: IconName }> = [
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
  { value: 'system', label: '跟随系统', icon: 'monitor' },
]

export default function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('look')
  const { mode, setMode } = useTheme()
  const { data: ds } = useSWR<DataSourceStatus>('/api/data-source/status', authFetcher, { revalidateOnFocus: false })

  function resetLayout() {
    saveUiPrefs({
      chrome: { sidebarWidth: 232, sidebarCollapsed: false },
      tabs: [{ path: '/dashboard', label: '概览' }, { path: '/explorer', label: 'API 数据浏览器' }],
    })
    toast('已重置侧栏宽度与工作区标签，刷新页面后生效')
  }

  return (
    <div>
      <PageHeader title="系统设置" subtitle="自定义主题外观、工作区布局，并查看当前数据源安全边界" />
      <div className="set-row">
        <nav className="set-snav" aria-label="设置分组">
          <div className="set-snav-h">偏好设置</div>
          {NAV.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: 13,
                  fontWeight: active ? 600 : 500,
                  color: active ? 'var(--primary)' : 'var(--text-muted)',
                  background: active ? 'var(--primary-soft)' : 'transparent',
                  textAlign: 'left',
                }}
              >
                <Icon name={item.icon} size={15} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          {tab === 'look' && (
            <Card>
              <SectionHeading title="界面主题" subtitle="支持浅色、深色与跟随操作系统设置，偏好自动持久保存" />
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {THEME_OPTIONS.map((opt) => {
                  const selected = mode === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => { setMode(opt.value); toast(`已切换为「${opt.label}」主题`) }}
                      style={{
                        ...optionColors(selected),
                        height: 38,
                        padding: '0 16px',
                        borderRadius: 'var(--radius-sm)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 13,
                      }}
                    >
                      <Icon name={opt.icon} size={15} />
                      <span>{opt.label}</span>
                    </button>
                  )
                })}
              </div>
            </Card>
          )}

          {tab === 'layout' && (
            <Card>
              <SectionHeading title="侧栏与顶栏工作区" subtitle="侧栏支持拖住右边线自由缩放、双击复位或收起为窄图标栏" />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  恢复默认侧栏宽度（232px）与默认工作区标签页。
                </div>
                <Button size="sm" variant="secondary" icon="rotate-cw" onClick={resetLayout}>
                  恢复默认布局
                </Button>
              </div>
            </Card>
          )}

          {tab === 'datasource' && (
            <Card>
              <SectionHeading title="数据源与只读安全策略" subtitle="公开 UI 脚手架不包含私有后端代码，密钥仅活在开发者本机环境变量" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ color: 'var(--text-muted)', width: 110 }}>当前模式</span>
                  <Badge color={ds?.configured && ds.mode === 'skillhub-api' ? 'success' : 'neutral'} dot>
                    {ds?.configured && ds.mode === 'skillhub-api' ? 'SkillHub Open API · 只读' : '离线 Mock 沙盒'}
                  </Badge>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ color: 'var(--text-muted)', width: 110 }}>写操作保护</span>
                  <span>所有代理路由强制拒绝 POST / PUT / PATCH / DELETE（405）</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ color: 'var(--text-muted)', width: 110 }}>路径安全拦截</span>
                  <span style={{ fontSize: 12.5 }}>禁止路径遍历与管理前缀，支持通过 <code className="mono">UPSTREAM_DENY_PREFIXES</code> 追加屏蔽</span>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
