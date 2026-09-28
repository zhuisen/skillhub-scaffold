import { NextRequest } from 'next/server'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { getUserFromRequest } from '@/lib/auth'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { auditUser } from '@/lib/audit'

const MAX_BYTES = 2 * 1024 * 1024  /* 2 MB */
const ALLOWED_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/* Storage convention: data/avatars/<userId>.<ext>. The data/ root is already
   gitignored and mounted as a volume in docker-compose. We store the served
   URL in users.avatar_url with a `?v=<mtime>` cache buster so reverse proxies
   /  CDNs see new content after a re-upload. */
function avatarsDir(): string {
  return path.join(process.cwd(), 'data', 'avatars')
}

export async function PUT(request: NextRequest) {
  const user = await getUserFromRequest(request)
  if (!user) return Response.json({ error: '未登录' }, { status: 401 })

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 })
  }

  const file = formData.get('file')
  if (!(file instanceof File)) {
    return Response.json({ error: '请上传文件' }, { status: 400 })
  }
  if (file.size === 0) {
    return Response.json({ error: '文件为空' }, { status: 400 })
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: '文件超过 2MB 限制' }, { status: 413 })
  }

  const mime = file.type.toLowerCase()
  const ext = ALLOWED_EXT[mime]
  if (!ext) {
    return Response.json({ error: '仅支持 jpg / png / webp' }, { status: 415 })
  }

  const dir = avatarsDir()
  await fs.mkdir(dir, { recursive: true })

  /* Clean any stale variant from a prior upload so we don't end up with
     <id>.jpg AND <id>.png racing each other. */
  for (const oldExt of Object.values(ALLOWED_EXT)) {
    if (oldExt === ext) continue
    const stale = path.join(dir, `${user.id}.${oldExt}`)
    await fs.rm(stale, { force: true }).catch(() => {})
  }

  const filename = `${user.id}.${ext}`
  const filePath = path.join(dir, filename)
  const buf = Buffer.from(await file.arrayBuffer())
  await fs.writeFile(filePath, buf)

  /* Cache buster pulled from mtime so cf-tunnel / browser don't serve a stale
     image after replace-upload. Caller-rendered <img src> automatically hits
     the new URL because avatar_url string changes on each upload. */
  const stat = await fs.stat(filePath)
  const url = `/api/avatars/${filename}?v=${Math.floor(stat.mtimeMs)}`
  await db.update(users).set({ avatarUrl: url }).where(eq(users.id, user.id))

  await auditUser(user.id, 'user.avatar_update', user.id, request, `${ext} ${file.size}B`)

  return Response.json({ avatarUrl: url })
}

/* DELETE /api/auth/me/avatar — revert to default initial-letter avatar. */
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request)
  if (!user) return Response.json({ error: '未登录' }, { status: 401 })

  const dir = avatarsDir()
  for (const ext of Object.values(ALLOWED_EXT)) {
    await fs.rm(path.join(dir, `${user.id}.${ext}`), { force: true }).catch(() => {})
  }
  await db.update(users).set({ avatarUrl: null }).where(eq(users.id, user.id))
  await auditUser(user.id, 'user.avatar_update', user.id, request, 'removed')
  return Response.json({ ok: true })
}
