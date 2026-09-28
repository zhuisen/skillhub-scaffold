import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import { sanitizeFilename, safeJoin } from '@/lib/safe-path'

const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/
const MAX_FILE_BYTES = 50 * 1024 * 1024 // 50 MB per file
const MAX_TOTAL_FILES = 20

export async function POST(request: NextRequest) {
  const auth = await getAuthPayload(request)
  if (!auth) {
    return Response.json({ error: '未登录' }, { status: 401 })
  }

  const formData = await request.formData()
  const files = formData.getAll('files') as File[]

  if (files.length === 0) {
    return Response.json({ error: '没有上传文件' }, { status: 400 })
  }
  if (files.length > MAX_TOTAL_FILES) {
    return Response.json({ error: `单次上传不超过 ${MAX_TOTAL_FILES} 个文件` }, { status: 400 })
  }

  const skill = formData.get('skill') as string | null
  if (skill && !SAFE_SEGMENT.test(skill)) {
    return Response.json({ error: 'skill 参数非法' }, { status: 400 })
  }

  const uploadRoot = path.join(process.cwd(), 'data', 'uploads')
  let uploadDir: string
  try {
    uploadDir = skill ? safeJoin(uploadRoot, skill) : uploadRoot
  } catch {
    return Response.json({ error: 'skill 路径越界' }, { status: 400 })
  }
  await mkdir(uploadDir, { recursive: true })

  const results: { name: string; path: string; size: number }[] = []

  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      return Response.json({ error: `单文件不得超过 ${MAX_FILE_BYTES} bytes` }, { status: 413 })
    }

    const safeName = sanitizeFilename(file.name)
    if (!safeName) {
      return Response.json({ error: '文件名非法' }, { status: 400 })
    }

    let filePath: string
    try {
      filePath = safeJoin(uploadDir, safeName)
    } catch {
      return Response.json({ error: '文件路径越界' }, { status: 400 })
    }

    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)
    await writeFile(filePath, buffer)
    results.push({
      name: safeName,
      path: filePath,
      size: buffer.length,
    })
  }

  return Response.json({ files: results }, { status: 201 })
}
