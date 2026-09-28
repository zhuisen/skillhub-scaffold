import { createHash } from 'crypto'
import type { NextRequest } from 'next/server'

/* ETag/304 条件请求 —— 性能第二批②（五方评审 kimi 翻案采纳，计划 v2）。
 *
 * 动机：列表轮询 95% 的时候数据没变，却每次都完整传输 ~68KB。ETag = 响应内容指纹；
 * 客户端带 If-None-Match 回来、指纹没变 → 304 空响应体，传输归零。
 *
 * 边界（诚实口径）：服务端仍要查库 + 序列化才能算指纹——省的是**传输与客户端解析**，
 * 不是服务端查询。服务端读压另由 list-summary 瘦身（②的搭档）与轮询放宽解决。
 *
 * 与红线的关系：middleware 的 HTML/RSC/API `no-store` 一字不动——本机制不经过浏览器
 * HTTP 缓存（no-store 会禁用它），而是 authFetcher 在 JS 内存里存 {etag, data}，
 * 手动带 If-None-Match。CDN/cf 层看到的仍是 no-store，不会缓存。
 */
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
