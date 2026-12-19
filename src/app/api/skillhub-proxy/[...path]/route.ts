/**
 * Strictly READ-ONLY server-side proxy for an upstream versioned Open API (`/api/v1/*`).
 *
 * Security invariants:
 * - Only GET is exported (POST/PUT/PATCH/DELETE return 405 Method Not Allowed).
 * - Path validated by `validateUpstreamV1Path` (strict regex + configurable deny prefixes).
 * - API key lives solely in server environment (`UPSTREAM_API_KEY`); never returned to client.
 */
import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { fetchSkillHubGet, validateUpstreamV1Path } from '@/lib/data-source/skillhub-api'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) {
    return Response.json({ error: '未初始化本地工作台身份' }, { status: 401 })
  }

  const cfg = getDataSourceConfig()
  if (!isSkillHubApiReady(cfg)) {
    return Response.json(
      { error: '未启用上游 API 模式：请在本地 .env.local 配置 DATA_SOURCE=skillhub-api、UPSTREAM_API_BASE 与 UPSTREAM_API_KEY' },
      { status: 503 },
    )
  }

  const { path: segments } = await context.params
  const joined = `/api/v1/${(segments ?? []).join('/')}`
  const checked = validateUpstreamV1Path(joined, cfg.denyPrefixes)
  if (!checked.ok) {
    return Response.json({ error: checked.reason }, { status: 400 })
  }

  const res = await fetchSkillHubGet<unknown>(checked.path, request.nextUrl.searchParams, cfg)
  if (!res.ok) {
    return Response.json({ error: res.message, code: res.code }, { status: res.status })
  }
  return Response.json({
    source: 'skillhub-api',
    readOnly: true,
    endpoint: checked.path,
    data: res.data,
  })
}

export async function POST(): Promise<Response> {
  return Response.json({ error: '安全限制：SkillHub Open API 代理仅支持只读 GET 请求' }, { status: 405 })
}
export const PUT = POST
export const PATCH = POST
export const DELETE = POST
