import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const users = getSandboxStore().users
    .filter((u) => u.status === 'active')
    .map((u) => ({ id: u.id, username: u.username, name: u.name ?? u.username, role: u.role, avatarUrl: u.avatarUrl ?? null }))
  return Response.json({ users })
}
