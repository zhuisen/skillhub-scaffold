'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { PageHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/forms'
import { Icon } from '@/components/icons'
import { authFetcher } from '@/lib/client'
import {
  COMING_SOON_SKILLS,
  BUCKET_META,
  getSkillMeta,
  getSkillBucket,
  getSkillEmoji,
  isHiddenAsComingSoon,
  orderBucketsByUsage,
  skillBucketOrder,
  type SkillBucket,
} from '@/lib/ui-constants'
import type { SkillDefinition, Task } from '@/types'

const FAV_STORAGE_KEY = 'skillhub.favSkills'

type CatId = 'recent' | 'fav'

interface UnifiedSkill {
  name: string
  displayName: string
  description: string
  type: 'async' | 'static' | 'coming_soon'
  bucket: SkillBucket
  meta: ReturnType<typeof getSkillMeta>
}

export default function SkillsListPage() {
  const { data } = useSWR<{ skills: SkillDefinition[] }>(
    '/api/skills', authFetcher, { revalidateOnFocus: false },
  )
  /* Fetch the user's recent tasks to derive per-skill usage counts (常用 排序). */
  const { data: tasksData } = useSWR<{ tasks: Task[] }>(
    '/api/tasks?limit=200&fields=summary', authFetcher, { revalidateOnFocus: false },
  )

  const [cat, setCat] = useState<CatId>('recent')
  const [q, setQ] = useState('')
  const [favs, setFavs] = useState<Set<string>>(new Set())

  useEffect(() => {
    try {
      const raw = localStorage.getItem(FAV_STORAGE_KEY)
      if (raw) setFavs(new Set(JSON.parse(raw)))
    } catch { /* ignore */ }
  }, [])

  const toggleFav = (name: string) => {
    const next = new Set(favs)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    setFavs(next)
    try { localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...next])) } catch { /* ignore */ }
  }

  /* Map skill name → user's usage count in the last 200 tasks. */
  const usageCounts = useMemo<Map<string, number>>(() => {
    const m = new Map<string, number>()
    for (const t of tasksData?.tasks ?? []) {
      m.set(t.skill, (m.get(t.skill) ?? 0) + 1)
    }
    return m
  }, [tasksData])

  const allSkills = useMemo<UnifiedSkill[]>(() => {
    const real = (data?.skills ?? []).map<UnifiedSkill>(s => ({
      name: s.name,
      displayName: s.displayName,
      description: s.description,
      /* v2.4.4 — HIDDEN_AS_COMING_SOON 列表里的 skill 强制显示为"即将上线"，
         即使后端 registry 里它们是 async/static。临时遮罩，恢复就从 set 删掉。 */
      type: isHiddenAsComingSoon(s.name) ? 'coming_soon' : s.type,
      bucket: getSkillBucket(s.name),
      meta: getSkillMeta(s.name),
    }))
    const comingSoon = COMING_SOON_SKILLS.map<UnifiedSkill>(s => ({
      name: s.name,
      displayName: s.displayName,
      description: s.description,
      type: 'coming_soon',
      bucket: getSkillBucket(s.name),
      meta: getSkillMeta(s.name),
    }))
    return [...real, ...comingSoon]
  }, [data])

  const filtered = useMemo(() => {
    let list = allSkills.slice()
    if (cat === 'fav') list = list.filter(s => favs.has(s.name))

    if (cat === 'recent') {
      /* Sort by usage desc, then tied by alphabetical. coming_soon goes last. */
      list.sort((a, b) => {
        if (a.type === 'coming_soon' && b.type !== 'coming_soon') return 1
        if (b.type === 'coming_soon' && a.type !== 'coming_soon') return -1
        const ca = usageCounts.get(a.name) ?? 0
        const cb = usageCounts.get(b.name) ?? 0
        if (cb !== ca) return cb - ca
        return a.displayName.localeCompare(b.displayName, 'zh-CN')
      })
    }

    if (q) {
      const lower = q.toLowerCase()
      list = list.filter(s =>
        s.displayName.toLowerCase().includes(lower)
        || s.description.toLowerCase().includes(lower)
        || s.name.toLowerCase().includes(lower))
    }
    return list
  }, [allSkills, cat, q, favs, usageCounts])

  /* 默认「常用」视图（无搜索）= 运营 / 开发 两个 section 并排：
     版块顺序按各自 skill 累计用量排序（用得多的版块上移）、字样不凸出。
     其它 tab（收藏/运营/开发单桶）或搜索时 → 扁平网格，不分 section。 */
  const showSections = cat === 'recent' && !q
  const sections = useMemo(() => {
    if (!showSections) return null
    const order = orderBucketsByUsage((n) => usageCounts.get(n) ?? 0)
    const within = (arr: UnifiedSkill[]): UnifiedSkill[] => arr.slice().sort((a, b) => {
      if (a.type === 'coming_soon' && b.type !== 'coming_soon') return 1
      if (b.type === 'coming_soon' && a.type !== 'coming_soon') return -1
      const ca = usageCounts.get(a.name) ?? 0
      const cb = usageCounts.get(b.name) ?? 0
      if (cb !== ca) return cb - ca
      return skillBucketOrder(a.name) - skillBucketOrder(b.name)
    })
    return order
      .map((bk) => ({ bucket: bk, skills: within(allSkills.filter((s) => s.bucket === bk)) }))
      .filter((sec) => sec.skills.length > 0)
  }, [showSections, allSkills, usageCounts])

  const tabs: { id: CatId; label: string; count: number; icon?: string }[] = [
    { id: 'recent', label: '常用', count: allSkills.length, icon: 'clock' },
    { id: 'fav', label: '收藏', count: favs.size, icon: 'star' },
  ]

  return (
    <div>
      <PageHeader title="Skills" />

      {/* Top tabs (replaces old sidebar + hint subtitle) */}
      <div style={{
        display: 'flex', gap: 4,
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-sm)',
        padding: 3,
        marginBottom: 14,
        width: 'fit-content',
      }}>
        {tabs.map(t => {
          const active = cat === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setCat(t.id)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '7px 14px', borderRadius: 'var(--radius-xs)',
                fontSize: 13,
                color: active ? 'var(--primary)' : 'var(--text)',
                background: active ? 'var(--surface)' : 'transparent',
                border: 'none', cursor: 'pointer',
                fontWeight: active ? 500 : 400,
                boxShadow: active ? 'var(--shadow-xs)' : 'none',
                transition: 'all 120ms',
              }}
            >
              {t.icon && <Icon name={t.icon as 'clock' | 'star'} size={13} />}
              {t.label}
              <span className="mono" style={{
                fontSize: 10.5, color: active ? 'var(--primary)' : 'var(--text-subtle)',
                background: active ? 'var(--primary-soft)' : 'var(--surface-3)',
                padding: '0 6px', borderRadius: 'var(--radius-xs)',
              }}>{t.count}</span>
            </button>
          )
        })}
      </div>

      <div style={{ marginBottom: 16 }}>
        <Input icon="search" placeholder="搜索 Skill..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {sections ? (
        sections.map((sec) => {
          const accent = BUCKET_META[sec.bucket].accent
          return (
            <div key={sec.bucket} style={{
              background: BUCKET_META[sec.bucket].soft,
              border: `1px solid color-mix(in oklch, ${accent} 26%, transparent)`,
              borderLeft: `3px solid ${accent}`,
              borderRadius: 'var(--radius)',
              padding: '12px 14px 16px',
              marginBottom: 16,
            }}>
              <SectionHeader label={BUCKET_META[sec.bucket].label} count={sec.skills.length} accent={accent} />
              <div className="grid-skill-cards-mobile" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
                {sec.skills.map(s => (
                  <SkillCard
                    key={s.name}
                    skill={s}
                    fav={favs.has(s.name)}
                    onFav={() => toggleFav(s.name)}
                    usageCount={usageCounts.get(s.name) ?? 0}
                  />
                ))}
              </div>
            </div>
          )
        })
      ) : (
        <div className="grid-skill-cards-mobile" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
          {filtered.map(s => (
            <SkillCard
              key={s.name}
              skill={s}
              fav={favs.has(s.name)}
              onFav={() => toggleFav(s.name)}
              usageCount={usageCounts.get(s.name) ?? 0}
            />
          ))}
          {filtered.length === 0 && (
            <div style={{
              gridColumn: '1 / -1',
              padding: 32, textAlign: 'center',
              color: 'var(--text-subtle)',
              fontSize: 13,
            }}>没有匹配的 Skill</div>
          )}
        </div>
      )}
    </div>
  )
}

/* 版块小标题：彩色小圆点（区分运营/开发）+ muted 小字 + 计数。
   字样本身仍不凸出，靠高亮块背景分区（CEO：用不同高亮块展示）。 */
function SectionHeader({ label, count, accent }: { label: string; count: number; accent: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <span style={{ width: 7, height: 7, borderRadius: 999, background: accent, flexShrink: 0 }} />
      <span style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: '0.08em', color: 'var(--text-subtle)' }}>{label}</span>
      <span style={{ flex: 1 }} />
      <span className="mono" style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{count}</span>
    </div>
  )
}

interface SkillCardProps {
  skill: UnifiedSkill
  fav: boolean
  onFav: () => void
  usageCount: number
}

/* Big centered card per design feedback (image ref).
   Layout: emoji 居中顶部 → 名称 → 描述 → 底部 runtime badge。
   Bucket accent 色用顶部 2px 边线区分 运营 / 开发。 */
function SkillCard({ skill, fav, onFav, usageCount }: SkillCardProps) {
  const isComingSoon = skill.type === 'coming_soon'
  const href = `/skill/${skill.name}`
  const accent = BUCKET_META[skill.bucket].accent
  const emoji = getSkillEmoji(skill.name)
  const isStatic = skill.type === 'static'
  const runtimeLabel = isComingSoon ? '即将上线' : isStatic ? '前端计算' : '异步任务'
  const runtimeBg = isComingSoon
    ? 'var(--surface-3)'
    : isStatic
      ? 'color-mix(in oklch, var(--success) 14%, transparent)'
      : 'color-mix(in oklch, var(--primary) 14%, transparent)'
  const runtimeColor = isComingSoon
    ? 'var(--text-subtle)'
    : isStatic
      ? 'var(--success)'
      : 'var(--primary)'

  const inner = (
    <div style={{
      position: 'relative',
      height: '100%', minHeight: 220,
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'space-between',
      padding: '28px 20px 22px 20px', gap: 12,
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderTop: `2px solid ${accent}`,
      borderRadius: 'var(--radius)',
      transition: 'all 150ms',
      opacity: isComingSoon ? 0.65 : 1,
      cursor: isComingSoon ? 'not-allowed' : 'pointer',
      textAlign: 'center',
    }}
      onMouseEnter={(e) => {
        if (isComingSoon) return
        e.currentTarget.style.borderColor = accent
        e.currentTarget.style.boxShadow = `0 2px 8px ${BUCKET_META[skill.bucket].soft}`
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = 'var(--border)'
        e.currentTarget.style.borderTopColor = accent
        e.currentTarget.style.boxShadow = 'none'
      }}
    >
      {/* Top-right corner: favorite + (optional) usage hint */}
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onFav() }}
        title={fav ? '取消收藏' : '收藏'}
        style={{
          position: 'absolute', top: 10, right: 10,
          background: 'transparent', border: 'none',
          color: fav ? 'var(--warning)' : 'var(--text-subtle)',
          cursor: 'pointer',
          padding: 4,
          display: 'inline-flex', alignItems: 'center',
        }}
      >
        <Icon name={fav ? 'star-fill' : 'star'} size={14} fill={fav} />
      </button>

      {/* Top: big emoji */}
      <div style={{ fontSize: 44, lineHeight: 1, marginTop: 4 }}>{emoji}</div>

      {/* Middle: name + description */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', flex: 1, justifyContent: 'center' }}>
        <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>
          {skill.displayName}
        </div>
        <p style={{
          fontSize: 12.5, color: 'var(--text-muted)',
          lineHeight: 1.55,
          margin: 0,
          maxWidth: 240,
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}>{skill.description}</p>
      </div>

      {/* Bottom: runtime tag (also shows usage count subtly when relevant) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{
          padding: '3px 10px', borderRadius: 999,
          fontSize: 11.5, fontWeight: 500,
          background: runtimeBg, color: runtimeColor,
        }}>{runtimeLabel}</span>
        {usageCount > 0 && !isComingSoon && (
          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
            用过 {usageCount} 次
          </span>
        )}
      </div>
    </div>
  )

  if (isComingSoon) return inner
  return <Link href={href} style={{ textDecoration: 'none', color: 'inherit', display: 'block', height: '100%' }}>{inner}</Link>
}
