import { NextRequest } from 'next/server'
import { SKILLS } from '@/lib/skills-registry'
import { getAuthPayload } from '@/lib/auth'
import { getAdminOnlySkills } from '@/lib/skill-visibility'

/* 按当前用户过滤 skill 目录：非超管看不到「仅超管可见」的 skill。
   ★ 必须 no-store（per-user 列表）——原来的 CDN 1h 缓存会把超管的完整列表喂给普通员工。
   所有 UI 目录（skills 页 / dashboard / tasks / topbar / 命令面板）都 fetch 这里，过滤一次全覆盖。 */
export async function GET(request: NextRequest) {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  let skills = SKILLS
  if (auth.role !== 'admin') {
    const adminOnly = await getAdminOnlySkills()
    if (adminOnly.size > 0) {
      skills = SKILLS.filter((s) => !adminOnly.has(s.name))
    }
  }

  return Response.json(
    { skills },
    { headers: { 'Cache-Control': 'no-store, must-revalidate' } },
  )
}
