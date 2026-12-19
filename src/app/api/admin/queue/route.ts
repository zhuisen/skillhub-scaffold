import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth || auth.role !== 'admin') return Response.json({ error: '仅管理员可见' }, { status: 403 })
  const tasks = getSandboxStore().tasks
  return Response.json({
    queued: tasks.filter((t) => t.status === 'queued'),
    processing: tasks.filter((t) => t.status === 'processing'),
    workers: [{ name: 'ui-sandbox-local', status: 'online', concurrency: 0, note: '纯 UI 脚手架模式（无真实 Worker）' }],
  })
}
