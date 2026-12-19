'use client'

/* 行内可编辑任务名（SSOT，2026-07-31 从任务详情页 v2.3.1 实现抽出）。
 *
 * 点名字 → input；Enter / 保存按钮保存，Esc / 取消按钮回退。
 * 保存 = PATCH /api/tasks/<id> { title }；清空输入 = 存 null（显示回退 skill 名）。
 * size：'lg' = 任务详情页大标题（22px）；'sm' = SOP 头部副标题 / 历史任务表行内（12.5px）。
 * 所有点击 stopPropagation——历史表里行点击 = 进任务，改名不能误触发。
 */

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/icons'
import { authHeaders } from '@/lib/client'

export interface EditableTaskNameProps {
  taskId: string
  /* 当前展示名（title 空时的回退名也传这里） */
  currentName: string
  currentTitle: string | null
  /* 与输入相同则视为「回退默认」存 null；历史表行内可传 '' */
  skillDisplay: string
  onSaved: () => void
  size?: 'lg' | 'sm'
}

export function EditableTaskName({
  taskId, currentName, currentTitle, skillDisplay, onSaved, size = 'lg',
}: EditableTaskNameProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(currentTitle ?? '')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const sm = size === 'sm'

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

  /* 外部改名/换任务后同步草稿（编辑中不打断） */
  useEffect(() => {
    if (!editing) setDraft(currentTitle ?? '')
  }, [currentTitle, taskId, editing])

  async function handleSave() {
    const trimmed = draft.trim()
    /* 空输入 / 与 skill 名相同 = 回退默认，存 null（避免冗余覆盖） */
    const nextTitle = trimmed && trimmed !== skillDisplay ? trimmed : null
    if (nextTitle === (currentTitle ?? null)) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ title: nextTitle }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        alert(data.error ?? '修改失败')
        return
      }
      onSaved()
      setEditing(false)
    } catch (e) {
      alert(e instanceof Error ? e.message : '网络错误')
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <span
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); void handleSave() }
            else if (e.key === 'Escape') { setDraft(currentTitle ?? ''); setEditing(false) }
          }}
          maxLength={200}
          disabled={saving}
          placeholder={skillDisplay || '任务名'}
          style={{
            fontSize: sm ? 12.5 : 22, fontWeight: sm ? 500 : 600,
            padding: sm ? '1px 6px' : '2px 8px',
            border: '1px solid var(--primary)',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--surface)',
            color: 'var(--text)',
            minWidth: sm ? 180 : 280,
            outline: 'none',
          }}
        />
        <Button size="sm" variant="primary" icon="check" loading={saving} onClick={() => void handleSave()}>保存</Button>
        <Button size="sm" variant="ghost" icon="x" onClick={() => { setDraft(currentTitle ?? ''); setEditing(false) }}>取消</Button>
      </span>
    )
  }

  return (
    <span
      onClick={(e) => { e.stopPropagation(); setEditing(true) }}
      title="点击修改任务名"
      style={{
        cursor: 'pointer',
        padding: '2px 6px',
        margin: '-2px -6px',
        borderRadius: 'var(--radius-sm)',
        transition: 'background 120ms',
        ...(sm ? {
          display: 'inline-block', maxWidth: 280, overflow: 'hidden',
          textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'middle',
        } : {}),
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2)' }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
    >
      {currentName}
      <Icon name="edit-2" size={sm ? 11 : 13} style={{ marginLeft: sm ? 4 : 6, color: 'var(--text-subtle)' }} />
    </span>
  )
}
