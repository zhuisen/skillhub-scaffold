import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可见' }, { status: 403 })
  return Response.json({ logs: getSandboxStore().auditLogs })
}
