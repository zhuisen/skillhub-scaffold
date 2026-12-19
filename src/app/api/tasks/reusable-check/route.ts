import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'

export async function POST(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  return Response.json({ reusable: null })
}
