import { NextRequest } from 'next/server'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { fetchSkillHubGet } from '@/lib/data-source/skillhub-api'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  if (!/^\d+$/.test(id)) return Response.json({ error: '无效记录 ID' }, { status: 400 })

  const cfg = getDataSourceConfig()
  if (!isSkillHubApiReady(cfg) || !cfg.workbenchPath) {
    return Response.json({ detail: null, comments: [], source: 'mock' })
  }

  const [detailRes, commentsRes] = await Promise.all([
    fetchSkillHubGet<Record<string, unknown>>(`${cfg.workbenchPath}/${id}`, undefined, cfg),
    fetchSkillHubGet<{ items?: Array<Record<string, unknown>> }>(`${cfg.workbenchPath}/${id}/comments`, undefined, cfg),
  ])

  return Response.json({
    detail: detailRes.ok ? detailRes.data : null,
    detailStatus: detailRes.status,
    comments: commentsRes.ok && Array.isArray(commentsRes.data?.items) ? commentsRes.data.items : [],
    commentsStatus: commentsRes.status,
    source: 'skillhub-api',
    readOnly: true,
  })
}
