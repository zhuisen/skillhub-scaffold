/* Browser-side API client. Auth lives in HttpOnly cookies which the browser
   sends automatically on same-origin fetches. authHeaders() is kept as a
   compat shim for now in case any caller still imports it. */

export function authHeaders(): Record<string, string> {
  return {}
}

/* ETag 内存缓存（性能第二批②）：middleware 全站 no-store 禁用了浏览器 HTTP 缓存，
   所以条件请求由这里手动实现——记住每个 URL 最近一次的 {etag, data}，请求带
   If-None-Match，服务端 304 时直接复用内存数据（列表轮询 95% 命中，传输归零）。
   仅对返回 ETag 头的接口生效（当前 /api/tasks 列表），天然 opt-in。LRU 上限 64。 */
const _etagCache = new Map<string, { etag: string; data: unknown }>()
const _ETAG_CACHE_MAX = 64

export async function authFetcher<T>(url: string): Promise<T> {
  const cached = _etagCache.get(url)
  const res = await fetch(url, cached
    ? { headers: { 'If-None-Match': cached.etag } }
    : undefined)
  if (res.status === 304 && cached) {
    return cached.data as T
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`${res.status} ${res.statusText}${text ? ': ' + text : ''}`)
  }
  const data = await res.json()
  const etag = res.headers.get('etag')
  if (etag) {
    if (_etagCache.size >= _ETAG_CACHE_MAX && !_etagCache.has(url)) {
      const oldest = _etagCache.keys().next().value
      if (oldest !== undefined) _etagCache.delete(oldest)
    }
    _etagCache.delete(url)          // 重插保持 Map 迭代序 = LRU
    _etagCache.set(url, { etag, data })
  }
  return data as T
}

export async function authPost<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`${res.status} ${res.statusText}${text ? ': ' + text : ''}`)
  }
  return res.json() as Promise<T>
}
