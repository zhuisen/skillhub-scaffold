'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { saveUiPrefs } from '@/lib/ui-prefs-client'

export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

interface ThemeContextValue {
  mode: ThemeMode
  theme: ResolvedTheme
  setMode: (next: ThemeMode) => void
  setTheme: (next: ThemeMode) => void
  toggle: () => void
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const STORAGE_KEY = 'skillhub.theme'

function resolveMode(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('light')
  const [theme, setResolved] = useState<ResolvedTheme>('light')

  const apply = useCallback((next: ThemeMode, persist = true) => {
    const resolved = resolveMode(next)
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', resolved)
    }
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, next)
      } catch { /* ignore */ }
      saveUiPrefs({ look: { theme: next } })
    }
    setModeState(next)
    setResolved(resolved)
  }, [])

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as ThemeMode | null
      const initial: ThemeMode = saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system'
      apply(initial, false)
    } catch {
      apply('light', false)
    }
  }, [apply])

  useEffect(() => {
    if (mode !== 'system' || typeof window === 'undefined') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      const r: ResolvedTheme = mq.matches ? 'dark' : 'light'
      document.documentElement.setAttribute('data-theme', r)
      setResolved(r)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [mode])

  const toggle = useCallback(() => {
    apply(theme === 'dark' ? 'light' : 'dark')
  }, [theme, apply])

  return (
    <ThemeContext.Provider value={{ mode, theme, setMode: apply, setTheme: apply, toggle }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}

export const themeBootstrapScript = `
(function(){try{var m=localStorage.getItem('skillhub.theme')||'system';var t=(m==='light'||m==='dark')?m:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','light')}})();
`.trim()
