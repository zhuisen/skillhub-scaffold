'use client'

import { AppErrorView } from '@/components/app-error'

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="zh-CN">
      <body style={{ fontFamily: 'system-ui, sans-serif', background: '#f8fafc', color: '#0f172a' }}>
        <AppErrorView error={error} reset={reset} />
      </body>
    </html>
  )
}
