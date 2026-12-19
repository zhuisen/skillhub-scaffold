'use client'

import { useEffect, useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'

const CLIENT_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? ''

export function NewVersionToast() {
  const [nextVer, setNextVer] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!CLIENT_VERSION) return
    let alive = true
    const check = async () => {
      if (document.hidden) return
      try {
        const res = await fetch('/api/version', { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as { version?: string }
        if (alive && data.version && data.version !== CLIENT_VERSION) {
          setNextVer(data.version)
        }
      } catch { /* ignore transient offline */ }
    }
    const onVis = () => { if (!document.hidden) void check() }
    const timer = setInterval(check, 5 * 60_000)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  if (!nextVer || dismissed) return null
  return (
    <div className="new-version-toast" role="status">
      <Icon name="sparkles" size={15} />
      <span style={{ fontSize: 12.5, color: 'var(--text)' }}>
        发现新版本 <span className="mono" style={{ fontWeight: 600 }}>v{nextVer}</span>
      </span>
      <Button size="sm" variant="primary" onClick={() => window.location.reload()}>刷新</Button>
      <button type="button" className="new-version-toast-x" aria-label="关闭版本提示" onClick={() => setDismissed(true)}>
        <Icon name="x" size={14} />
      </button>
    </div>
  )
}
