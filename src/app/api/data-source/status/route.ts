import { NextRequest } from 'next/server'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { probeSkillHubCapabilities } from '@/lib/data-source/skillhub-api'
import type { DataSourceStatus } from '@/types'

export async function GET(request: NextRequest): Promise<Response> {
  const cfg = getDataSourceConfig()
  const configured = isSkillHubApiReady(cfg)
  const force = request.nextUrl.searchParams.get('refresh') === '1'
  const probes = configured ? await probeSkillHubCapabilities(force) : []

  const payload: DataSourceStatus = {
    mode: cfg.mode,
    configured,
    readOnly: true,
    upstreamHost: configured ? cfg.upstreamHost : null,
    probes,
    checkedAt: new Date().toISOString(),
  }
  return Response.json(payload)
}
