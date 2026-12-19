import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })
  const { taskId } = await context.params
  const lines = getSandboxStore().taskLogs[taskId] ?? [
    `[${new Date().toISOString()}] INFO  该任务来自只读 Open API 或未记录本地日志`,
  ]
  return Response.json({ log: lines.join('\n'), lines, total: lines.length })
}
