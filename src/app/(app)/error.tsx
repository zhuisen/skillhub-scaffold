'use client'

import { AppErrorView } from '@/components/app-error'

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <AppErrorView error={error} reset={reset} />
}
