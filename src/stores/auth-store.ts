'use client'

import { create } from 'zustand'
import type { User } from '@/types'

interface AuthState {
  user: User | null
  isLoggedIn: boolean
  isAdmin: boolean
  hydrated: boolean
  setAuth: (user: User) => void
  logout: () => void
  fetchUser: () => Promise<void>
  hydrate: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isLoggedIn: false,
  isAdmin: false,
  hydrated: false,

  hydrate: async () => {
    if (typeof window === 'undefined') return
    /* Don't set hydrated until fetchUser resolves. Otherwise the (app) layout
       sees hydrated=true && isLoggedIn=false (because /me hasn't returned
       yet) and immediately redirects to /login, even when the cookie is
       perfectly valid. */
    await get().fetchUser()
    set({ hydrated: true })
  },

  setAuth: (user) => {
    set({ user, isLoggedIn: true, isAdmin: user.role === 'admin' })
  },

  logout: () => {
    void fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    set({ user: null, isLoggedIn: false, isAdmin: false })
  },

  fetchUser: async () => {
    try {
      const res = await fetch('/api/auth/me')
      if (!res.ok) {
        set({ user: null, isLoggedIn: false, isAdmin: false })
        return
      }
      const user = (await res.json()) as User
      set({ user, isLoggedIn: true, isAdmin: user.role === 'admin' })
    } catch {
      set({ user: null, isLoggedIn: false, isAdmin: false })
    }
  },
}))
