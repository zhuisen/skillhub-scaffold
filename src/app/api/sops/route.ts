import { NextRequest } from 'next/server'
import { SOPS } from '@/lib/sops-registry'
import { getAuthPayload } from '@/lib/auth'
import { getAdminOnlySkills } from '@/lib/skill-visibility'

/* 按当前用户过滤 SOP 列表：非超管看不到「仅超管可见」的 SOP（key = sop:<name>）。
   ★ no-store（per-user）。SOP 目录页 + 侧边栏 + wizard 守卫都 fetch 这里。 */
export async function GET(request: NextRequest) {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  let sops = SOPS
  if (auth.role !== 'admin') {
    const adminOnly = await getAdminOnlySkills() // 全部 admin-only key（skills + sop:）
    if (adminOnly.size > 0) {
      sops = SOPS.filter((s) => !adminOnly.has(`sop:${s.name}`))
    }
  }

  return Response.json({ sops }, { headers: { 'Cache-Control': 'no-store, must-revalidate' } })
}
