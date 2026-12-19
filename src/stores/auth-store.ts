'use client'

import { create } from 'zustand'
import type { User } from '@/types'

const DEFAULT_LOCAL_USER: User = {
  id: 1,
  username: 'admin',
  name: '本地工作台',
  role: 'admin',
  status: 'active',
  departmentName: 'UI 沙盒',
  staffRole: 'dev',
  createdAt: new Date(0).toISOString(),
}

interface AuthState {
  user: User
  isLoggedIn: boolean
  isAdmin: boolean
  hydrated: boolean
  setAuth: (user: User) => void
  switchRole: (username: 'admin' | 'member') => Promise<void>
  logout: () => void
  fetchUser: () => Promise<void>
  hydrate: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: DEFAULT_LOCAL_USER,
  isLoggedIn: true,
  isAdmin: true,
  hydrated: true,

  hydrate: async () => {
    if (typeof window === 'undefined') return
    await get().fetchUser()
    set({ hydrated: true })
  },

  setAuth: (user) => {
    set({ user, isLoggedIn: true, isAdmin: user.role === 'admin' })
  },

  switchRole: async (username) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      })
      if (res.ok) {
        const data = (await res.json()) as { user?: User }
        if (data.user) {
          set({ user: data.user, isLoggedIn: true, isAdmin: data.user.role === 'admin' })
          return
        }
      }
    } catch { /* fallback below */ }
    await get().fetchUser()
  },

  logout: () => {
    void fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    set({ user: DEFAULT_LOCAL_USER, isLoggedIn: true, isAdmin: true })
  },

  fetchUser: async () => {
    try {
      const res = await fetch('/api/auth/me')
      if (!res.ok) {
        set({ user: DEFAULT_LOCAL_USER, isLoggedIn: true, isAdmin: true })
        return
      }
      const user = (await res.json()) as User
      set({ user, isLoggedIn: true, isAdmin: user.role === 'admin' })
    } catch {
      set({ user: DEFAULT_LOCAL_USER, isLoggedIn: true, isAdmin: true })
    }
  },
}))
