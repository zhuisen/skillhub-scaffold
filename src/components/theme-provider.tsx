'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

export type Theme = 'light' | 'dark'

interface ThemeContextValue {
  theme: Theme
  setTheme: (next: Theme) => void
  toggle: () => void
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const STORAGE_KEY = 'skillhub.theme'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof document === 'undefined') return 'light'
    return (document.documentElement.getAttribute('data-theme') as Theme) || 'light'
  })

  const apply = useCallback((next: Theme) => {
    document.documentElement.setAttribute('data-theme', next)
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* ignore */ }
    setThemeState(next)
  }, [])

  useEffect(() => {
    /* In case the inline pre-paint script set a different value than initial state */
    const current = document.documentElement.getAttribute('data-theme') as Theme | null
    if (current && current !== theme) setThemeState(current)
  }, [theme])

  const toggle = useCallback(() => apply(theme === 'dark' ? 'light' : 'dark'), [theme, apply])

  return (
    <ThemeContext.Provider value={{ theme, setTheme: apply, toggle }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}

/* Inline script to apply theme before first paint (avoids flash). Embed in root layout. */
export const themeBootstrapScript = `
(function(){try{var t=localStorage.getItem('skillhub.theme');if(!t){t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','light')}})();
`.trim()
