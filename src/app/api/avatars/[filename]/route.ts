import { NextRequest } from 'next/server'
import { promises as fs } from 'node:fs'
import path from 'node:path'

/* GET /api/avatars/<userId>.<ext>
   Stream avatar files from data/avatars/. We don't expose data/ as a public
   route directly because it also holds task input/output — only the avatars
   subtree is whitelisted here, with a strict filename regex.

   Cache: avatars are user-mutable, so we set a short max-age. The URL stored
   in users.avatar_url already carries `?v=<mtime>` so cache-busting is owned
   by the caller. */
const FILENAME_RE = /^(\d+)\.(jpg|png|webp)$/i
const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params
  const m = FILENAME_RE.exec(filename)
  if (!m) {
    return new Response('not found', { status: 404 })
  }
  const ext = m[2].toLowerCase() as keyof typeof MIME
  const filePath = path.join(process.cwd(), 'data', 'avatars', filename)
  let buf: Buffer
  try {
    buf = await fs.readFile(filePath)
  } catch {
    return new Response('not found', { status: 404 })
  }
  /* `Buffer` is a Node.js Uint8Array subclass; the Response constructor
     happily accepts a Uint8Array body. Cast to satisfy strict typings. */
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': MIME[ext],
      /* Short cache OK because URL already carries `?v=<mtime>` query string,
         so a re-upload bumps the URL. */
      'Cache-Control': 'public, max-age=300, must-revalidate',
    },
  })
}
