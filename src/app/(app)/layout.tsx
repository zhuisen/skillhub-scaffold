'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth-store'
import { Sidebar } from '@/components/chrome/sidebar'
import { Topbar } from '@/components/chrome/topbar'
import { CommandPalette } from '@/components/chrome/command-palette'
import { NotificationsPanel } from '@/components/chrome/notifications-panel'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { isLoggedIn, hydrated, hydrate } = useAuthStore()
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false
    return localStorage.getItem('sidebar-collapsed') === 'true'
  })
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  /* v2.4.0 mobile drawer — sidebar slides in/out on ≤768px viewport.
     Auto-close on route change so users don't see drawer covering new page. */
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => { hydrate() }, [hydrate])

  useEffect(() => {
    if (hydrated && !isLoggedIn) router.push('/login')
  }, [hydrated, isLoggedIn, router])

  // Persist sidebar state
  useEffect(() => {
    localStorage.setItem('sidebar-collapsed', String(collapsed))
  }, [collapsed])

  useEffect(() => { setMobileOpen(false) }, [pathname])

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(o => !o)
      }
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [])

  if (!hydrated) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
        加载中...
      </div>
    )
  }
  if (!isLoggedIn) return null

  return (
    <>
      <Sidebar collapsed={collapsed} mobileOpen={mobileOpen} onToggle={() => setCollapsed(c => !c)} />
      <div
        className="app-sidebar-backdrop"
        data-mobile-open={mobileOpen ? 'true' : 'false'}
        onClick={() => setMobileOpen(false)}
        aria-hidden
      />
      <div
        className="app-main-shell"
        style={{
          marginLeft: collapsed ? 'var(--sidebar-w-narrow)' : 'var(--sidebar-w)',
          transition: 'margin-left 200ms',
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Topbar
          onCommand={() => setPaletteOpen(true)}
          onNotifications={() => setNotifOpen(true)}
          onMobileMenu={() => setMobileOpen(true)}
        />
        <main className="app-main-content" style={{ flex: 1, padding: '24px 28px 48px', maxWidth: 1480, width: '100%' }}>
          {children}
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} />
    </>
  )
}
