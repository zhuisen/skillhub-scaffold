'use client'

import type { ReactNode } from 'react'
import useSWR from 'swr'
import { authFetcher } from '@/lib/client'
import { useAuthStore } from '@/stores/auth-store'
import type { SopDef } from '@/lib/sops-registry'

/* SOP wizard 直连守卫：非超管访问「仅超管」SOP 的 URL 时挡住（与目录 + 侧栏隐藏一致）。
   /api/sops 已按可见性过滤——这里只是把「能不能看到」延伸到「能不能进 wizard 页」。 */
export function SopAccessGuard({ sop, children }: { sop: string; children: ReactNode }) {
  const { isAdmin } = useAuthStore()
  const { data, isLoading } = useSWR<{ sops: SopDef[] }>('/api/sops', authFetcher, { revalidateOnFocus: false })

  if (isAdmin) return <>{children}</>
  if (isLoading) return null  // 等可见性加载，避免闪现 wizard
  const allowed = (data?.sops ?? []).some((s) => s.name === sop)
  if (!allowed) {
    return (
      <div style={{ maxWidth: 520, margin: '64px auto', textAlign: 'center', color: 'var(--text-muted)' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }} aria-hidden>🔒</div>
        <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>无权访问该 SOP</div>
        <div style={{ fontSize: 13, marginTop: 6 }}>该 SOP 仅超级管理员可用。</div>
      </div>
    )
  }
  return <>{children}</>
}
