import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const items = getSandboxStore().notifications.filter((n) => n.userId === auth.userId || auth.role === 'admin')
  const unread = items.filter((n) => !n.read).length
  return Response.json({ notifications: items, unreadCount: unread })
}

export async function PATCH(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  let body: { id?: number; all?: boolean } = {}
  try {
    body = (await request.json()) as { id?: number; all?: boolean }
  } catch {
    body = { all: true }
  }
  const store = getSandboxStore()
  for (const n of store.notifications) {
    if (body.all || n.id === body.id) {
      n.read = true
    }
  }
  return Response.json({ ok: true })
}
