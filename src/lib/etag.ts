import { createHash } from 'crypto'
import type { NextRequest } from 'next/server'

/* ETag/304 conditional JSON response helper.
 * Avoids transferring identical JSON payloads on unchanged list polls while keeping
 * Cache-Control: no-store intact (client memory tracks ETag + If-None-Match). */
export function jsonWithEtag(request: NextRequest, payload: unknown): Response {
  const body = JSON.stringify(payload)
  const etag = `W/"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } })
  }
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'application/json', ETag: etag },
  })
}
