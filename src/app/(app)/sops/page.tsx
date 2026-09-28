'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'

import { PageHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/forms'
import { Icon } from '@/components/icons'
import { authFetcher } from '@/lib/client'
import { type SopDef } from '@/lib/sops-registry'
import type { Task } from '@/types'

export default function SopsListPage() {
  const [q, setQ] = useState('')

  /* 拿用户最近 200 个 task，按 SOP 关联的 skill 算"该 SOP 的运行次数"。 */
  const { data: tasksData } = useSWR<{ tasks: Task[] }>(
    '/api/tasks?limit=200&fields=summary', authFetcher, { revalidateOnFocus: false },
  )
  /* SOP 列表走 /api/sops（已按可见性过滤）——非超管看不到「仅超管」的 SOP。 */
  const { data: sopsData } = useSWR<{ sops: SopDef[] }>(
    '/api/sops', authFetcher, { revalidateOnFocus: false },
  )
  const sops = sopsData?.sops ?? []

  const useCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of tasksData?.tasks ?? []) {
      m.set(t.skill, (m.get(t.skill) ?? 0) + 1)
    }
    return m
  }, [tasksData])

  const filtered = useMemo(() => {
    if (!q) return sops
    const lower = q.toLowerCase()
    return sops.filter((s) =>
      s.displayName.toLowerCase().includes(lower) ||
      s.description.toLowerCase().includes(lower) ||
      s.name.toLowerCase().includes(lower),
    )
  }, [q, sopsData])

  return (
    <div>
      <PageHeader
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
            <span aria-hidden style={{
              fontSize: 30, lineHeight: 1, width: 40, height: 40,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0,
            }}>🔀</span>
            SOPs
          </span>
        }
        subtitle="工作流编排：把多个 skill 串成完整 SOP，含人工校准 gate。每个 SOP 跑一次 = 一个 task，按状态机内部驱动多 step。"
      />

      <div style={{ marginBottom: 16, maxWidth: 480 }}>
        <Input icon="search" placeholder="搜索 SOP..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
        {filtered.map((sop) => (
          <SopCard key={sop.name} sop={sop} runs={useCounts.get(sop.skill) ?? 0} />
        ))}
        {filtered.length === 0 && (
          <div style={{
            gridColumn: '1 / -1',
            padding: 32, textAlign: 'center',
            color: 'var(--text-subtle)',
            fontSize: 13,
          }}>没有匹配的 SOP</div>
        )}
      </div>
    </div>
  )
}

function SopCard({ sop, runs }: { sop: SopDef; runs: number }) {
  const href = `/sop/${sop.name}`
  return (
    <Link href={href} style={{ textDecoration: 'none' }}>
      <div style={{
        position: 'relative',
        height: '100%',
        minHeight: 220,
        cursor: 'pointer',
        transition: 'all 150ms',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 18,
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        borderTop: '2px solid #f97316',
      }}
        onMouseEnter={(e: React.MouseEvent<HTMLDivElement>) => { e.currentTarget.style.borderColor = '#f97316' }}
        onMouseLeave={(e: React.MouseEvent<HTMLDivElement>) => { e.currentTarget.style.borderColor = 'var(--border)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 36, lineHeight: 1 }}>{sop.emoji}</span>
          <Badge color={sop.stability === 'stable' ? 'success' : sop.stability === 'wip' ? 'warning' : 'neutral'} size="sm">
            {sop.stability === 'stable' ? 'stable' : sop.stability === 'wip' ? 'WIP' : 'flaky'}
          </Badge>
        </div>

        <div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>
            {sop.displayName}
          </h3>
          <div style={{ marginTop: 2, fontSize: 11, color: 'var(--text-subtle)', fontFamily: 'var(--font-mono, monospace)' }}>
            {sop.name}
          </div>
        </div>

        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.6, flex: 1 }}>
          {sop.description}
        </p>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Icon name="list-checks" size={11} />
            {sop.steps} 步
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Icon name="play" size={11} />
            跑过 {runs} 次
          </span>
        </div>

        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
          {sop.deps.map((d) => (
            <span key={d} style={{
              fontSize: 10.5,
              padding: '2px 6px',
              borderRadius: 'var(--radius-xs)',
              background: 'var(--surface-3)',
              color: 'var(--text-muted)',
            }}>{d}</span>
          ))}
        </div>
      </div>
    </Link>
  )
}
