import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const tasks = getSandboxStore().tasks
  const byDay: Record<string, number> = {}
  const bySkill: Record<string, number> = {}
  for (const t of tasks) {
    const day = t.createdAt.slice(0, 10)
    byDay[day] = (byDay[day] ?? 0) + 1
    bySkill[t.skill] = (bySkill[t.skill] ?? 0) + 1
  }
  const today = new Date().toISOString().slice(0, 10)
  return Response.json({
    byDay,
    bySkill,
    today,
    total: tasks.length,
    completed: tasks.filter((t) => t.status === 'completed').length,
    processing: tasks.filter((t) => t.status === 'processing').length,
    queued: tasks.filter((t) => t.status === 'queued').length,
    failed: tasks.filter((t) => t.status === 'failed').length,
    awaitingInput: tasks.filter((t) => t.status === 'awaiting_input').length,
  })
}
