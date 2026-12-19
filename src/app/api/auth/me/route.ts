import { NextRequest } from 'next/server'
import { getAuthPayload, getUserById } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(request: NextRequest): Promise<Response> {
  const payload = await getAuthPayload(request)
  if (!payload) return Response.json({ error: '未登录' }, { status: 401 })
  const user = getUserById(payload.userId)
  if (!user) return Response.json({ error: '用户不存在' }, { status: 401 })

  const store = getSandboxStore()
  const myTasks = store.tasks.filter((t) => t.userId === user.id)
  const bySkill: Record<string, number> = {}
  for (const t of myTasks) bySkill[t.skill] = (bySkill[t.skill] ?? 0) + 1
  const topSkill = Object.entries(bySkill).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

  return Response.json({
    ...user,
    stats: {
      totalTasks: myTasks.length,
      completedTasks: myTasks.filter((t) => t.status === 'completed').length,
      topSkill,
    },
    prefs: store.uiPrefsByUser[user.id] ?? {},
  })
}
