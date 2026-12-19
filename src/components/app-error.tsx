'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export function ChunkReloadWatch(): null {
  useEffect(() => {
    const onErr = (e: ErrorEvent) => {
      const msg = String(e.message ?? '')
      if (/ChunkLoadError|Loading chunk \d+ failed/i.test(msg)) {
        const key = 'skillhub-scaffold-chunk-reloaded'
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1')
          window.location.reload()
        }
      }
    }
    window.addEventListener('error', onErr)
    return () => window.removeEventListener('error', onErr)
  }, [])
  return null
}

export function AppErrorView({ error, reset }: { error: Error & { digest?: string }; reset?: () => void }) {
  return (
    <div style={{ maxWidth: 520, margin: '64px auto', padding: '0 16px' }}>
      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>页面渲染异常</h2>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 16 }}>
          {error?.message || '发生未预期错误，请刷新重试。'}
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          {reset && <Button variant="primary" size="sm" onClick={reset}>重试</Button>}
          <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>刷新页面</Button>
        </div>
      </Card>
    </div>
  )
}
