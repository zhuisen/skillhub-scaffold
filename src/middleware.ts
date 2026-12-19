import { NextRequest, NextResponse } from 'next/server'
import { isValidTaskId } from '@/lib/task-id'

const RESERVED_TASK_SEGMENTS = new Set(['stream', 'reusable-check', 'activity', 'usage'])

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  const parts = pathname.split('/').filter(Boolean)
  if (
    parts[0] === 'api' &&
    parts[1] === 'tasks' &&
    parts[2] &&
    !RESERVED_TASK_SEGMENTS.has(parts[2]) &&
    !isValidTaskId(parts[2])
  ) {
    return NextResponse.json({ error: 'invalid taskId' }, { status: 400 })
  }

  const response = NextResponse.next()

  if (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/_next/image') ||
    pathname.startsWith('/favicon') ||
    /\.(ico|png|jpg|jpeg|svg|webp|gif|woff2?|ttf)$/i.test(pathname)
  ) {
    return response
  }

  response.headers.set('Cache-Control', 'no-store, must-revalidate')
  response.headers.set('Pragma', 'no-cache')
  response.headers.set('Expires', '0')

  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico).*)'],
}
