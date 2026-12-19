import crypto from 'crypto'
import { NextRequest } from 'next/server'
import { getAuthPayload, verifyDeviceToken } from '@/lib/auth'
import { getSandboxStore } from '@/lib/data-source/mock-store'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
}

const MAX_FILE_BYTES = 50 * 1024 * 1024
const MAX_TOTAL_FILES = 20

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function POST(request: NextRequest): Promise<Response> {
  let authType: 'device' | 'session' = 'session'
  let auth = null

  const authHeader = request.headers.get('authorization') ?? ''
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim()
    auth = await verifyDeviceToken(token)
    if (!auth) {
      return Response.json({ error: '无效或已撤销的设备令牌' }, { status: 401, headers: CORS_HEADERS })
    }
    authType = 'device'
  } else {
    auth = await getAuthPayload(request)
    if (!auth) {
      return Response.json({ error: '未登录' }, { status: 401, headers: CORS_HEADERS })
    }
  }

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return Response.json({ error: '请使用 multipart/form-data 上传文件' }, { status: 400, headers: CORS_HEADERS })
  }

  const files = formData.getAll('files').filter((v): v is File => v instanceof File)
  const single = formData.get('file')
  if (single instanceof File) files.push(single)

  if (files.length === 0) {
    return Response.json({ error: '未检测到上传文件' }, { status: 400, headers: CORS_HEADERS })
  }
  if (files.length > MAX_TOTAL_FILES) {
    return Response.json({ error: `单次最多上传 ${MAX_TOTAL_FILES} 个文件` }, { status: 400, headers: CORS_HEADERS })
  }

  const store = getSandboxStore()
  const uploaded: Array<{ id: string; filename: string; path: string; size: number }> = []
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) {
      return Response.json({ error: `文件 ${f.name} 超过 50MB 上限` }, { status: 400, headers: CORS_HEADERS })
    }
    const id = `upl_${crypto.randomBytes(6).toString('hex')}`
    const safeName = f.name.replace(/[/\\]/g, '_')
    store.uploads.unshift({
      id,
      userId: auth.userId,
      filename: safeName,
      size: f.size,
      mimeType: f.type || 'application/octet-stream',
      uploadedAt: new Date().toISOString(),
    })
    uploaded.push({ id, filename: safeName, path: `sandbox://${id}/${safeName}`, size: f.size })
  }
  if (store.uploads.length > 200) store.uploads.length = 200

  return Response.json({ files: uploaded, authType }, { status: 201, headers: CORS_HEADERS })
}
