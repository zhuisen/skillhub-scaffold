'use client'

import type { UiPrefs } from '@/types'

const STORAGE_KEY = 'skillhub-scaffold-ui-prefs-v1'

export function readLocalUiPrefs(): UiPrefs {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as UiPrefs) : {}
  } catch {
    return {}
  }
}

export function writeLocalUiPrefs(patch: Partial<UiPrefs>): UiPrefs {
  const cur = readLocalUiPrefs()
  const next: UiPrefs = {
    ...cur,
    ...(patch.look ? { look: { ...cur.look, ...patch.look } } : {}),
    ...(patch.chrome ? { chrome: { ...cur.chrome, ...patch.chrome } } : {}),
    ...(patch.nav ? { nav: { ...cur.nav, ...patch.nav } } : {}),
    ...(patch.dash ? { dash: { ...cur.dash, ...patch.dash } } : {}),
    ...(patch.tabs ? { tabs: patch.tabs } : {}),
    ...(patch.guides ? { guides: { ...cur.guides, ...patch.guides } } : {}),
    ...(patch.colOrder ? { colOrder: { ...cur.colOrder, ...patch.colOrder } } : {}),
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      /* ignore quota errors */
    }
  }
  return next
}

export function saveUiPrefs(patch: Partial<UiPrefs>): void {
  writeLocalUiPrefs(patch)
  if (typeof window === 'undefined') return
  void fetch('/api/ui-prefs', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).catch(() => { /* local cache already updated */ })
}
