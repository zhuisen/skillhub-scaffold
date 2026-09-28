'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Card, PageHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { authHeaders } from '@/lib/client'
import { getSkillBucket, skillBucketOrder, BUCKET_META } from '@/lib/ui-constants'

interface Item {
  key: string
  name: string
  displayName: string
  emoji: string
  kind: 'skill' | 'sop'
  adminOnly: boolean
}

/* 两栏内再按 运营 / 开发 / SOP 分区，避免一长串找来找去。 */
const ADMIN_SECTIONS: { key: string; label: string; accent: string; test: (it: Item) => boolean }[] = [
  { key: 'ops', label: '运营', accent: BUCKET_META.ops.accent, test: (it) => it.kind === 'skill' && getSkillBucket(it.name) === 'ops' },
  { key: 'dev', label: '开发', accent: BUCKET_META.dev.accent, test: (it) => it.kind === 'skill' && getSkillBucket(it.name) === 'dev' },
  { key: 'sop', label: 'SOP', accent: 'var(--primary)', test: (it) => it.kind === 'sop' },
]

function ItemRow({ it, dir, saving, onSetAdminOnly }: {
  it: Item
  dir: 'toRestricted' | 'toPublic'
  saving: string | null
  onSetAdminOnly: (key: string, adminOnly: boolean) => void
}) {
  const busy = saving === it.key
  const arrow = dir === 'toRestricted' ? '→' : '←'
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onSetAdminOnly(it.key, dir === 'toRestricted')}
      title={dir === 'toRestricted' ? '设为「仅超管」' : '设回「公开」'}
      style={{
        display: 'flex', alignItems: 'center', gap: 9, width: '100%',
        padding: '7px 8px', border: 'none', borderRadius: 'var(--radius-xs)',
        background: 'transparent', cursor: busy ? 'wait' : 'pointer',
        textAlign: 'left', color: 'var(--text)', opacity: busy ? 0.5 : 1,
        flexDirection: dir === 'toPublic' ? 'row-reverse' : 'row',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2)' }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
    >
      <span style={{ fontSize: 17, flexShrink: 0 }}>{it.emoji}</span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {it.displayName}
          {it.kind === 'sop' && <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--primary)', marginLeft: 6 }}>SOP</span>}
        </span>
        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-subtle)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.name}</span>
      </span>
      <span style={{ fontSize: 15, color: 'var(--text-subtle)', flexShrink: 0, fontWeight: 600 }}>{arrow}</span>
    </button>
  )
}

function AdminPane({ title, accent, list, dir, emptyHint, saving, onSetAdminOnly }: {
  title: ReactNode
  accent: string
  list: Item[]
  dir: 'toRestricted' | 'toPublic'
  emptyHint: string
  saving: string | null
  onSetAdminOnly: (key: string, adminOnly: boolean) => void
}) {
  return (
    <Card padded style={{ borderColor: accent, alignSelf: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <h3 style={{ fontSize: 13.5, fontWeight: 600 }}>{title}</h3>
        <Badge color="neutral">{list.length}</Badge>
      </div>
      {list.length === 0 ? (
        <div style={{ padding: '18px 8px', textAlign: 'center', fontSize: 12, color: 'var(--text-subtle)' }}>{emptyHint}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 560, overflowY: 'auto' }}>
          {ADMIN_SECTIONS.map((sec) => {
            const secItems = list.filter(sec.test)
            if (secItems.length === 0) return null
            const sorted = sec.key === 'sop'
              ? secItems
              : [...secItems].sort((a, b) => skillBucketOrder(a.name) - skillBucketOrder(b.name))
            return (
              <div key={sec.key}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px 2px' }}>
                  <span style={{ width: 6, height: 6, borderRadius: 999, background: sec.accent, flexShrink: 0 }} />
                  <span style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '0.06em', color: 'var(--text-subtle)' }}>{sec.label}</span>
                  <span style={{ flex: 1 }} />
                  <span className="mono" style={{ fontSize: 10, color: 'var(--text-subtle)' }}>{sorted.length}</span>
                </div>
                {sorted.map((it) => (
                  <ItemRow key={it.key} it={it} dir={dir} saving={saving} onSetAdminOnly={onSetAdminOnly} />
                ))}
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

export default function AdminSkillsPage() {
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/skill-visibility', { headers: authHeaders() })
      const data = await res.json()
      if (res.ok) { setItems(data.items || []); setErr(null) }
      else setErr(data.error || '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function setAdminOnly(key: string, adminOnly: boolean) {
    setSaving(key)
    setItems((xs) => xs.map((x) => (x.key === key ? { ...x, adminOnly } : x)))  // optimistic move
    try {
      const res = await fetch('/api/admin/skill-visibility', {
        method: 'PUT',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, adminOnly }),
      })
      if (!res.ok) await load()  // 失败回滚
    } finally {
      setSaving(null)
    }
  }

  const publicItems = items.filter((x) => !x.adminOnly)
  const restricted = items.filter((x) => x.adminOnly)

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <PageHeader title="Skill 权限" breadcrumb={[{ label: 'Admin', href: '/admin' }, { label: 'Skill 权限' }]} />
      <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: -8, marginBottom: 16 }}>
        管 skill 与 <strong style={{ color: 'var(--primary)' }}>SOP</strong> 的可见性。点 item 在两栏间移动：移到「仅超管」后，普通员工的目录 + <strong>左侧导航栏</strong> 都看不到、冲 API / URL 也跑不了（403）。超管永远可见全部。
        {' '}共 {items.length} 个 · <strong style={{ color: 'var(--warning)' }}>🔒 {restricted.length} 仅超管</strong>
      </p>

      {err ? (
        <Card padded><div style={{ color: 'var(--danger)', fontSize: 13 }}>{err}</div></Card>
      ) : loading ? (
        <Card padded><div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>加载中…</div></Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, alignItems: 'start' }}>
          <AdminPane title="公开（全员可见）" accent="var(--border)" list={publicItems}
                     dir="toRestricted" emptyHint="所有 skill / SOP 都已设为仅超管"
                     saving={saving} onSetAdminOnly={setAdminOnly} />
          <AdminPane title="🔒 仅超管" accent="var(--warning)" list={restricted}
                     dir="toPublic" emptyHint="点左侧 item 的 → 把它限制为仅超管"
                     saving={saving} onSetAdminOnly={setAdminOnly} />
        </div>
      )}
    </div>
  )
}
