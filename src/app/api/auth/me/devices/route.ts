import { NextRequest } from 'next/server'
import { generateDeviceToken, getAuthPayload, hashDeviceToken } from '@/lib/auth'
import { allocId, appendAudit, getSandboxStore } from '@/lib/data-source/mock-store'

/* /api/auth/me/devices — 当前用户的同步设备令牌（Chrome 插件等 Bearer 认证）。
   保留原有完整协议：POST 仅返回一次明文 skd_* 令牌，GET 返回不含明文的列表，DELETE 物理移除。 */

const MAX_TOKENS_PER_USER = 10
const MAX_NAME_LEN = 100

export async function POST(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  let body: { name?: string }
  try {
    body = (await request.json()) as { name?: string }
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }

  const name = (body.name ?? '').trim()
  if (!name || name.length > MAX_NAME_LEN) {
    return Response.json({ error: `设备名称必填，最多 ${MAX_NAME_LEN} 字符` }, { status: 400 })
  }

  const store = getSandboxStore()
  const existing = store.deviceTokens.filter((d) => d.userId === auth.userId)
  if (existing.length >= MAX_TOKENS_PER_USER) {
    return Response.json({ error: `设备数量上限 ${MAX_TOKENS_PER_USER}` }, { status: 409 })
  }

  const plaintext = generateDeviceToken()
  const id = allocId()
  const createdAt = new Date().toISOString()
  store.deviceTokens.push({
    id,
    userId: auth.userId,
    name,
    tokenHash: hashDeviceToken(plaintext),
    createdAt,
    lastUsedAt: null,
  })

  appendAudit({ userId: auth.userId, username: auth.username }, 'device_token.create', String(id), name)
  return Response.json({ id, name, token: plaintext, createdAt }, { status: 201 })
}

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  const devices = getSandboxStore().deviceTokens
    .filter((d) => d.userId === auth.userId)
    .map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt }))

  return Response.json({ devices })
}

export async function DELETE(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  if (!auth) return Response.json({ error: '未登录' }, { status: 401 })

  let id: number | null = null
  const urlId = request.nextUrl.searchParams.get('id')
  if (urlId) {
    id = Number(urlId)
  } else {
    try {
      const body = (await request.json()) as { id?: number }
      if (typeof body?.id === 'number') id = body.id
    } catch {
      /* ignore */
    }
  }
  if (!id || !Number.isInteger(id)) {
    return Response.json({ error: '缺少设备 id' }, { status: 400 })
  }

  const store = getSandboxStore()
  const idx = store.deviceTokens.findIndex((d) => d.id === id && d.userId === auth.userId)
  if (idx < 0) return Response.json({ error: '设备不存在' }, { status: 404 })

  const [removed] = store.deviceTokens.splice(idx, 1)
  appendAudit({ userId: auth.userId, username: auth.username }, 'device_token.revoke', String(id), removed.name)
  return Response.json({ ok: true })
}
