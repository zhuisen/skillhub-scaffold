import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest, AUTH_COOKIE, AUTH_COOKIE_DOMAIN, AUTH_COOKIE_MAX_AGE, sessionCookieOptions } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request)
  if (!user) {
    return Response.json({ error: '未登录' }, { status: 401 })
  }
  const { passwordHash: _, ...safeUser } = user
  const res = NextResponse.json(safeUser)
  /* 跨子域 SSO 迁移：启用 AUTH_COOKIE_DOMAIN 前签发的会话是 host-only cookie，发不到 finance 子域。
     这里对同一 token 用父域作用域重签一次（幂等），让用户只要加载一次 skill-hub 就自动升级为父域 cookie，
     无需重新登录即可在 finance 免登录。仅 cookie 通道升级（header token 通道不种 cookie）。 */
  if (AUTH_COOKIE_DOMAIN) {
    const token = request.cookies.get(AUTH_COOKIE)?.value
    if (token) res.cookies.set(AUTH_COOKIE, token, sessionCookieOptions(request, AUTH_COOKIE_MAX_AGE))
  }
  return res
}
