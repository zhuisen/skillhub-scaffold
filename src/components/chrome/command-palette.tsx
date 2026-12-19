'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Icon, type IconName } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { authFetcher } from '@/lib/client'
import { fuzzyMatch } from '@/lib/fuzzy-match'
import type { SkillDefinition, Task } from '@/types'

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
}

interface PaletteRow {
  id: string
  group: string
  label: string
  hint?: string
  icon: IconName
  href: string
}

const STATIC_PAGES: PaletteRow[] = [
  { id: 'p-wb', group: '页面', label: '记录工作台（v3.9.80 高密度列表）', hint: '/workbench', icon: 'layers', href: '/workbench' },
  { id: 'p-dash', group: '页面', label: '概览 Dashboard', hint: '/dashboard', icon: 'home', href: '/dashboard' },
  { id: 'p-skills', group: '页面', label: 'Skills 目录', hint: '/skills', icon: 'grid', href: '/skills' },
  { id: 'p-sops', group: '页面', label: 'SOP 流程', hint: '/sops', icon: 'workflow', href: '/sops' },
  { id: 'p-tasks', group: '页面', label: '任务中心', hint: '/tasks', icon: 'list', href: '/tasks' },
  { id: 'p-explorer', group: '页面', label: 'API 数据浏览器（Open API 只读联调）', hint: '/explorer', icon: 'database', href: '/explorer' },
  { id: 'p-profile', group: '页面', label: '个人资料与同步设备', hint: '/profile', icon: 'user', href: '/profile' },
  { id: 'p-settings', group: '页面', label: '系统设置', hint: '/settings', icon: 'settings', href: '/settings' },
  { id: 'p-notif', group: '页面', label: '通知中心', hint: '/notifications', icon: 'bell', href: '/notifications' },
]

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const { data: skillsData } = useSWR<{ skills: SkillDefinition[] }>(open ? '/api/skills' : null, authFetcher)
  const { data: tasksData } = useSWR<{ tasks: Task[] }>(open ? '/api/tasks?limit=20' : null, authFetcher)

  useEffect(() => {
    if (open) {
      setQuery('')
      setSelected(0)
      setTimeout(() => inputRef.current?.focus(), 10)
    }
  }, [open])

  const rows = useMemo<PaletteRow[]>(() => {
    const skillRows: PaletteRow[] = (skillsData?.skills ?? []).map((s) => ({
      id: `s-${s.name}`,
      group: 'Skills',
      label: s.displayName,
      hint: s.name,
      icon: 'zap',
      href: `/skill/${s.name}`,
    }))
    const taskRows: PaletteRow[] = (tasksData?.tasks ?? []).map((t) => ({
      id: `t-${t.id}`,
      group: '最近任务',
      label: t.title || t.id,
      hint: `${t.skill} · ${t.id}`,
      icon: 'activity',
      href: `/tasks/${t.id}`,
    }))
    const all = [...STATIC_PAGES, ...skillRows, ...taskRows]
    if (!query.trim()) return all.slice(0, 14)
    return all.filter((r) => fuzzyMatch(query, r.label, r.hint, r.group)).slice(0, 20)
  }, [skillsData, tasksData, query])

  useEffect(() => {
    setSelected(0)
  }, [query])

  if (!open) return null

  const go = (href: string) => {
    onClose()
    router.push(href)
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '11vh',
      }}
    >
      <div
        className="slide-up modal-mobile-tight"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '92%',
          maxWidth: 680,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-pop)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
          <Icon name="search" size={16} style={{ color: 'var(--text-subtle)' }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索页面、Skill 名称或任务 ID…"
            aria-label="命令面板搜索"
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Escape') { onClose(); return }
              if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((i) => Math.min(rows.length - 1, i + 1)); return }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((i) => Math.max(0, i - 1)); return }
              if (e.key === 'Enter' && rows[selected]) { e.preventDefault(); go(rows[selected].href) }
            }}
            style={{ flex: 1, border: 0, outline: 0, background: 'transparent', fontSize: 14, color: 'var(--text)' }}
          />
          <Badge size="sm">ESC</Badge>
        </div>

        <div style={{ maxHeight: 420, overflowY: 'auto', padding: 8 }}>
          {rows.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 13 }}>
              没有找到匹配结果
            </div>
          ) : (
            rows.map((r, idx) => {
              const active = idx === selected
              return (
                <button
                  key={r.id}
                  type="button"
                  onMouseEnter={() => setSelected(idx)}
                  onClick={() => go(r.href)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: active ? 'var(--primary-soft)' : 'transparent',
                    color: active ? 'var(--primary)' : 'var(--text)',
                    textAlign: 'left',
                  }}
                >
                  <Icon name={r.icon} size={15} />
                  <span style={{ flex: 1, fontSize: 13, fontWeight: active ? 600 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {r.label}
                  </span>
                  {r.hint && (
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-subtle)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {r.hint}
                    </span>
                  )}
                  <Badge size="sm" color={active ? 'primary' : 'neutral'}>{r.group}</Badge>
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
