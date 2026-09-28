import { NextResponse } from 'next/server'
import { AUTH_COOKIE, AUTH_COOKIE_DOMAIN, sessionCookieOptions, shouldSecureCookie } from '@/lib/auth'

export async function POST(request: Request) {
  const res = NextResponse.json({ ok: true })
  /* 清除必须与 login 相同的 domain/path，否则父域 cookie 清不掉 */
  res.cookies.set(AUTH_COOKIE, '', sessionCookieOptions(request, 0))
  /* 过渡期：启用父域前遗留的 host-only 同名 cookie 与 domain 版是两条独立记录，
     domain 版清除不掉 host-only 版 → 追加一条不带 Domain 的过期头，把它一并清掉。 */
  if (AUTH_COOKIE_DOMAIN) {
    const secure = shouldSecureCookie(request) ? '; Secure' : ''
    res.headers.append('Set-Cookie', `${AUTH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`)
  }
  return res
}
