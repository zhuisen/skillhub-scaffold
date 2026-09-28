'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Icon, type IconName } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { authFetcher } from '@/lib/client'
import { taskViewHref } from '@/lib/sops-registry'
import { getSkillMeta, STATUS_LABELS } from '@/lib/ui-constants'
import type { SkillDefinition, Task } from '@/types'

interface PaletteItem {
  kind: 'skill' | 'task' | 'page' | 'action'
  icon: IconName
  label: string
  hint?: string
  href: string
}

interface Props {
  open: boolean
  onClose: () => void
}

const KIND_LABEL: Record<PaletteItem['kind'], string> = { skill: 'Skill', task: '任务', page: '页面', action: '操作' }
const KIND_COLOR: Record<PaletteItem['kind'], 'primary' | 'info' | 'neutral' | 'warning'> = {
  skill: 'primary', task: 'info', page: 'neutral', action: 'warning',
}

export function CommandPalette({ open, onClose }: Props) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const { data: skillsData } = useSWR<{ skills: SkillDefinition[] }>(open ? '/api/skills' : null, authFetcher, { revalidateOnFocus: false })
  const { data: tasksData } = useSWR<{ tasks: Task[] }>(open ? '/api/tasks?fields=summary' : null, authFetcher, { revalidateOnFocus: false })

  useEffect(() => {
    if (open) {
      setQ('')
      setIdx(0)
      const t = setTimeout(() => inputRef.current?.focus(), 50)
      return () => clearTimeout(t)
    }
  }, [open])

  const items = useMemo<PaletteItem[]>(() => {
    const skills = (skillsData?.skills ?? []).map<PaletteItem>(s => ({
      kind: 'skill',
      icon: getSkillMeta(s.name).icon,
      label: s.displayName,
      hint: s.description,
      href: `/skill/${s.name}`,
    }))
    const tasks = (tasksData?.tasks ?? []).slice(0, 30).map<PaletteItem>(t => ({
      kind: 'task',
      icon: 'list-checks',
      label: (t.inputParams as { batch_name?: string } | null)?.batch_name || t.skill,
      hint: `${t.id} · ${STATUS_LABELS[t.status]}`,
      href: taskViewHref(t),
    }))
    const pages: PaletteItem[] = [
      { kind: 'page', icon: 'home', label: 'Dashboard', hint: '返回首页', href: '/dashboard' },
      { kind: 'page', icon: 'sparkles', label: 'Skills', hint: '浏览所有 Skill', href: '/skills' },
      { kind: 'page', icon: 'list-checks', label: '任务', hint: '所有任务执行记录', href: '/tasks' },
      { kind: 'page', icon: 'users', label: '用户管理', hint: '团队成员与权限', href: '/admin/users' },
    ]
    const actions: PaletteItem[] = [
      { kind: 'action', icon: 'plus-circle', label: '新建任务', hint: '跳到 Skills 列表选一个', href: '/skills' },
    ]
    const all = [...skills, ...tasks, ...pages, ...actions]
    if (!q) return all.slice(0, 14)
    const lower = q.toLowerCase()
    return all
      .filter(i => i.label.toLowerCase().includes(lower) || (i.hint && i.hint.toLowerCase().includes(lower)))
      .slice(0, 14)
  }, [q, skillsData, tasksData])

  useEffect(() => { setIdx(0) }, [q])

  function go(i: number) {
    const it = items[i]
    if (it) { router.push(it.href); onClose() }
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx(i => Math.min(items.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx(i => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); go(idx) }
    else if (e.key === 'Escape') { onClose() }
  }

  if (!open) return null

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(15,23,42,0.4)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        paddingTop: '12vh',
      }}
    >
      <div
        className="slide-up"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '90%', maxWidth: 580,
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
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="搜索 Skill、任务、页面..."
            style={{ flex: 1, border: 0, outline: 0, background: 'transparent', fontSize: 15, color: 'var(--text)' }}
          />
          <span className="mono" style={{ fontSize: 10.5, padding: '2px 6px', background: 'var(--surface-3)', borderRadius: 3, color: 'var(--text-muted)' }}>esc</span>
        </div>
        <div style={{ maxHeight: '50vh', overflowY: 'auto', padding: 6 }}>
          {items.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>无匹配结果</div>
          ) : items.map((it, i) => (
            <button
              key={i}
              type="button"
              onMouseEnter={() => setIdx(i)}
              onClick={() => go(i)}
              style={{
                width: '100%',
                display: 'flex', alignItems: 'center', gap: 10,
                padding: '8px 10px',
                background: idx === i ? 'var(--surface-3)' : 'transparent',
                borderRadius: 'var(--radius-sm)',
                textAlign: 'left',
              }}
            >
              <div style={{
                width: 28, height: 28, borderRadius: 'var(--radius-xs)',
                background: 'var(--surface-3)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: 'var(--text-muted)',
              }}>
                <Icon name={it.icon} size={14} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.label}</div>
                {it.hint && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.hint}</div>}
              </div>
              <Badge color={KIND_COLOR[it.kind]} size="sm">{KIND_LABEL[it.kind]}</Badge>
            </button>
          ))}
        </div>
        <div style={{ padding: '8px 14px', borderTop: '1px solid var(--border)', background: 'var(--surface-2)', fontSize: 11, color: 'var(--text-subtle)', display: 'flex', justifyContent: 'space-between' }}>
          <span><span className="mono">↑↓</span> 选择 · <span className="mono">⏎</span> 打开</span>
          <span>{items.length} 个结果</span>
        </div>
      </div>
    </div>
  )
}
