'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'

export function NavProgress() {
  const pathname = usePathname()
  const [active, setActive] = useState(false)
  const prev = useRef(pathname)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (prev.current !== pathname) {
      prev.current = pathname
      if (timer.current) clearTimeout(timer.current)
      setActive(false)
    }
  }, [pathname])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return
      const href = anchor.getAttribute('href') ?? ''
      if (!href.startsWith('/') || href === pathname) return
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setActive(true), 200)
    }
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [pathname])

  if (!active) return null
  return <div className="nav-progress" role="progressbar" aria-label="页面切换中" />
}
