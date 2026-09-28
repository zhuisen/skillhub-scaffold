import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { db } from '@/lib/db'
import { skillVisibility } from '@/lib/db/schema'
import { SKILLS } from '@/lib/skills-registry'
import { SOPS } from '@/lib/sops-registry'
import { getSkillEmoji } from '@/lib/ui-constants'

/* 超管管理 per-item 可见性（skill + SOP）。
   可见性 key：skill = <name>；SOP = `sop:<name>`（前缀避开与同名 skill 撞，如 seasonal_replenishment）。
   GET：所有 skill + SOP + 各自 adminOnly 状态（给 /admin/skills 双栏页）。PUT：设某 item 的 adminOnly。仅 role=admin。 */

const SKILL_NAMES = new Set(SKILLS.map((s) => s.name))
const SOP_NAMES = new Set(SOPS.map((s) => s.name))

function isKnownKey(key: string): boolean {
  if (key.startsWith('sop:')) return SOP_NAMES.has(key.slice(4))
  return SKILL_NAMES.has(key)
}

export async function GET(request: NextRequest) {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '仅超级管理员' }, { status: 403 })

  const rows = await db.select().from(skillVisibility)
  const adminOnly = new Set(rows.filter((r) => r.adminOnly).map((r) => r.skill))

  const items = [
    ...SKILLS.map((s) => ({ key: s.name, name: s.name, displayName: s.displayName, emoji: getSkillEmoji(s.name), kind: 'skill' as const, adminOnly: adminOnly.has(s.name) })),
    ...SOPS.map((s) => ({ key: `sop:${s.name}`, name: s.name, displayName: s.displayName, emoji: s.emoji, kind: 'sop' as const, adminOnly: adminOnly.has(`sop:${s.name}`) })),
  ]
  return Response.json({ items }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(request: NextRequest) {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  if (auth.role !== 'admin') return Response.json({ error: '仅超级管理员' }, { status: 403 })

  const body = await request.json().catch(() => ({})) as { key?: unknown; adminOnly?: unknown }
  const key = typeof body.key === 'string' ? body.key : ''
  const adminOnly = body.adminOnly === true
  if (!key || !isKnownKey(key)) {
    return Response.json({ error: '未知 skill / SOP' }, { status: 400 })
  }

  await db
    .insert(skillVisibility)
    .values({ skill: key, adminOnly, updatedAt: new Date() })
    .onConflictDoUpdate({ target: skillVisibility.skill, set: { adminOnly, updatedAt: new Date() } })

  return Response.json({ key, adminOnly })
}
