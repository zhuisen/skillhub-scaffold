/* 大文件下载共享回传 helper（2026-08-07 下载链路优化批）。
   三个下载 route（download / download/[filename] / artifacts/[...path]）统一走这里：
   - 流式回传（createReadStream → Web stream），服务端内存与文件大小解耦
   - 单段 Range/断点续传：206 + Content-Range；越界 416；多段/非法忽略退回 200 全量
   - 强验证器 ETag（size-mtime）+ Last-Modified，支持 If-Range——验证器不匹配
     （文件被任务重跑覆盖）时忽略 Range 退全量，防止续传拼出新旧混合的脏文件
   CF 与 Caddy 对 Range 都是透传，断点续传的堵点只在应用层——修在这一处。 */
import { createReadStream, type Stats } from 'fs'
import { Readable } from 'stream'

export interface RangeSpec { start: number; end: number }

/** 解析单段 Range header。多段/语法非法 → null（调用方退 200 全量）；
    起点越界等不可满足 → 'unsatisfiable'（调用方回 416）。 */
export function parseRangeHeader(header: string | null, size: number): RangeSpec | 'unsatisfiable' | null {
  if (!header || size <= 0) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m) return null
  const [, startStr, endStr] = m
  if (startStr === '' && endStr === '') return null
  if (startStr === '') {
    // 后缀范围 bytes=-N：最后 N 字节（N ≥ size 即全文件）
    const n = Number(endStr)
    if (!Number.isFinite(n) || n <= 0) return 'unsatisfiable'
    return { start: Math.max(0, size - n), end: size - 1 }
  }
  const start = Number(startStr)
  if (!Number.isFinite(start) || start >= size) return 'unsatisfiable'
  const end = endStr === '' ? size - 1 : Math.min(Number(endStr), size - 1)
  if (!Number.isFinite(end) || end < start) return 'unsatisfiable'
  return { start, end }
}

/** 强验证器：size-mtime 十六进制（nginx 同款口径）。任务重跑覆盖产物必然换 mtime。 */
export function fileEtag(stat: Stats): string {
  return `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`
}

/** 200/206/416 三态流式响应；Content-Disposition 等由调用方经 extraHeaders 传入。 */
export function rangeFileResponse(opts: {
  filePath: string
  stat: Stats
  rangeHeader: string | null
  ifRangeHeader: string | null
  contentType: string
  extraHeaders?: Record<string, string>
}): Response {
  const { filePath, stat } = opts
  const etag = fileEtag(stat)
  const lastModified = new Date(stat.mtimeMs).toUTCString()
  const base: Record<string, string> = {
    'Content-Type': opts.contentType,
    'Accept-Ranges': 'bytes',
    'ETag': etag,
    'Last-Modified': lastModified,
    ...opts.extraHeaders,
  }

  let rangeHeader = opts.rangeHeader
  if (rangeHeader && opts.ifRangeHeader) {
    const validator = opts.ifRangeHeader.trim()
    if (validator !== etag && validator !== lastModified) rangeHeader = null
  }

  const range = parseRangeHeader(rangeHeader, stat.size)
  if (range === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: { ...base, 'Content-Range': `bytes */${stat.size}` },
    })
  }
  if (range) {
    const stream = Readable.toWeb(createReadStream(filePath, { start: range.start, end: range.end })) as ReadableStream
    return new Response(stream, {
      status: 206,
      headers: {
        ...base,
        'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
        'Content-Length': String(range.end - range.start + 1),
      },
    })
  }
  const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream
  return new Response(stream, {
    status: 200,
    headers: { ...base, 'Content-Length': String(stat.size) },
  })
}
