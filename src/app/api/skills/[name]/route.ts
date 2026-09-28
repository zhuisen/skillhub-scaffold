import { NextRequest } from 'next/server'
import { getSkill } from '@/lib/skills-registry'
import { getAuthPayload } from '@/lib/auth'
import { isSkillHiddenFor } from '@/lib/skill-visibility'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const { name } = await params
  const skill = getSkill(name)
  if (!skill) {
    return Response.json({ error: 'Skill not found' }, { status: 404 })
  }
  // 仅超管可见的 skill：非超管直接访问详情 → 403（与目录隐藏 + 建任务拦截一致）。
  if (await isSkillHiddenFor(name, auth.role === 'admin')) {
    return Response.json({ error: '无权访问该 skill' }, { status: 403 })
  }

  // ★ per-user（受可见性影响）→ no-store，不可 CDN 缓存。
  return Response.json(skill, { headers: { 'Cache-Control': 'no-store, must-revalidate' } })
}
