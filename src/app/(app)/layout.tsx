'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useAuthStore } from '@/stores/auth-store'
import { Sidebar } from '@/components/chrome/sidebar'
import { Topbar } from '@/components/chrome/topbar'
import { CommandPalette } from '@/components/chrome/command-palette'
import { NotificationsPanel } from '@/components/chrome/notifications-panel'
import { NavProgress } from '@/components/chrome/nav-progress'
import { NewVersionToast } from '@/components/chrome/new-version-toast'
import { SIDE_RESIZE_CSS, sideTransition, useSideResize, type SideResize } from '@/components/ui/side-resize'
import { APP_SIDEBAR, defaultPref, shownWidth } from '@/lib/layout/side-resize'
import { readLocalUiPrefs, saveUiPrefs } from '@/lib/ui-prefs-client'

const COMPACT_BP = 1100

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { user, hydrate } = useAuthStore()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [winW, setWinW] = useState<number | null>(null)
  const [compactOpen, setCompactOpen] = useState(false)

  useEffect(() => { void hydrate() }, [hydrate])
  useEffect(() => { setMobileOpen(false) }, [pathname])

  useEffect(() => {
    const syncW = () => setWinW(window.innerWidth)
    syncW()
    window.addEventListener('resize', syncW)
    return () => window.removeEventListener('resize', syncW)
  }, [])

  const side = useSideResize({
    spec: APP_SIDEBAR,
    containerW: winW,
    loadKey: user?.id ?? null,
    load: () => {
      const saved = readLocalUiPrefs().chrome
      if (!saved) return defaultPref(APP_SIDEBAR)
      return {
        w: typeof saved.sidebarWidth === 'number' ? saved.sidebarWidth : APP_SIDEBAR.def,
        collapsed: Boolean(saved.sidebarCollapsed),
      }
    },
    save: (p) => {
      saveUiPrefs({ chrome: { sidebarWidth: p.w, sidebarCollapsed: p.collapsed } })
    },
  })

  const compact = winW !== null && winW > 768 && winW < COMPACT_BP
  const view: SideResize = !compact || side.dragging
    ? side
    : compactOpen
      ? { ...side, width: shownWidth({ ...side.pref, collapsed: false }, side.spec, winW), collapsed: false, alpha: 1, narrow: false }
      : { ...side, width: side.spec.rail, collapsed: true, alpha: 0, narrow: true }
  const collapsed = view.collapsed || side.zone === 'fold'

  const toggleCollapsed = () => {
    if (compact) setCompactOpen((o) => !o)
    else side.commit({ ...side.pref, collapsed: !side.pref.collapsed }, 'fold')
  }

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [])

  return (
    <>
      <style>{SIDE_RESIZE_CSS}</style>
      <NavProgress />
      <Sidebar
        collapsed={collapsed}
        side={view}
        mobileOpen={mobileOpen}
        onToggle={toggleCollapsed}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div
        className="app-sidebar-backdrop"
        data-mobile-open={mobileOpen ? 'true' : 'false'}
        onClick={() => setMobileOpen(false)}
        aria-hidden
      />
      <div
        className="app-main-shell"
        style={{
          marginLeft: view.width,
          transition: sideTransition(side, 'margin-left'),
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
        <main className="app-main-content" style={{ flex: 1, padding: '16px 24px 48px', width: '100%', minWidth: 0 }}>
          {children}
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} />
      <NewVersionToast />
    </>
  )
}
