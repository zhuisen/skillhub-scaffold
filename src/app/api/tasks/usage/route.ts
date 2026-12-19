import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const counts: Record<string, number> = {}
  for (const t of getSandboxStore().tasks) {
    counts[t.skill] = (counts[t.skill] ?? 0) + 1
  }
  return Response.json({ counts })
}
