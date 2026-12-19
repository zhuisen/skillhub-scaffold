import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'
import type { UiPrefs } from '@/types'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ prefs: {} })
  const prefs = getSandboxStore().uiPrefsByUser[auth.userId] ?? {}
  return Response.json({ prefs })
}

export async function PATCH(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  let patch: Partial<UiPrefs>
  try {
    patch = (await request.json()) as Partial<UiPrefs>
  } catch {
    return Response.json({ error: '请求体必须是 JSON' }, { status: 400 })
  }
  const store = getSandboxStore()
  const cur = store.uiPrefsByUser[auth.userId] ?? {}
  const next: UiPrefs = {
    ...cur,
    ...(patch.look ? { look: { ...cur.look, ...patch.look } } : {}),
    ...(patch.chrome ? { chrome: { ...cur.chrome, ...patch.chrome } } : {}),
    ...(patch.nav ? { nav: { ...cur.nav, ...patch.nav } } : {}),
    ...(patch.dash ? { dash: { ...cur.dash, ...patch.dash } } : {}),
    ...(patch.tabs ? { tabs: patch.tabs.slice(0, 24) } : {}),
    ...(patch.guides ? { guides: { ...cur.guides, ...patch.guides } } : {}),
    ...(patch.colOrder ? { colOrder: { ...cur.colOrder, ...patch.colOrder } } : {}),
  }
  store.uiPrefsByUser[auth.userId] = next
  return Response.json({ prefs: next })
}
