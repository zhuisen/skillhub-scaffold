import { NextRequest, NextResponse } from 'next/server'
import { isValidTaskId } from '@/lib/task-id'

/**
 * Cache-Control middleware — ensures cf-tunnel + browser don't serve stale
 * pages after a deploy.
 *
 * The customer pain: 部署 Cloudflare 后，每次更新都要重置缓存才能看新版。
 * Root cause: cf edge / browser caches HTML aggressively. When we deploy, new
 * chunk hashes exist, but cached HTML still references OLD hashes — those
 * chunks no longer exist on disk → 404 / blank screen / stale UI.
 *
 * Fix: send `Cache-Control: no-store` on **HTML and API responses** so
 * cf and browser MUST revalidate every request. `_next/static/*` (which has
 * content-hash in filename, immutable) keeps its default long-cache header
 * — that part is already deploy-safe.
 *
 * In dev mode (`next dev`) this is even more important — HMR depends on
 * fresh module loads.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  const parts = pathname.split('/').filter(Boolean)
  if (
    parts[0] === 'api' &&
    parts[1] === 'tasks' &&
    parts[2] &&
    parts[2] !== 'stream' &&
    parts[2] !== 'reusable-check' &&
    parts[2] !== 'activity' &&
    !isValidTaskId(parts[2])
  ) {
    return NextResponse.json({ error: 'invalid taskId' }, { status: 400 })
  }

  const response = NextResponse.next()

  /* Static assets with hash in filename are immutable. Don't touch — Next.js
     already sets `Cache-Control: public, max-age=31536000, immutable`. */
  if (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/_next/image') ||
    pathname.startsWith('/favicon') ||
    /\.(ico|png|jpg|jpeg|svg|webp|gif|woff2?|ttf)$/i.test(pathname)
  ) {
    return response
  }

  /* Everything else (HTML pages, API, RSC payload) — never cache. */
  response.headers.set('Cache-Control', 'no-store, must-revalidate')
  response.headers.set('Pragma', 'no-cache')
  response.headers.set('Expires', '0')

  return response
}

export const config = {
  /* Match every request EXCEPT the immutable static asset paths above. The
     middleware itself also short-circuits those, but excluding here saves the
     edge-runtime invocation cost. */
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico).*)',
  ],
}
