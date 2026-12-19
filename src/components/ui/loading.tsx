'use client'

import { useEffect, type CSSProperties } from 'react'

const BAR_W = [62, 38, 24, 46, 30]

export function SkeletonTbody({ rows = 10, rowHeight = 44 }: { rows?: number; rowHeight?: number }) {
  return (
    <tbody className="skel-tbody load-delay" aria-busy="true" aria-label="正在加载">
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i}>
          <td colSpan={99} style={{ height: rowHeight, padding: '0 14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4%' }}>
              {BAR_W.map((w, j) => (
                <span
                  key={j}
                  className="skel-bar"
                  style={{ flex: `0 1 ${Math.round(w * (0.75 + ((i + j) % 3) * 0.12)) / 4}%` }}
                />
              ))}
            </div>
          </td>
        </tr>
      ))}
    </tbody>
  )
}

export function LoadingLines({ rows = 3, pad = 16, style }: { rows?: number; pad?: number | string; style?: CSSProperties }) {
  return (
    <div className="load-delay" aria-busy="true" aria-label="正在加载" style={{ padding: pad, display: 'flex', flexDirection: 'column', gap: 10, ...style }}>
      {Array.from({ length: rows }).map((_, i) => (
        <span key={i} className="skel-bar" style={{ width: `${90 - (i % 4) * 15}%`, height: 14 }} />
      ))}
    </div>
  )
}

export function ImgLoadWatch(): null {
  useEffect(() => {
    const mark = (e: Event): void => {
      const t = e.target
      if (t instanceof HTMLImageElement) t.setAttribute('data-loaded', '1')
    }
    document.addEventListener('load', mark, true)
    document.addEventListener('error', mark, true)
    for (const img of Array.from(document.images)) if (img.complete) img.setAttribute('data-loaded', '1')
    return () => {
      document.removeEventListener('load', mark, true)
      document.removeEventListener('error', mark, true)
    }
  }, [])
  return null
}
